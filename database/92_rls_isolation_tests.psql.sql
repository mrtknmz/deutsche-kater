-- Deutsch Master Runtime v5.2
-- Live RLS integration test for mert/kardelen.
-- Requires psql variables:
--   -v mert_uuid='<AUTH UUID>' -v kardelen_uuid='<AUTH UUID>'
-- All test data is rolled back.
\set ON_ERROR_STOP on

create or replace function pg_temp.dm_assert(ok boolean, msg text)
returns void language plpgsql as $$
begin
  if ok is distinct from true then
    raise exception 'ASSERTION FAILED: %', msg;
  end if;
end $$;

begin;

create temporary table dm_test_ctx(
  mert uuid not null,
  kardelen uuid not null,
  rogue uuid not null,
  mert_session uuid not null,
  kardelen_session uuid not null,
  mert_sim_attempt uuid not null,
  kardelen_sim_attempt uuid not null
) on commit drop;

insert into dm_test_ctx
select
  :'mert_uuid'::uuid,
  :'kardelen_uuid'::uuid,
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid(),
  gen_random_uuid();

select pg_temp.dm_assert(
  exists(select 1 from public.private_app_members m,dm_test_ctx c where m.user_id=c.mert and m.handle='mert' and m.is_active),
  'mert is not mapped as an active private member'
);
select pg_temp.dm_assert(
  exists(select 1 from public.private_app_members m,dm_test_ctx c where m.user_id=c.kardelen and m.handle='kardelen' and m.is_active),
  'kardelen is not mapped as an active private member'
);

-- Ensure profiles exist (admin context), then create two disposable rows.
insert into public.profiles(user_id,display_name)
select mert,'Mert' from dm_test_ctx
on conflict(user_id) do nothing;
insert into public.profiles(user_id,display_name)
select kardelen,'Kardelen' from dm_test_ctx
on conflict(user_id) do nothing;

insert into public.study_sessions(id,user_id,session_type,summary)
select mert_session,mert,'rls_test','mert sentinel' from dm_test_ctx;
insert into public.study_sessions(id,user_id,session_type,summary)
select kardelen_session,kardelen,'rls_test','kardelen sentinel' from dm_test_ctx;

insert into public.simulation_attempts(id,user_id,simulation_task_id,attempt_no,response_text,submitted_at)
select c.mert_sim_attempt,c.mert,st.id,900001,'mert simulation sentinel',now()
from dm_test_ctx c
cross join lateral (select id from public.simulation_tasks order by task_code limit 1) st;

insert into public.simulation_attempts(id,user_id,simulation_task_id,attempt_no,response_text,submitted_at)
select c.kardelen_sim_attempt,c.kardelen,st.id,900002,'kardelen simulation sentinel',now()
from dm_test_ctx c
cross join lateral (select id from public.simulation_tasks order by task_code limit 1) st;

grant select on dm_test_ctx to authenticated;

-- ---------------- MERT ----------------
set local role authenticated;
select set_config('request.jwt.claim.sub',(select mert::text from dm_test_ctx),true);

select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives where is_active)=310,
  'mert cannot read the 310-objective private curriculum'
);
select pg_temp.dm_assert(
  (select count(*) from public.study_sessions s,dm_test_ctx c
   where s.id in (c.mert_session,c.kardelen_session))=1,
  'mert sees either zero or more than one of the two sentinel sessions'
);
select pg_temp.dm_assert(
  exists(select 1 from public.study_sessions s,dm_test_ctx c where s.id=c.mert_session),
  'mert cannot read own sentinel session'
);
select pg_temp.dm_assert(
  not exists(select 1 from public.study_sessions s,dm_test_ctx c where s.id=c.kardelen_session),
  'mert can read kardelen session'
);
select pg_temp.dm_assert(
  exists(select 1 from public.simulation_attempts a,dm_test_ctx c where a.id=c.mert_sim_attempt),
  'mert cannot read own simulation attempt'
);
select pg_temp.dm_assert(
  not exists(select 1 from public.simulation_attempts a,dm_test_ctx c where a.id=c.kardelen_sim_attempt),
  'mert can read kardelen simulation attempt'
);

