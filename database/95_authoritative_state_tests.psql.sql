-- Deutsch Master v5.2 authoritative learner-state security tests.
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

set local role authenticated;
select set_config('request.jwt.claim.sub',:'mert_uuid',true);

select pg_temp.dm_assert(
  exists(select 1 from public.study_preferences where user_id=auth.uid()),
  'mert cannot read own study preferences'
);

select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'update public.study_preferences set mastery_target=0.10 where user_id=auth.uid()'
  ),
  'authenticated user can directly lower the engine mastery threshold'
);

select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'insert into public.user_objective_state(user_id,objective_id,status,mastery_score) ' ||
    'select auth.uid(),id,''mastered'',1 from public.learning_objectives order by topic_code limit 1'
  ),
  'authenticated user can directly forge objective mastery'
);

select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'insert into public.exercise_attempts(user_id,exercise_id,attempt_no,is_correct,submitted_at) ' ||
    'select auth.uid(),id,999999,true,now() from public.exercises order by code limit 1'
  ),
  'authenticated user can directly forge exercise attempts'
);

select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'insert into public.review_events(user_id,objective_id,reviewed_at,outcome) ' ||
    'select auth.uid(),id,now(),5 from public.learning_objectives order by topic_code limit 1'
  ),
  'authenticated user can directly forge review events'
);

select pg_temp.dm_assert(
  (public.update_my_study_preferences(
    jsonb_build_object('daily_minutes_target',181,'fast_track_enabled',false)
  )->>'daily_minutes_target')::integer=181,
  'whitelisted preference RPC did not update daily target'
);

select pg_temp.dm_assert(
  (select fast_track_enabled=false
   from public.study_preferences
   where user_id=auth.uid()),
  'whitelisted preference RPC did not update fast-track'
);

select pg_temp.dm_assert(
  pg_temp.dm_expect_failure(
    'select public.update_my_study_preferences(''{"mastery_target":0.1}''::jsonb)'
  ),
  'preference RPC accepts protected mastery_target'
);

reset role;
rollback;

select 'PASS' as status,
       'authoritative learner-state writes are server/RPC controlled; user preference whitelist passed' as test;
