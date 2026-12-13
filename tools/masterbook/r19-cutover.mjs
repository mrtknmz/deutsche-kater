import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { loadR19Activities } from "./r19-activities.mjs";
import { loadR19Package, materialTableKeys } from "./r19-db-rows.mjs";
import { sha256 } from "./r19-contract.mjs";

/** Generate reviewed SQL only. This module has no network or database credentials. */
export function buildR19Cutover(bundle, activities, allowlist) {
  const edition = bundle.release.edition_id,
    curriculum = bundle.release.curriculum_id;
  const uuid = /^[a-f0-9-]{36}$/;
  assert.ok(uuid.test(edition) && uuid.test(curriculum));
  const items = activities.bank.items;
  assert.equal(items.length, 446);
  const knownItems = items
    .map((item) => {
      assert.ok(
        uuid.test(item.id) &&
          uuid.test(item.objective_id) &&
          /^[a-f0-9]{64}$/.test(item.content_sha256),
      );
      return `('${item.id}'::uuid,'${item.objective_id}'::uuid,'${item.content_sha256}')`;
    })
    .join(",\n");
  const oldGoal = `t.objective_id not in (select id from public.learning_objectives where material_edition_id='${edition}')`;
  const oldExercise =
    "t.exercise_id not in (select id from pg_temp.r19_keep_items)";
  const predicates = {
    ...Object.fromEntries(
      allowlist.groups.delete_legacy_usage.map((table) => [table, "true"]),
    ),
    app_rate_windows: "true",
    audio_assets: "true",
    ...Object.fromEntries(
      allowlist.groups.delete_legacy_corpus_and_reseed_required_metadata.map(
        (table) => [table, "true"],
      ),
    ),
    learning_objectives: `t.material_edition_id is distinct from '${edition}'::uuid`,
    curricula: `t.id<>'${curriculum}'::uuid`,
    curriculum_phases: `t.curriculum_id<>'${curriculum}'::uuid`,
    modules: `not exists(select 1 from public.material_topics m where m.id=t.id and m.edition_id='${edition}')`,
    exercises: "t.id not in (select id from pg_temp.r19_keep_items)",
    exercise_objectives: oldExercise,
    exercise_options: oldExercise,
    exercise_solutions: oldExercise,
    exercise_option_keys:
      "not exists(select 1 from public.exercise_options o join pg_temp.r19_keep_items k on k.id=o.exercise_id where o.id=t.option_id)",
    objective_review_profiles: oldGoal,
    objective_relations: `t.source_objective_id not in (select id from public.learning_objectives where material_edition_id='${edition}') or t.target_objective_id not in (select id from public.learning_objectives where material_edition_id='${edition}')`,
    objective_prerequisites: `${oldGoal} or t.prerequisite_objective_id not in (select id from public.learning_objectives where material_edition_id='${edition}')`,
    error_types: "t.id not in (select id from pg_temp.r19_keep_errors)",
    review_profile_steps:
      "t.review_profile_id not in (select id from public.review_profiles where code in ('R-GRAM','R-LEX','R-SKILL'))",
    review_profiles: "t.code not in ('R-GRAM','R-LEX','R-SKILL')",
  };
  const order = allowlist.child_before_parent_order_for_legacy_rows;
  assert.deepEqual(new Set(order), new Set(Object.keys(predicates)));
  const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
  const deleteRows = order
    .map((table) => {
      assert.match(table, /^[a-z_]+$/);
      return `(${literal(table)},${literal(predicates[table])})`;
    })
    .join(",\n");
  const sourceScopes = {
    // Source activation alone is not evidence that old rows were removed.
    curricula: `t.id='${curriculum}'`,
    material_editions: `t.id='${edition}'`,
    curriculum_phases: `t.curriculum_id='${curriculum}'`,
    modules: `exists(select 1 from public.material_topics m where m.id=t.id and m.edition_id='${edition}')`,
    learning_objectives: `t.material_edition_id='${edition}'`,
    ...Object.fromEntries(
      Object.keys(materialTableKeys)
        .filter(
          (table) =>
            ![
              "curricula",
              "material_editions",
              "curriculum_phases",
              "modules",
              "learning_objectives",
            ].includes(table),
        )
        .map((table) => [table, `t.edition_id='${edition}'`]),
    ),
    exercises: "t.id in (select id from pg_temp.r19_keep_items)",
    exercise_objectives:
      "t.exercise_id in (select id from pg_temp.r19_keep_items)",
    exercise_options:
      "t.exercise_id in (select id from pg_temp.r19_keep_items)",
    exercise_solutions:
      "t.exercise_id in (select id from pg_temp.r19_keep_items)",
    exercise_option_keys:
      "exists(select 1 from public.exercise_options o join pg_temp.r19_keep_items k on k.id=o.exercise_id where o.id=t.option_id)",
    objective_review_profiles: `t.objective_id in (select id from public.learning_objectives where material_edition_id='${edition}')`,
    review_profiles: "t.code in ('R-GRAM','R-LEX','R-SKILL')",
    review_profile_steps:
      "t.review_profile_id in (select id from public.review_profiles where code in ('R-GRAM','R-LEX','R-SKILL'))",
    error_types: "t.id in (select id from pg_temp.r19_keep_errors)",
    profiles: "true",
    private_app_members: "true",
  };
  const snapshots = Object.entries(sourceScopes)
    .map(([table, predicate]) => `(${literal(table)},${literal(predicate)})`)
    .join(",\n");
  const locks = [
    ...new Set([...order, ...Object.keys(sourceScopes), "study_preferences"]),
  ].sort();
  const sql = `-- Generated source-preserving cutover. Not a migration/RPC and not executed by this generator.
-- Caller must first freeze old writes and empty the dedicated old-audio Storage buckets through the Storage API.
begin;
set local lock_timeout='5s';set local statement_timeout='60s';
select pg_advisory_xact_lock(hashtextextended('${edition}/clean-cutover',0));
lock table ${locks.map((table) => "public." + table).join(",")} in access exclusive mode;
create temporary table r19_keep_items(id uuid primary key,goal_id uuid,content_hash text) on commit drop;
insert into pg_temp.r19_keep_items values ${knownItems};
create temporary table r19_keep_errors(id uuid primary key) on commit drop;
insert into pg_temp.r19_keep_errors with recursive generic as (
 select id from public.error_types where code in ('FORM','LEXIS','SKILL')
 union select e.id from public.error_types e join generic p on e.parent_id=p.id
) select id from generic;
create temporary table r19_cleanup_counts(table_name text primary key,deleted_rows bigint) on commit drop;
create temporary table r19_preservation(table_name text primary key,predicate text,row_count bigint,row_hash text) on commit drop;
insert into pg_temp.r19_preservation(table_name,predicate) values ${snapshots};
create temporary table r19_compatible_preferences on commit drop as select user_id,
 to_jsonb(p)-array['curriculum_id','current_goal','exam_target_date','fsp_region','updated_at']::text[] as compatible
 from public.study_preferences p;
create temporary table r19_identity_guard on commit drop as select count(*) as n,md5(coalesce(string_agg(id::text,',' order by id),'')) as ids from auth.users;
create temporary table r19_cutover_result(status text) on commit drop;
do $cutover$
declare r record;n bigint;h text;old_n bigint;
begin
 if not exists(select 1 from public.material_editions where id='${edition}' and curriculum_id='${curriculum}'
   and pdf_sha256='${bundle.release.source_lock.pdf_sha256}' and corpus_sha256='${bundle.release.source_lock.corpus_sha256}' and objectives_sha256='${bundle.release.objectives_sha256}')
   or (select count(*) from public.material_editions)<>1 then raise exception 'R19_CUTOVER_SOURCE_LOCK';end if;
 if exists(select 1 from pg_temp.r19_keep_items k left join public.exercises e on e.id=k.id
   where e.id is null or e.material_edition_id is distinct from '${edition}'::uuid or e.material_content_sha256 is distinct from k.content_hash
   or not exists(select 1 from public.exercise_objectives l where l.exercise_id=k.id and l.objective_id=k.goal_id))
   or (select count(*) from public.material_topics where edition_id='${edition}')<>183
   or (select count(*) from public.material_nodes where edition_id='${edition}')<>2337
   or (select count(*) from public.learning_objectives where material_edition_id='${edition}')<>404
   or (select count(*) from public.material_diagrams where edition_id='${edition}')<>6
   or (select count(*) from public.objective_review_profiles o join public.learning_objectives g on g.id=o.objective_id where g.material_edition_id='${edition}' and o.is_primary)<>404
   or (select count(*) from public.review_profiles where code in ('R-GRAM','R-LEX','R-SKILL'))<>3
   or (select count(*) from public.error_types where code in ('FORM','LEXIS','SKILL','VERB_VALENCY'))<>4 then raise exception 'R19_CUTOVER_INCOMPLETE_PACKAGE';end if;
 if exists(select 1 from public.material_editions where id='${edition}' and is_active and activated_at is not null) then
   for r in select * from (values ${deleteRows}) as existing(table_name,predicate) where table_name not in (${[...allowlist.groups.delete_legacy_usage, "app_rate_windows", "audio_assets"].map(literal).join(",")}) loop
     execute format('select count(*) from public.%I t where %s',r.table_name,r.predicate) into n;
     if n<>0 then raise exception 'R19_ACTIVE_EDITION_HAS_LEGACY_ROWS_%',r.table_name;end if;
   end loop;
   if exists(select 1 from public.tutor_threads where material_edition_id is distinct from '${edition}'::uuid)
     or exists(select 1 from public.daily_study_plans where curriculum_id<>'${curriculum}')
     or exists(select 1 from public.exercise_attempts where material_edition_id is distinct from '${edition}'::uuid) then raise exception 'R19_ACTIVE_EDITION_HAS_LEGACY_HISTORY';end if;
   insert into pg_temp.r19_cutover_result values('ALREADY_ACTIVE_NO_DELETE');return;
 end if;
 if exists(select 1 from public.material_editions where is_active or activated_at is not null) then raise exception 'R19_CUTOVER_UNEXPECTED_ACTIVE_EDITION';end if;
 if to_regclass('storage.objects') is not null then
   execute $storage$select count(*) from storage.objects where bucket_id='audio-private' or bucket_id in (select storage_bucket from public.audio_assets)$storage$ into old_n;
   if old_n<>0 then raise exception 'R19_CUTOVER_STORAGE_API_CLEANUP_REQUIRED';end if;
 end if;
 for r in select * from pg_temp.r19_preservation loop
   execute format('select count(*),md5(coalesce(string_agg(md5((to_jsonb(t)-$1)::text),'''' order by md5((to_jsonb(t)-$1)::text)),'''')) from public.%I t where %s',r.table_name,r.predicate) into n,h
     using case when r.table_name in ('curricula','learning_objectives','material_editions') then array['is_active','activated_at','updated_at']::text[] else array[]::text[] end;
   update pg_temp.r19_preservation set row_count=n,row_hash=h where table_name=r.table_name;
 end loop;
 update public.study_preferences set curriculum_id='${curriculum}',current_goal='R19',exam_target_date=null,fsp_region='NONE',updated_at=now();
 insert into public.study_preferences(user_id,curriculum_id,current_goal,fsp_region)
   select user_id,'${curriculum}','R19','NONE' from public.private_app_members where is_active on conflict(user_id) do nothing;
 for r in select * from (values ${deleteRows}) as ordered(table_name,predicate) loop
   execute format('delete from public.%I t where %s',r.table_name,r.predicate);get diagnostics n=row_count;
   insert into pg_temp.r19_cleanup_counts values(r.table_name,n);
   execute format('select count(*) from public.%I t where %s',r.table_name,r.predicate) into n;
   if n<>0 then raise exception 'R19_CUTOVER_LEGACY_ROWS_REMAIN_%',r.table_name;end if;
 end loop;
 update public.curricula set is_active=true where id='${curriculum}';
 update public.learning_objectives set is_active=true where material_edition_id='${edition}';
 update public.material_editions set is_active=true,activated_at=now() where id='${edition}';
 for r in select * from pg_temp.r19_preservation loop
   execute format('select count(*),md5(coalesce(string_agg(md5((to_jsonb(t)-$1)::text),'''' order by md5((to_jsonb(t)-$1)::text)),'''')) from public.%I t where %s',r.table_name,r.predicate) into n,h
     using case when r.table_name in ('curricula','learning_objectives','material_editions') then array['is_active','activated_at','updated_at']::text[] else array[]::text[] end;
   if n<>r.row_count or h<>r.row_hash then raise exception 'R19_CUTOVER_PRESERVATION_FAILED_%',r.table_name;end if;
 end loop;
 if exists(select 1 from pg_temp.r19_compatible_preferences b left join public.study_preferences p using(user_id)
   where p.user_id is null or to_jsonb(p)-array['curriculum_id','current_goal','exam_target_date','fsp_region','updated_at']::text[] is distinct from b.compatible)
   or not exists(select 1 from pg_temp.r19_identity_guard ig where ig.n=(select count(*) from auth.users) and ig.ids=(select md5(coalesce(string_agg(id::text,',' order by id),'')) from auth.users))
   or exists(select 1 from public.study_preferences where curriculum_id<>'${curriculum}') then raise exception 'R19_CUTOVER_IDENTITY_OR_PREFERENCE_CHANGED';end if;
 insert into pg_temp.r19_cutover_result values('CUTOVER_COMMITTED');
end $cutover$;
select jsonb_build_object('status',(select status from pg_temp.r19_cutover_result),'edition_id','${edition}',
 'deleted_rows',coalesce((select jsonb_object_agg(table_name,deleted_rows) from pg_temp.r19_cleanup_counts),'{}'::jsonb),
 'preservation_checks',(select count(*) from pg_temp.r19_preservation where row_hash is not null),
 'storage_objects_deleted_by_sql',false,'auth_memberships_preserved',true,'compatible_preferences_preserved',true) as cutover_proof;
commit;
`;
  return {
    sql,
    sha256: sha256(sql),
    delete_tables: order,
    preserved_tables: Object.keys(sourceScopes),
    reference_policy:
      "Keep only R19-used review profiles and generic FORM/LEXIS/SKILL error taxonomy. Remove old Goethe/FSP branches and rubrics/content.",
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = process.cwd(),
    bundle = await loadR19Package(root),
    activities = await loadR19Activities();
  const allowlist = JSON.parse(
    await readFile("artifacts/r19/P0/cleanup_allowlist.json", "utf8"),
  );
  const result = buildR19Cutover(bundle, activities, allowlist);
  await mkdir("artifacts/r19/P6", { recursive: true });
  await writeFile("artifacts/r19/P6/clean_cutover.sql", result.sql);
  await writeFile(
    "artifacts/r19/P6/clean_cutover_manifest.json",
    JSON.stringify(
      {
        ...result,
        sql: undefined,
        status: "GENERATED_NOT_EXECUTED",
        prerequisites: [
          "Five migrations applied and complete hash-verified source/bank staged inactive",
          "Verified replacement runtime and frozen old writes",
          "Dedicated old-audio Storage emptied through Storage API; no direct Storage SQL delete",
          "Run atomic transaction once; subsequent calls never delete post-cutover history",
        ],
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      status: "GENERATED_NOT_EXECUTED",
      sha256: result.sha256,
      tables: result.delete_tables.length,
    }),
  );
}