with updated as (
  update public.study_sessions s
  set summary='cross-user write should not happen'
  from dm_test_ctx c
  where s.id=c.kardelen_session
  returning s.id
)
select pg_temp.dm_assert(
  (select count(*) from updated)=0,
  'mert can update kardelen session'
);

with updated as (
  update public.study_sessions s
  set summary='mert own write ok'
  from dm_test_ctx c
  where s.id=c.mert_session
  returning s.id
)
select pg_temp.dm_assert(
  (select count(*) from updated)=1,
  'mert cannot update own session'
);

reset role;

-- ---------------- KARDELEN ----------------
set local role authenticated;
select set_config('request.jwt.claim.sub',(select kardelen::text from dm_test_ctx),true);

select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives where is_active)=310,
  'kardelen cannot read the 310-objective private curriculum'
);
select pg_temp.dm_assert(
  (select count(*) from public.study_sessions s,dm_test_ctx c
   where s.id in (c.mert_session,c.kardelen_session))=1,
  'kardelen sees either zero or more than one of the two sentinel sessions'
);
select pg_temp.dm_assert(
  exists(select 1 from public.study_sessions s,dm_test_ctx c where s.id=c.kardelen_session),
  'kardelen cannot read own sentinel session'
);
select pg_temp.dm_assert(
  not exists(select 1 from public.study_sessions s,dm_test_ctx c where s.id=c.mert_session),
  'kardelen can read mert session'
);
select pg_temp.dm_assert(
  exists(select 1 from public.simulation_attempts a,dm_test_ctx c where a.id=c.kardelen_sim_attempt),
  'kardelen cannot read own simulation attempt'
);
select pg_temp.dm_assert(
  not exists(select 1 from public.simulation_attempts a,dm_test_ctx c where a.id=c.mert_sim_attempt),
  'kardelen can read mert simulation attempt'
);

with updated as (
  update public.study_sessions s
  set summary='cross-user write should not happen'
  from dm_test_ctx c
  where s.id=c.mert_session
  returning s.id
)
select pg_temp.dm_assert(
  (select count(*) from updated)=0,
  'kardelen can update mert session'
);

with updated as (
  update public.study_sessions s
  set summary='kardelen own write ok'
  from dm_test_ctx c
  where s.id=c.kardelen_session
  returning s.id
)
select pg_temp.dm_assert(
  (select count(*) from updated)=1,
  'kardelen cannot update own session'
);

reset role;

-- ---------------- NON-MEMBER AUTHENTICATED JWT ----------------
set local role authenticated;
select set_config('request.jwt.claim.sub',(select rogue::text from dm_test_ctx),true);

select pg_temp.dm_assert(
  (select count(*) from public.learning_objectives)=0,
  'an authenticated non-member can read private curriculum'
);
select pg_temp.dm_assert(
  (select count(*) from public.content_items)=0,
  'an authenticated non-member can read private content'
);
select pg_temp.dm_assert(
  (select count(*) from public.study_sessions s,dm_test_ctx c
   where s.id in (c.mert_session,c.kardelen_session))=0,
  'an authenticated non-member can read member runtime rows'
);
select pg_temp.dm_assert(
  (select count(*) from public.simulation_attempts a,dm_test_ctx c
   where a.id in (c.mert_sim_attempt,c.kardelen_sim_attempt))=0,
  'an authenticated non-member can read member simulation attempts'
);
select pg_temp.dm_assert(
  (select count(*) from public.private_app_members)=0,
  'non-member can enumerate private_app_members'
);

reset role;

rollback;

select
  'PASS' as status,
  'mert/kardelen runtime + simulation isolation, member-only curriculum, non-member denial' as rls_integration_test;

