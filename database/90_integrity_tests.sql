-- Deutsch Master Runtime v5.2 - STRICT integrity tests
-- Run as postgres / Supabase database owner after all migrations.
\set ON_ERROR_STOP on

create or replace function pg_temp.dm_assert(ok boolean, msg text)
returns void language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'ASSERTION FAILED: %', msg;
  end if;
end $$;

-- ---------- Curriculum cardinality ----------
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives where is_active)=310,
  'expected 310 active learning objectives'
);

select pg_temp.dm_assert(
  (select count(*) from public.curriculum_phases p
   join public.curricula c on c.id=p.curriculum_id
   where c.code='DE_MASTER')=6,
  'expected 6 curriculum phases'
);

-- Exact phase counts.
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives lo
   join public.modules m on m.id=lo.module_id
   join public.curriculum_phases p on p.id=m.phase_id
   where p.code='A1')=52,
  'A1 objective count must be 52'
);
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives lo
   join public.modules m on m.id=lo.module_id
   join public.curriculum_phases p on p.id=m.phase_id
   where p.code='A2')=58,
  'A2 objective count must be 58'
);
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives lo
   join public.modules m on m.id=lo.module_id
   join public.curriculum_phases p on p.id=m.phase_id
   where p.code='B1')=72,
  'B1 objective count must be 72'
);
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives lo
   join public.modules m on m.id=lo.module_id
   join public.curriculum_phases p on p.id=m.phase_id
   where p.code='B2_1')=64,
  'B2.1 objective count must be 64'
);
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives lo
   join public.modules m on m.id=lo.module_id
   join public.curriculum_phases p on p.id=m.phase_id
   where p.code='GOETHE_B2')=36,
  'Goethe B2 objective count must be 36'
);
select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives lo
   join public.modules m on m.id=lo.module_id
   join public.curriculum_phases p on p.id=m.phase_id
   where p.code='FSP_BRIDGE')=28,
  'FSP Bridge objective count must be 28'
);

-- Every objective has primary skill/content/domain metadata.
select pg_temp.dm_assert(
  not exists(
    select 1 from public.learning_objectives lo
    where not exists(select 1 from public.objective_skills os where os.objective_id=lo.id)
       or not exists(select 1 from public.objective_content_types oct where oct.objective_id=lo.id)
       or not exists(select 1 from public.objective_domains od where od.objective_id=lo.id)
  ),
  'every objective must have skill/content/domain metadata'
);

-- ---------- Content cardinality ----------
select pg_temp.dm_assert(
  (select count(*) from public.content_items where version=5 and code like '%__%')=1550,
  'expected 1550 v5 content items'
);
select pg_temp.dm_assert(
  not exists(
    select 1
    from public.learning_objectives lo
    left join public.objective_content_items oci on oci.objective_id=lo.id
    left join public.content_items ci on ci.id=oci.content_item_id and ci.version=5
    group by lo.id
    having count(ci.id)<>5
  ),
  'every objective must map to exactly five v5 content items'
);

-- Published content must not contain closed-item answer/rationale keys.
select pg_temp.dm_assert(
  not exists(
    select 1 from public.content_items
    where status='published'
      and version=5
      and (
        structured_body::text ~ '"answer"[[:space:]]*:'
        or structured_body::text ~ '"rationale"[[:space:]]*:'
        or structured_body::text ~ '"solution_json"[[:space:]]*:'
        or structured_body::text ~ '"solution_markdown"[[:space:]]*:'
      )
  ),
  'published content_items contain answer-key-like JSON keys'
);

