import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { loadR19Activities } from "./r19-activities.mjs";
import { sha256 } from "./r19-contract.mjs";
const keys = {
  exercises: ["id"],
  exercise_objectives: ["exercise_id", "objective_id"],
  exercise_options: ["id"],
  exercise_option_keys: ["option_id"],
  exercise_solutions: ["exercise_id"],
};
const literal = (value) =>
  "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb";
const typeCode =
  "case r.material_activity_kind when 'closed' then 'R19_SINGLE_CHOICE' else 'R19_OPEN_FEEDBACK' end";
function upsert(table, rows) {
  if (!rows.length) return "";
  const primary = keys[table];
  assert.ok(primary);
  const columns = Object.keys(rows[0]);
  assert.ok(columns.every((column) => /^[a-z][a-z0-9_]*$/.test(column)));
  const names = columns.map((column) => '"' + column + '"').join(",");
  const additional = table === "exercises" ? ",exercise_type_id" : "";
  const selection =
    columns.map((column) => 'r."' + column + '"').join(",") +
    (table === "exercises"
      ? `,(select id from public.exercise_types where code=${typeCode})`
      : "");
  const updates =
    columns
      .filter((column) => !primary.includes(column))
      .map((column) => '"' + column + '"=excluded."' + column + '"')
      .join(",") +
    (table === "exercises"
      ? ",exercise_type_id=excluded.exercise_type_id"
      : "");
  const join = primary
    .map((column) => `e."${column}"=r."${column}"`)
    .join(" and ");
  const mismatch =
    columns
      .map((column) => `e."${column}" is distinct from r."${column}"`)
      .join(" or ") +
    (table === "exercises"
      ? ` or e.exercise_type_id is distinct from (select id from public.exercise_types where code=${typeCode})`
      : "");
  return `insert into public.${table}(${names}${additional}) select ${selection} from jsonb_populate_recordset(null::public.${table},${literal(rows)}) r on conflict(${primary.join(",")}) do update set ${updates};
do $verify$ begin if exists(select 1 from jsonb_populate_recordset(null::public.${table},${literal(rows)}) r left join public.${table} e on ${join} where e."${primary[0]}" is null or ${mismatch}) then raise exception 'R19_BANK_FIELD_MISMATCH_${table}';end if;end $verify$;`;
}
export function activityStageChunks(
  bundle,
  { allowActive = false, size = 30 } = {},
) {
  const { release, contract, bank } = bundle;
  const edition = release.edition_id;
  const guard = `begin;set local statement_timeout='30s';set local standard_conforming_strings=on;
select pg_advisory_xact_lock(hashtextextended('${edition}/activities',0));
do $guard$ begin if not exists(select 1 from public.material_editions where id='${edition}' and corpus_sha256='${bank.source_corpus_sha256}' and objectives_sha256='${bank.objectives_sha256}' ${allowActive ? "" : "and not is_active"}) then raise exception 'R19_BANK_SOURCE_LOCK';end if;end $guard$;`;
  const profiles = contract.objectives.map((goal) => ({
    objective_id: goal.id,
    profile: goal.activity_eligibility.review_profile,
  }));
  const profileSQL = `insert into public.exercise_types(code,label) values('R19_SINGLE_CHOICE','Seçenekli çalışma'),('R19_OPEN_FEEDBACK','Yazılı serbest çalışma') on conflict(code) do update set label=excluded.label;
create temporary table r19_bank_profiles on commit drop as select * from jsonb_to_recordset(${literal(profiles)}) r(objective_id uuid,profile text);
do $profiles$ begin
 if exists(select 1 from r19_bank_profiles r left join public.review_profiles p on p.code=r.profile where p.id is null or not exists(select 1 from public.review_profile_steps s where s.review_profile_id=p.id)) then raise exception 'R19_REVIEW_PROFILE_MISSING';end if;
 if exists(select 1 from r19_bank_profiles r join public.objective_review_profiles o on o.objective_id=r.objective_id and o.is_primary join public.review_profiles p on p.id=o.review_profile_id where p.code<>r.profile) then raise exception 'R19_REVIEW_PROFILE_MISMATCH';end if;
end $profiles$;
insert into public.objective_review_profiles(objective_id,review_profile_id,is_primary) select r.objective_id,p.id,true from r19_bank_profiles r join public.review_profiles p on p.code=r.profile on conflict(objective_id,review_profile_id) do update set is_primary=true;`;
  const chunks = [
    {
      kind: "types_and_profiles",
      sql: guard + "\n" + profileSQL + "\ncommit;",
      items: 0,
    },
  ];
  for (let offset = 0; offset < bank.items.length; offset += size) {
    const items = bank.items.slice(offset, offset + size),
      rows = {
        exercises: [],
        exercise_objectives: [],
        exercise_options: [],
        exercise_option_keys: [],
        exercise_solutions: [],
      };
    for (const item of items) {
      rows.exercises.push({
        id: item.id,
        code: item.code,
        prompt_markdown: item.prompt_markdown,
        instructions_tr: item.instructions_tr,
        difficulty: 3,
        cefr_level_id: null,
        time_limit_seconds: null,
        is_published: true,
        version: 19,
        material_edition_id: edition,
        material_content_sha256: item.content_sha256,
        material_source_refs: item.source_refs.map(
          ({ source_id: _, ...ref }) => {
            void _;
            return ref;
          },
        ),
        material_activity_kind: item.kind,
      });
      rows.exercise_objectives.push({
        exercise_id: item.id,
        objective_id: item.objective_id,
        weight: 1,
      });
      for (const option of item.options) {
        rows.exercise_options.push({ ...option, exercise_id: item.id });
        rows.exercise_option_keys.push({
          option_id: option.id,
          is_correct: option.option_order === item.correct_option_order,
          feedback_tr: item.explanation_tr,
        });
      }
      if (item.kind === "closed")
        rows.exercise_solutions.push({
          exercise_id: item.id,
          solution_markdown: item.options.find(
            (option) => option.option_order === item.correct_option_order,
          ).option_text,
          solution_json: { correct_option_order: item.correct_option_order },
          explanation_tr: item.explanation_tr,
        });
    }
    const sql =
      guard +
      "\n" +
      Object.entries(rows)
        .map(([table, data]) => upsert(table, data))
        .join("\n") +
      "\ncommit;";
    chunks.push({
      kind: "items",
      offset,
      items: items.length,
      ids: items.map((item) => item.id),
      sql,
    });
  }
  return chunks.map((chunk, index) => {
    const sql = chunk.sql.replace(
      /commit;$/,
      `select jsonb_build_object('chunk_index',${index},'items_verified',${chunk.items},'status','PASS') as bank_proof;\ncommit;`,
    );
    return { ...chunk, sql, index, sha256: sha256(sql) };
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const bundle = await loadR19Activities(),
    chunks = activityStageChunks(bundle),
    directory = "artifacts/r19/P5/bank-sql";
  await mkdir(directory, { recursive: true });
  const manifest = [];
  for (const chunk of chunks) {
    const file = `${directory}/${String(chunk.index).padStart(3, "0")}.sql`;
    await writeFile(file, chunk.sql + "\n");
    manifest.push({
      index: chunk.index,
      kind: chunk.kind,
      offset: chunk.offset ?? null,
      items: chunk.items,
      path: file,
      sha256: sha256(chunk.sql + "\n"),
    });
  }
  await writeFile(
    `${directory}/manifest.json`,
    JSON.stringify(
      {
        status: "READY_NOT_APPLIED",
        edition_id: bundle.release.edition_id,
        source_corpus_sha256: bundle.bank.source_corpus_sha256,
        bank_sha256: sha256(
          await readFile("content/r19/activities.authoring.json", "utf8"),
        ),
        coverage: bundle.bank.coverage,
        chunks: manifest,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      status: "READY_NOT_APPLIED",
      chunks: chunks.length,
      ...bundle.bank.coverage,
    }),
  );
}
