-- Deutsch Master v5.2 secure submission / review smoke tests.
-- Requires -v mert_uuid='<AUTH UUID>'
\set ON_ERROR_STOP on

create or replace function pg_temp.dm_assert(ok boolean,msg text)
returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'ASSERTION FAILED: %',msg; end if;
end $$;

create or replace function pg_temp.dm_expect_failure(q text)
returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when others then
  return true;
end $$;

begin;

create temporary table dm_submit_ctx as
select
  e.code as mcq_code,
  eo.option_order as correct_option_order,
  st.task_code as sim_code,
  st.set_code as sim_set_code,
  st.section_code as sim_section_code,
  sts.secret_payload->>'answer' as sim_answer,
  (select fst.task_code
   from public.simulation_tasks fst
   join public.simulation_sets fss on fss.id=fst.simulation_set_id and fss.kind='FSP_CASE'
   join public.simulation_task_secrets fsec on fsec.simulation_task_id=fst.id
   where not (fsec.secret_payload ? 'answer')
   order by fst.task_code limit 1) as fsp_open_code
from public.exercises e
join public.exercise_options eo on eo.exercise_id=e.id
join public.exercise_option_keys eok on eok.option_id=eo.id and eok.is_correct
cross join lateral (
  select st.task_code,st.id,ssset.code as set_code,asec.code as section_code
  from public.simulation_tasks st
  join public.simulation_sets ssset on ssset.id=st.simulation_set_id and ssset.kind='GOETHE_FULL'
  join public.assessment_sections asec on asec.id=st.assessment_section_id
  join public.simulation_task_secrets ss on ss.simulation_task_id=st.id
  where ss.secret_payload ? 'answer'
  order by st.task_code limit 1
) st
join public.simulation_task_secrets sts on sts.simulation_task_id=st.id
where e.version=5 and e.code like '%__MCQ_%'
order by e.code limit 1;

grant select on dm_submit_ctx to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub',:'mert_uuid',true);

select pg_temp.dm_assert(
  (select is_correct from public.submit_mcq_answer(
    (select mcq_code from dm_submit_ctx),
    (select correct_option_order from dm_submit_ctx),
    3::smallint,null::integer
  ))=true,
  'secure MCQ submission failed on known-correct option'
);

select pg_temp.dm_assert(
  (select accepted from public.submit_simulation_choice(
    (select sim_code from dm_submit_ctx),
    (select sim_answer from dm_submit_ctx)
  ))=true,
  'blind simulation-choice submission failed'
);

select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'select public.get_simulation_review(' || quote_literal((select sim_code from dm_submit_ctx)) || ')'
  ),
  'Goethe item review became available before the whole section was submitted'
);

select pg_temp.dm_assert(
  (select complete from public.get_simulation_section_result(
     (select sim_set_code from dm_submit_ctx),
     (select sim_section_code from dm_submit_ctx)
   ))=false,
  'Goethe section incorrectly reports complete after only one closed item submission'
);

select pg_temp.dm_assert(
  public.submit_simulation_open_response(
    (select fsp_open_code from dm_submit_ctx),
    'Sentetik test yanıtı; gerçek hasta verisi içermez.',
    '{"source":"rls_smoke_test"}'::jsonb
  ) is not null,
  'secure open simulation submission failed'
);

select pg_temp.dm_assert(
  public.get_simulation_review((select fsp_open_code from dm_submit_ctx)) ? 'patient_card',
  'FSP review material was not released after own task submission'
);

-- Direct authenticated insert is intentionally revoked; writes must use RPC/server paths.
select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'insert into public.simulation_attempts(user_id,simulation_task_id,attempt_no,response_text) ' ||
    'select auth.uid(),id,999999,''forbidden direct insert'' from public.simulation_tasks limit 1'
  ),
  'authenticated user can bypass secure simulation submission RPCs'
);

reset role;
rollback;

select 'PASS' as status,
       'secure MCQ + blind Goethe submit + section-gated review + open FSP review passed' as test;