-- ---------- Exercise bank ----------
select pg_temp.dm_assert(
  (select count(*) from public.exercises where version=5)=721,
  'expected 721 v5 exercises'
);
select pg_temp.dm_assert(
  (select count(*) from public.exercises where version=5 and code like '%__MCQ_%')=411,
  'expected 411 closed MCQ exercises'
);
select pg_temp.dm_assert(
  (select count(*) from public.exercises where version=5 and code like '%__MASTERY')=310,
  'expected 310 mastery/performance exercises'
);
select pg_temp.dm_assert(
  (select count(*) from public.exercise_solutions es
   join public.exercises e on e.id=es.exercise_id
   where e.version=5)=721,
  'every v5 exercise must have a server-side solution row'
);
select pg_temp.dm_assert(
  (select count(*) from public.exercise_options eo
   join public.exercises e on e.id=eo.exercise_id
   where e.version=5)=1132,
  'unexpected v5 exercise option count'
);
select pg_temp.dm_assert(
  (select count(*) from public.exercise_option_keys eok
   join public.exercise_options eo on eo.id=eok.option_id
   join public.exercises e on e.id=eo.exercise_id
   where e.version=5)=1132,
  'every v5 option must have a server-only option-key row'
);

select pg_temp.dm_assert(
  not exists(
    select 1
    from public.exercises e
    left join public.exercise_objectives eo on eo.exercise_id=e.id
    where e.version=5
    group by e.id
    having count(eo.objective_id)=0
  ),
  'every v5 exercise must map to at least one learning objective'
);

select pg_temp.dm_assert(
  not exists(
    select 1
    from public.learning_objectives lo
    left join public.exercises e
      on e.code=lo.topic_code || '__MASTERY' and e.version=5
    group by lo.id
    having count(e.id)<>1
  ),
  'each objective must have exactly one mastery/performance exercise'
);

-- Every v5 MCQ: >=2 options and exactly one correct key.
select pg_temp.dm_assert(
  not exists(
    select e.id
    from public.exercises e
    join public.exercise_options eo on eo.exercise_id=e.id
    left join public.exercise_option_keys k on k.option_id=eo.id
    where e.version=5 and e.code like '%__MCQ_%'
    group by e.id
    having count(eo.id)<2
       or count(*) filter(where k.is_correct)<>1
  ),
  'each v5 MCQ must have >=2 options and exactly one correct answer'
);

-- ---------- Answer-key isolation ----------
select pg_temp.dm_assert(
  not has_table_privilege('anon','public.exercise_solutions','SELECT'),
  'anon unexpectedly has SELECT on exercise_solutions'
);
select pg_temp.dm_assert(
  not has_table_privilege('authenticated','public.exercise_solutions','SELECT'),
  'authenticated unexpectedly has SELECT on exercise_solutions'
);
select pg_temp.dm_assert(
  not has_table_privilege('anon','public.exercise_option_keys','SELECT'),
  'anon unexpectedly has SELECT on exercise_option_keys'
);
select pg_temp.dm_assert(
  not has_table_privilege('authenticated','public.exercise_option_keys','SELECT'),
  'authenticated unexpectedly has SELECT on exercise_option_keys'
);
select pg_temp.dm_assert(
  (select relrowsecurity from pg_class where oid='public.exercise_solutions'::regclass),
  'RLS must be enabled on exercise_solutions'
);
select pg_temp.dm_assert(
  (select relrowsecurity from pg_class where oid='public.exercise_option_keys'::regclass),
  'RLS must be enabled on exercise_option_keys'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from pg_policies
    where schemaname='public'
      and tablename in ('exercise_solutions','exercise_option_keys')
  ),
  'answer-key tables must have no client RLS policies'
);

-- ---------- RLS/security policy structure ----------
select pg_temp.dm_assert(
  not has_table_privilege('anon','public.learning_objectives','SELECT'),
  'anonymous curriculum read privilege must be revoked'
);
select pg_temp.dm_assert(
  exists(
    select 1 from pg_policies
    where schemaname='public'
      and tablename='learning_objectives'
      and policyname='dm_member_read_learning_objectives'
      and qual ilike '%is_private_app_member%'
  ),
  'learning_objectives must be member-only under RLS'
);
select pg_temp.dm_assert(
  exists(
    select 1 from pg_policies
    where schemaname='public'
      and tablename='content_items'
      and policyname='dm_member_read_published_content_items'
      and qual ilike '%is_private_app_member%'
  ),
  'published content must be member-only'
);
select pg_temp.dm_assert(
  exists(
    select 1 from pg_policies
    where schemaname='public'
      and tablename='exercises'
      and policyname='dm_member_read_published_exercises'
      and qual ilike '%is_private_app_member%'
  ),
  'published exercises must be member-only'
);

