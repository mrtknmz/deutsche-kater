import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadR19Package, materialTableKeys } from "./r19-db-rows.mjs";

function literal(value) {
  return "'" + String(value).replaceAll("'", "''") + "'";
}

/** Inactive source staging only. Every persisted field is checked within its transaction. */
export function previewStageSql(bundle, table, rows) {
  const keys = materialTableKeys[table];
  if (!keys || !rows.length) throw Error("Unknown R19 staging table");
  const columns = Object.keys(rows[0]);
  if (columns.some((column) => !/^[a-z][a-z0-9_]*$/.test(column)))
    throw Error("Invalid material column");
  const cols = columns.map((column) => `"${column}"`).join(",");
  const updates = columns
    .filter((column) => !keys.includes(column))
    .map((column) => `"${column}"=excluded."${column}"`)
    .join(",");
  const row = (prefix) =>
    columns.map((column) => `${prefix}."${column}"`).join(",");
  const release = bundle.release;
  return `begin;
select pg_advisory_xact_lock(hashtextextended(${literal(release.edition_id)},0));
do $stage$
declare v_expected jsonb:=${literal(JSON.stringify(rows))}::jsonb; v_exact bigint;
begin
  if exists(select 1 from public.material_editions where id=${literal(release.edition_id)}::uuid and (
    is_active or pdf_sha256<>${literal(release.source_lock.pdf_sha256)} or
    corpus_sha256<>${literal(release.source_lock.corpus_sha256)} or
    objectives_sha256<>${literal(release.objectives_sha256)})) then
    raise exception 'R19_ACTIVE_OR_DIFFERENT_SOURCE';
  end if;
  insert into public."${table}"(${cols}) select ${cols}
    from jsonb_populate_recordset(null::public."${table}",v_expected)
    on conflict(${keys.map((key) => `"${key}"`).join(",")}) do update set ${updates};
  select count(*) into v_exact from jsonb_populate_recordset(null::public."${table}",v_expected) e
    join public."${table}" a on row(${row("a")}) is not distinct from row(${row("e")});
  if v_exact<>${rows.length} then raise exception 'R19_PERSISTED_ROW_MISMATCH'; end if;
end;
$stage$;
commit;
select ${literal(table)} as material_table,${rows.length}::integer as rows_verified;`;
}

export function previewStageChunks(bundle, limit = 48000) {
  const chunks = [];
  for (const [table, rows] of Object.entries(bundle.rows)) {
    let group = [];
    let size = 0;
    for (const row of rows) {
      const length = JSON.stringify(row).length;
      if (group.length && size + length > limit) {
        chunks.push({
          table,
          count: group.length,
          sql: previewStageSql(bundle, table, group),
        });
        group = [];
        size = 0;
      }
      group.push(row);
      size += length;
    }
    if (group.length)
      chunks.push({
        table,
        count: group.length,
        sql: previewStageSql(bundle, table, group),
      });
  }
  return chunks;
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const bundle = await loadR19Package(root);
  const chunks = previewStageChunks(bundle);
  const directory = await mkdtemp(join(tmpdir(), "r19-preview-stage-"));
  for (const [index, chunk] of chunks.entries())
    await writeFile(join(directory, `${index}.sql`), chunk.sql);
  const manifest = {
    target_project: "ivhuyfuzatwaptukcuck",
    directory,
    edition_id: bundle.release.edition_id,
    source_lock: bundle.release.source_lock,
    objectives_sha256: bundle.release.objectives_sha256,
    chunks: chunks.map(({ table, count, sql }, index) => ({
      index,
      table,
      count,
      chars: sql.length,
    })),
    tables: Object.fromEntries(
      Object.entries(bundle.rows).map(([table, rows]) => [table, rows.length]),
    ),
  };
  await mkdir(join(root, "artifacts/r19/P3"), { recursive: true });
  await writeFile(
    join(root, "artifacts/r19/P3/preview_stage_manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  console.log(JSON.stringify(manifest));
}
