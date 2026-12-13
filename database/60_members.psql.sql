-- Deutsch Master Runtime v5.2 - private member bootstrap
-- psql variables required:
--   -v mert_uuid='<AUTH UUID>'
--   -v kardelen_uuid='<AUTH UUID>'
\set ON_ERROR_STOP on

create or replace function pg_temp.dm_assert(ok boolean, msg text)
returns void language plpgsql as $$
begin
  if not ok then
    raise exception 'ASSERTION FAILED: %', msg;
  end if;
end $$;

begin;

select pg_temp.dm_assert(
  exists(select 1 from auth.users where id=:'mert_uuid'::uuid),
  'MERT_AUTH_UUID does not exist in auth.users'
);
select pg_temp.dm_assert(
  exists(select 1 from auth.users where id=:'kardelen_uuid'::uuid),
  'KARDELEN_AUTH_UUID does not exist in auth.users'
);
select pg_temp.dm_assert(
  :'mert_uuid'::uuid <> :'kardelen_uuid'::uuid,
  'mert and kardelen must be different auth users'
);

delete from public.private_app_members
where handle='mert' and user_id<>:'mert_uuid'::uuid;
delete from public.private_app_members
where handle='kardelen' and user_id<>:'kardelen_uuid'::uuid;

insert into public.private_app_members(user_id,handle,is_active)
values (:'mert_uuid'::uuid,'mert',true)
on conflict(user_id) do update set handle='mert',is_active=true;

insert into public.private_app_members(user_id,handle,is_active)
values (:'kardelen_uuid'::uuid,'kardelen',true)
on conflict(user_id) do update set handle='kardelen',is_active=true;

insert into public.profiles(user_id,display_name)
values (:'mert_uuid'::uuid,'Mert')
on conflict(user_id) do nothing;

insert into public.profiles(user_id,display_name)
values (:'kardelen_uuid'::uuid,'Kardelen')
on conflict(user_id) do nothing;


-- Ensure both users have a runtime preference row.
insert into public.study_preferences(
  user_id,curriculum_id,daily_minutes_target,tutor_language,mastery_target,
  adaptive_reviews,fast_track_enabled,goethe_readiness_target,fsp_region,current_goal
)
select :'mert_uuid'::uuid,c.id,180,'tr',0.8000,true,true,0.7500,'GENERIC_BAEK','GOETHE_B2_THEN_FSP'
from public.curricula c where c.code='DE_MASTER'
on conflict(user_id) do update
set curriculum_id=excluded.curriculum_id,
    daily_minutes_target=coalesce(public.study_preferences.daily_minutes_target,180),
    tutor_language='tr',
    adaptive_reviews=true,
    fast_track_enabled=coalesce(public.study_preferences.fast_track_enabled,true),
    goethe_readiness_target=coalesce(public.study_preferences.goethe_readiness_target,0.7500);

insert into public.study_preferences(
  user_id,curriculum_id,daily_minutes_target,tutor_language,mastery_target,
  adaptive_reviews,fast_track_enabled,goethe_readiness_target,fsp_region,current_goal
)
select :'kardelen_uuid'::uuid,c.id,180,'tr',0.8000,true,true,0.7500,'GENERIC_BAEK','GOETHE_B2_THEN_FSP'
from public.curricula c where c.code='DE_MASTER'
on conflict(user_id) do update
set curriculum_id=excluded.curriculum_id,
    daily_minutes_target=coalesce(public.study_preferences.daily_minutes_target,180),
    tutor_language='tr',
    adaptive_reviews=true,
    fast_track_enabled=coalesce(public.study_preferences.fast_track_enabled,true),
    goethe_readiness_target=coalesce(public.study_preferences.goethe_readiness_target,0.7500);

select pg_temp.dm_assert(
  (select count(*) from public.private_app_members
   where is_active and handle in ('mert','kardelen'))=2
  and (select count(*) from public.private_app_members
       where is_active and handle='preview')<=1,
  'exactly two active canonical members and at most one optional preview member are required'
);
select pg_temp.dm_assert(
  exists(select 1 from public.private_app_members where user_id=:'mert_uuid'::uuid and handle='mert' and is_active),
  'mert mapping failed'
);
select pg_temp.dm_assert(
  exists(select 1 from public.private_app_members where user_id=:'kardelen_uuid'::uuid and handle='kardelen' and is_active),
  'kardelen mapping failed'
);

commit;