-- All core learner tables must have RLS enabled.
select pg_temp.dm_assert(
  not exists(
    select 1
    from unnest(array[
      'profiles','study_preferences','user_objective_state','review_events',
      'exercise_attempts','attempt_errors','user_error_state','study_sessions',
      'daily_study_plans','daily_study_plan_items','tutor_threads','tutor_messages',
      'assessment_runs','assessment_run_scores'
    ]) t(name)
    join pg_class c on c.oid=('public.'||t.name)::regclass
    where not c.relrowsecurity
  ),
  'one or more learner/runtime tables have RLS disabled'
);

-- ---------- Foreign keys ----------
select pg_temp.dm_assert(
  not exists(
    select 1
    from pg_constraint
    where contype='f'
      and connamespace='public'::regnamespace
      and not convalidated
  ),
  'one or more public foreign-key constraints are NOT VALID'
);

-- Explicit anti-orphan checks for the highest-value joins.
select pg_temp.dm_assert(
  not exists(
    select 1 from public.objective_content_items x
    left join public.learning_objectives lo on lo.id=x.objective_id
    left join public.content_items ci on ci.id=x.content_item_id
    where lo.id is null or ci.id is null
  ),
  'orphan objective_content_items row'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from public.exercise_objectives x
    left join public.exercises e on e.id=x.exercise_id
    left join public.learning_objectives lo on lo.id=x.objective_id
    where e.id is null or lo.id is null
  ),
  'orphan exercise_objectives row'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from public.exercise_solutions s
    left join public.exercises e on e.id=s.exercise_id
    where e.id is null
  ),
  'orphan exercise_solutions row'
);

-- ---------- Dependency graph ----------
select pg_temp.dm_assert(
  (select count(*) from public.objective_prerequisites where is_required)=191,
  'hard prerequisite edge count mismatch'
);
select pg_temp.dm_assert(
  (select count(*) from public.objective_relations r
   join public.objective_relation_types rt on rt.id=r.relation_type_id
   where rt.code='SEQUENCING')=309,
  'sequencing edge count mismatch'
);
select pg_temp.dm_assert(
  (select count(*) from public.objective_relations r
   join public.objective_relation_types rt on rt.id=r.relation_type_id
   where rt.code='REINFORCES')=1166,
  'reinforces edge count mismatch'
);

-- HARD graph must be acyclic.
select pg_temp.dm_assert(
  not exists(
    with recursive walk(start_id,node_id,path,cycle) as (
      select op.objective_id,
             op.prerequisite_objective_id,
             array[op.objective_id,op.prerequisite_objective_id]::uuid[],
             false
      from public.objective_prerequisites op
      where op.is_required
      union all
      select w.start_id,
             op.prerequisite_objective_id,
             w.path || op.prerequisite_objective_id,
             op.prerequisite_objective_id=any(w.path)
      from walk w
      join public.objective_prerequisites op on op.objective_id=w.node_id
      where op.is_required and not w.cycle
    )
    select 1 from walk where cycle limit 1
  ),
  'cycle detected in HARD prerequisite graph'
);

-- SEQUENCING graph must be acyclic.
select pg_temp.dm_assert(
  not exists(
    with recursive walk(start_id,node_id,path,cycle) as (
      select r.source_objective_id,
             r.target_objective_id,
             array[r.source_objective_id,r.target_objective_id]::uuid[],
             false
      from public.objective_relations r
      join public.objective_relation_types rt on rt.id=r.relation_type_id
      where rt.code='SEQUENCING'
      union all
      select w.start_id,
             r.target_objective_id,
             w.path || r.target_objective_id,
             r.target_objective_id=any(w.path)
      from walk w
      join public.objective_relations r on r.source_objective_id=w.node_id
      join public.objective_relation_types rt on rt.id=r.relation_type_id
      where rt.code='SEQUENCING' and not w.cycle
    )
    select 1 from walk where cycle limit 1
  ),
  'cycle detected in SEQUENCING graph'
);

