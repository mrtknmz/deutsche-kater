-- Deutsch Master v5.2 deterministic tutor RPC regression tests.
-- Requires -v mert_uuid='<AUTH UUID>' -v kardelen_uuid='<AUTH UUID>'
\set ON_ERROR_STOP on

create or replace function pg_temp.dm_assert(ok boolean,msg text)
returns void language plpgsql as $$
begin
  if ok is distinct from true then raise exception 'ASSERTION FAILED: %',msg; end if;
end $$;

begin;

-- Build a deterministic historical-unlock regression scenario for Mert.
-- A1-SAT-003 depends HARD on A1-SAT-002.
insert into public.user_objective_state(
  user_id,objective_id,status,mastery_score,first_seen_at,first_unlocked_at,first_mastered_at
)
select :'mert_uuid'::uuid,lo.id,'learning',0.2000,now(),now(),null
from public.learning_objectives lo where lo.topic_code='A1-SAT-002'
on conflict(user_id,objective_id) do update
set status='learning',mastery_score=0.2000,first_seen_at=coalesce(public.user_objective_state.first_seen_at,now()),
    first_unlocked_at=coalesce(public.user_objective_state.first_unlocked_at,now()),first_mastered_at=null;

insert into public.user_objective_state(
  user_id,objective_id,status,mastery_score,first_seen_at,first_unlocked_at,first_mastered_at
)
select :'mert_uuid'::uuid,lo.id,'learning',0.4000,now(),now(),null
from public.learning_objectives lo where lo.topic_code='A1-SAT-003'
on conflict(user_id,objective_id) do update
set status='learning',mastery_score=0.4000,first_seen_at=coalesce(public.user_objective_state.first_seen_at,now()),
    first_unlocked_at=now(),first_mastered_at=null;

-- A1-SAT-005 has the same weak prerequisite but is forced to be historically unseen.
delete from public.user_objective_state uos
using public.learning_objectives lo
where uos.user_id=:'mert_uuid'::uuid and uos.objective_id=lo.id and lo.topic_code='A1-SAT-005';

set local role authenticated;
select set_config('request.jwt.claim.sub',:'mert_uuid',true);

select pg_temp.dm_assert(
  (select count(*) from public.get_recommended_next_objectives(6)) between 1 and 6,
  'recommended-next RPC returned invalid cardinality for mert'
);

select pg_temp.dm_assert(
  (select unlock_state from public.get_objective_eligibility('A1-SAT-001')) in ('OPEN','OPEN_WITH_REVIEW','MASTERED'),
  'root objective A1-SAT-001 must not be hard locked'
);

select pg_temp.dm_assert(
  (select unlock_state from public.get_objective_eligibility('A1-SAT-003'))='OPEN_WITH_REVIEW',
  'historically unlocked target was re-locked after prerequisite decay'
);

select pg_temp.dm_assert(
  (select count(*) from public.get_unlock_blockers('A1-SAT-003'))=0,
  'historically unlocked target must have no true blockers'
);

select pg_temp.dm_assert(
  (select unlock_state from public.get_objective_eligibility('A1-SAT-005'))='LOCKED',
  'historically unseen target with weak HARD prerequisite must remain locked'
);

select pg_temp.dm_assert(
  (select count(*) from public.get_unlock_blockers('A1-SAT-005'))>=1,
  'locked target must expose its true HARD blocker'
);

select pg_temp.dm_assert(
  (select count(*) from public.get_reinforcement_targets('A1-SAT-003')) >= 0,
  'reinforcement RPC failed'
);

reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub',:'kardelen_uuid',true);

select pg_temp.dm_assert(
  (select count(*) from public.get_recommended_next_objectives(6)) between 1 and 6,
  'recommended-next RPC returned invalid cardinality for kardelen'
);

reset role;
rollback;

select 'PASS' as status,
       'eligibility, durable historical unlock, blocker and recommendation RPC tests passed' as test;