-- Regression checks from the audited A1-SAT/A1-VER dependency correction.
select pg_temp.dm_assert(
  exists(
    select 1 from public.objective_prerequisites op
    join public.learning_objectives t on t.id=op.objective_id
    join public.learning_objectives p on p.id=op.prerequisite_objective_id
    where t.topic_code='A1-SAT-004' and p.topic_code='A1-SAT-001' and op.is_required
  ),
  'A1-SAT-004 must hard-depend on A1-SAT-001'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from public.objective_prerequisites op
    join public.learning_objectives t on t.id=op.objective_id
    join public.learning_objectives p on p.id=op.prerequisite_objective_id
    where t.topic_code='A1-SAT-004' and p.topic_code='A1-SAT-003' and op.is_required
  ),
  'A1-SAT-003 must NOT hard-lock A1-SAT-004'
);
select pg_temp.dm_assert(
  exists(
    select 1 from public.objective_prerequisites op
    join public.learning_objectives t on t.id=op.objective_id
    join public.learning_objectives p on p.id=op.prerequisite_objective_id
    where t.topic_code='A1-VER-002' and p.topic_code='A1-SAT-001' and op.is_required
  )
  and not exists(
    select 1 from public.objective_prerequisites op
    join public.learning_objectives t on t.id=op.objective_id
    join public.learning_objectives p on p.id=op.prerequisite_objective_id
    where t.topic_code='A1-VER-002' and p.topic_code='A1-VER-001' and op.is_required
  ),
  'sein must not be hard-dependent on regular Präsens'
);
select pg_temp.dm_assert(
  exists(
    select 1 from public.objective_prerequisites op
    join public.learning_objectives t on t.id=op.objective_id
    join public.learning_objectives p on p.id=op.prerequisite_objective_id
    where t.topic_code='A1-VER-004' and p.topic_code='A1-VER-001' and op.is_required
  ),
  'stem-vowel-change objective must hard-depend on regular Präsens'
);


-- ---------- v5.2 pedagogy runtime completeness ----------
select pg_temp.dm_assert(
  (select count(*) from public.review_profiles where code in ('R-GRAM','R-LEX','R-SKILL','R-EXAM','R-FSP'))=5,
  'five review profiles must exist'
);
select pg_temp.dm_assert(
  (select count(*) from public.review_profile_steps rps join public.review_profiles rp on rp.id=rps.review_profile_id where rp.code in ('R-GRAM','R-LEX','R-SKILL','R-EXAM','R-FSP'))=25,
  'expected 25 explicit review-profile steps'
);
select pg_temp.dm_assert(
  (select count(*) from public.objective_review_profiles where is_primary)=310
  and not exists(
    select lo.id
    from public.learning_objectives lo
    left join public.objective_review_profiles orp
      on orp.objective_id=lo.id and orp.is_primary
    group by lo.id
    having count(orp.review_profile_id)<>1
  ),
  'every objective must have exactly one primary review profile'
);
select pg_temp.dm_assert(
  (select count(*) from public.objective_bundle_types where is_primary)=310
  and not exists(
    select lo.id
    from public.learning_objectives lo
    left join public.objective_bundle_types obt
      on obt.objective_id=lo.id and obt.is_primary
    group by lo.id
    having count(obt.bundle_type_id)<>1
  ),
  'every objective must have exactly one primary bundle type'
);
select pg_temp.dm_assert(
  (select count(*) from public.error_types)=34,
  'error taxonomy must contain the 34 seeded parent/child types'
);
select pg_temp.dm_assert(
  (select count(*) from public.assessment_systems where code in ('GOETHE_B2','FSP_GENERIC'))=2,
  'Goethe/FSP assessment systems missing'
);
select pg_temp.dm_assert(
  (select count(*) from public.assessment_sections a join public.assessment_systems s on s.id=a.assessment_system_id where s.code in ('GOETHE_B2','FSP_GENERIC'))=7,
  'expected 7 Goethe/FSP assessment sections'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_sets where is_published)=10,
  'expected 2 Goethe + 8 FSP simulation sets'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_tasks)=152,
  'expected 152 structured simulation tasks'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_task_secrets)=152,
  'every simulation task must have a server-only secret row'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_tasks st
   join public.simulation_sets ss on ss.id=st.simulation_set_id
   where ss.kind='GOETHE_FULL')=128,
  'expected 128 structured Goethe tasks'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_tasks st
   join public.simulation_sets ss on ss.id=st.simulation_set_id
   where ss.kind='FSP_CASE')=24,
  'expected 24 structured FSP station tasks'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_sets
   where kind='GOETHE_FULL'
     and metadata ? 'source_blocks')=2,
  'both Goethe simulation sets must include member-readable source passages'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from public.simulation_tasks
    where public_payload::text ~ '"(answer|rationale|transcript|patient_card|model_opening)"[[:space:]]*:'
  ),
  'simulation public_payload leaks a secret key'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from public.simulation_sets
    where metadata::text ~ '"(answer|rationale|transcript|patient_card|model_opening)"[[:space:]]*:'
  ),
  'simulation set metadata leaks a secret key'
);
select pg_temp.dm_assert(
  not has_table_privilege('anon','public.simulation_task_secrets','SELECT')
  and not has_table_privilege('authenticated','public.simulation_task_secrets','SELECT'),
  'simulation secrets must not be client-readable'
);
select pg_temp.dm_assert(
  not exists(select 1 from pg_policies where schemaname='public' and tablename='simulation_task_secrets'),
  'simulation secret table must have no client RLS policy'
);
select pg_temp.dm_assert(
  not has_table_privilege('authenticated','public.simulation_attempts','INSERT')
  and not has_table_privilege('authenticated','public.simulation_attempts','UPDATE')
  and not has_table_privilege('authenticated','public.simulation_attempts','DELETE'),
  'authenticated users must write simulation attempts only through secure RPC/server paths'
);
select pg_temp.dm_assert(
  has_function_privilege('authenticated','public.submit_simulation_choice(text,text)','EXECUTE')
  and has_function_privilege('authenticated','public.submit_simulation_open_response(text,text,jsonb)','EXECUTE')
  and has_function_privilege('authenticated','public.get_simulation_review(text)','EXECUTE')
  and has_function_privilege('authenticated','public.get_simulation_section_result(text,text)','EXECUTE'),
  'secure simulation submission/review/result RPC grants are incomplete'
);
select pg_temp.dm_assert(
  (select count(*) from public.study_preferences sp
   join public.private_app_members m on m.user_id=sp.user_id
   where m.is_active and m.handle in ('mert','kardelen'))=2,
  'both private members need study_preferences'
);
select pg_temp.dm_assert(
  not exists(
    select 1 from public.study_preferences sp
    join public.private_app_members m on m.user_id=sp.user_id
    where m.is_active
      and (
        sp.daily_minutes_target not between 10 and 720
        or sp.mastery_target<=0 or sp.mastery_target>1
        or sp.goethe_readiness_target<0.6000 or sp.goethe_readiness_target>1.0000
        or sp.fsp_region is null
        or sp.current_goal is null
      )
  ),
  'private-member runtime preferences are invalid'
);

-- Goethe/FSP diagnostic performance objectives must not be hard-locked.
select pg_temp.dm_assert(
  not exists(
    select 1 from public.objective_prerequisites op
    join public.learning_objectives lo on lo.id=op.objective_id
    where op.is_required and (lo.topic_code like 'GOE-%' or lo.topic_code like 'FSP-%')
  ),
  'Goethe/FSP objectives must remain diagnostically accessible; use SEQUENCING, not HARD locks'
);


-- ---------- v5.2 authoritative learner-state write isolation ----------
select pg_temp.dm_assert(
  not has_table_privilege('authenticated','public.study_preferences','INSERT')
  and not has_table_privilege('authenticated','public.study_preferences','UPDATE')
  and not has_table_privilege('authenticated','public.study_preferences','DELETE')
  and not has_table_privilege('authenticated','public.user_objective_state','INSERT')
  and not has_table_privilege('authenticated','public.user_objective_state','UPDATE')
  and not has_table_privilege('authenticated','public.user_objective_state','DELETE')
  and not has_table_privilege('authenticated','public.review_events','INSERT')
  and not has_table_privilege('authenticated','public.review_events','UPDATE')
  and not has_table_privilege('authenticated','public.review_events','DELETE')
  and not has_table_privilege('authenticated','public.exercise_attempts','INSERT')
  and not has_table_privilege('authenticated','public.exercise_attempts','UPDATE')
  and not has_table_privilege('authenticated','public.exercise_attempts','DELETE')
  and not has_table_privilege('authenticated','public.user_error_state','INSERT')
  and not has_table_privilege('authenticated','public.user_error_state','UPDATE')
  and not has_table_privilege('authenticated','public.user_error_state','DELETE')
  and not has_table_privilege('authenticated','public.daily_study_plans','INSERT')
  and not has_table_privilege('authenticated','public.daily_study_plans','UPDATE')
  and not has_table_privilege('authenticated','public.daily_study_plans','DELETE')
  and not has_table_privilege('authenticated','public.assessment_runs','INSERT')
  and not has_table_privilege('authenticated','public.assessment_runs','UPDATE')
  and not has_table_privilege('authenticated','public.assessment_runs','DELETE'),
  'authenticated clients can directly mutate one or more authoritative learner-state tables'
);

select pg_temp.dm_assert(
  not has_table_privilege('authenticated','public.attempt_errors','INSERT')
  and not has_table_privilege('authenticated','public.attempt_errors','UPDATE')
  and not has_table_privilege('authenticated','public.attempt_errors','DELETE')
  and not has_table_privilege('authenticated','public.daily_study_plan_items','INSERT')
  and not has_table_privilege('authenticated','public.daily_study_plan_items','UPDATE')
  and not has_table_privilege('authenticated','public.daily_study_plan_items','DELETE')
  and not has_table_privilege('authenticated','public.assessment_run_scores','INSERT')
  and not has_table_privilege('authenticated','public.assessment_run_scores','UPDATE')
  and not has_table_privilege('authenticated','public.assessment_run_scores','DELETE'),
  'authenticated clients can directly mutate one or more authoritative child-state tables'
);

select pg_temp.dm_assert(
  has_function_privilege('authenticated','public.update_my_study_preferences(jsonb)','EXECUTE'),
  'authenticated members need the whitelisted preference-update RPC'
);

select pg_temp.dm_assert(
  not exists(
    select 1 from public.study_preferences
    where mastery_target < 0.8000 or mastery_target > 1.0000
  ),
  'mastery_target must remain within the engine-safe 0.80..1.00 range'
);

-- ---------- Private member structure ----------
select pg_temp.dm_assert(
  (select count(*) from public.private_app_members
   where is_active and handle in ('mert','kardelen'))=2
  and (select count(*) from public.private_app_members
       where is_active and handle='preview')<=1,
  'exactly two active canonical members and at most one optional preview member are required'
);
select pg_temp.dm_assert(
  exists(select 1 from public.private_app_members where handle='mert' and is_active),
  'active mert member missing'
);
select pg_temp.dm_assert(
  exists(select 1 from public.private_app_members where handle='kardelen' and is_active),
  'active kardelen member missing'
);

select
  'PASS' as status,
  310 as objectives,
  721 as exercises,
  191 as hard_edges,
  309 as sequencing_edges,
  1166 as reinforces_edges,
  'answer keys isolated; FK/RLS/dependency checks passed' as summary;
