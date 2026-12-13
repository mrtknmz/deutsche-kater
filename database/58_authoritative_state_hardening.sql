-- Deutsch Master Runtime v5.2
-- Authoritative learner-state write hardening.
--
-- The browser may READ its own progress/history, but cannot directly forge mastery,
-- attempts, reviews, error state, plans, or assessment scores.
-- Those mutations must go through vetted SECURITY DEFINER RPCs or trusted server-only
-- deterministic code using the Supabase service role.

begin;

-- Pedagogical unlock threshold is an engine invariant, not a user preference.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname='study_preferences_mastery_target_floor_check'
      and conrelid='public.study_preferences'::regclass
  ) then
    alter table public.study_preferences
      add constraint study_preferences_mastery_target_floor_check
      check (mastery_target between 0.8000 and 1.0000);
  end if;
end $$;

-- Remove browser write privileges from authoritative state tables.
do $$
declare
  t text;
begin
  foreach t in array array[
    'study_preferences',
    'user_objective_state',
    'review_events',
    'exercise_attempts',
    'attempt_errors',
    'user_error_state',
    'daily_study_plans',
    'daily_study_plan_items',
    'assessment_runs',
    'assessment_run_scores'
  ]
  loop
    execute format('revoke insert, update, delete on table public.%I from authenticated',t);
    execute format('grant select on table public.%I to authenticated, service_role',t);
    execute format('grant select, insert, update, delete on table public.%I to service_role',t);
  end loop;
end $$;

-- Sequences for authoritative event rows are no longer browser-usable.
revoke usage, select on sequence public.review_events_id_seq from authenticated;
revoke usage, select on sequence public.exercise_attempts_id_seq from authenticated;
revoke usage, select on sequence public.attempt_errors_id_seq from authenticated;
grant usage, select on sequence public.review_events_id_seq to service_role;
grant usage, select on sequence public.exercise_attempts_id_seq to service_role;
grant usage, select on sequence public.attempt_errors_id_seq to service_role;

-- Convert direct authoritative tables from ALL to read-own policies.
drop policy if exists study_preferences_own_all on public.study_preferences;
drop policy if exists study_preferences_own_select on public.study_preferences;
create policy study_preferences_own_select on public.study_preferences
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

drop policy if exists user_objective_state_own_all on public.user_objective_state;
drop policy if exists user_objective_state_own_select on public.user_objective_state;
create policy user_objective_state_own_select on public.user_objective_state
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

drop policy if exists review_events_own_all on public.review_events;
drop policy if exists review_events_own_select on public.review_events;
create policy review_events_own_select on public.review_events
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

drop policy if exists exercise_attempts_own_all on public.exercise_attempts;
drop policy if exists exercise_attempts_own_select on public.exercise_attempts;
create policy exercise_attempts_own_select on public.exercise_attempts
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

drop policy if exists user_error_state_own_all on public.user_error_state;
drop policy if exists user_error_state_own_select on public.user_error_state;
create policy user_error_state_own_select on public.user_error_state
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

drop policy if exists daily_plans_own_all on public.daily_study_plans;
drop policy if exists daily_plans_own_select on public.daily_study_plans;
create policy daily_plans_own_select on public.daily_study_plans
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

drop policy if exists assessment_runs_own_all on public.assessment_runs;
drop policy if exists assessment_runs_own_select on public.assessment_runs;
create policy assessment_runs_own_select on public.assessment_runs
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

-- Child tables: keep/replace only their read-own policies.
drop policy if exists attempt_errors_own_insert on public.attempt_errors;
drop policy if exists attempt_errors_own_update on public.attempt_errors;
drop policy if exists attempt_errors_own_delete on public.attempt_errors;
drop policy if exists attempt_errors_own_select on public.attempt_errors;
create policy attempt_errors_own_select on public.attempt_errors
for select to authenticated
using (
  public.is_private_app_member()
  and exists (
    select 1
    from public.exercise_attempts ea
    where ea.id=attempt_id and ea.user_id=auth.uid()
  )
);

drop policy if exists plan_items_own_insert on public.daily_study_plan_items;
drop policy if exists plan_items_own_update on public.daily_study_plan_items;
drop policy if exists plan_items_own_delete on public.daily_study_plan_items;
drop policy if exists plan_items_own_select on public.daily_study_plan_items;
create policy plan_items_own_select on public.daily_study_plan_items
for select to authenticated
using (
  public.is_private_app_member()
  and exists (
    select 1
    from public.daily_study_plans p
    where p.id=plan_id and p.user_id=auth.uid()
  )
);

drop policy if exists assessment_scores_own_insert on public.assessment_run_scores;
drop policy if exists assessment_scores_own_update on public.assessment_run_scores;
drop policy if exists assessment_scores_own_delete on public.assessment_run_scores;
drop policy if exists assessment_scores_own_select on public.assessment_run_scores;
create policy assessment_scores_own_select on public.assessment_run_scores
for select to authenticated
using (
  public.is_private_app_member()
  and exists (
    select 1
    from public.assessment_runs ar
    where ar.id=assessment_run_id and ar.user_id=auth.uid()
  )
);

-- Whitelisted user-adjustable settings. Engine thresholds cannot be patched.
create or replace function public.update_my_study_preferences(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid:=auth.uid();
  v_bad_key text;
  v_minutes integer;
  v_region text;
  v_goal text;
begin
  if auth.uid() is null or not public.is_private_app_member() then
    raise exception 'private app membership required' using errcode='42501';
  end if;

  if p_patch is null or jsonb_typeof(p_patch)<>'object' then
    raise exception 'preference patch must be a JSON object' using errcode='22023';
  end if;

  select key into v_bad_key
  from jsonb_object_keys(p_patch) as x(key)
  where key not in (
    'daily_minutes_target',
    'preferred_study_time',
    'exam_target_date',
    'fast_track_enabled',
    'fsp_region',
    'current_goal'
  )
  limit 1;

  if v_bad_key is not null then
    raise exception 'preference key is not user-adjustable: %',v_bad_key using errcode='42501';
  end if;

  if p_patch ? 'daily_minutes_target' then
    v_minutes:=(p_patch->>'daily_minutes_target')::integer;
    if v_minutes is null or v_minutes<10 or v_minutes>720 then
      raise exception 'daily_minutes_target must be 10..720' using errcode='22023';
    end if;
  end if;

  if p_patch ? 'fsp_region' then
    v_region:=upper(trim(p_patch->>'fsp_region'));
    if v_region is null or v_region !~ '^[A-Z0-9_-]{2,64}$' then
      raise exception 'invalid fsp_region' using errcode='22023';
    end if;
  end if;

  if p_patch ? 'current_goal' then
    v_goal:=upper(trim(p_patch->>'current_goal'));
    if v_goal not in ('GOETHE_B2_THEN_FSP','GOETHE_B2','FSP','GENERAL_GERMAN') then
      raise exception 'invalid current_goal' using errcode='22023';
    end if;
  end if;

  update public.study_preferences sp
  set
    daily_minutes_target=case
      when p_patch ? 'daily_minutes_target' then v_minutes::smallint
      else sp.daily_minutes_target end,
    preferred_study_time=case
      when p_patch ? 'preferred_study_time'
        then nullif(p_patch->>'preferred_study_time','')::time
      else sp.preferred_study_time end,
    exam_target_date=case
      when p_patch ? 'exam_target_date'
        then nullif(p_patch->>'exam_target_date','')::date
      else sp.exam_target_date end,
    fast_track_enabled=case
      when p_patch ? 'fast_track_enabled'
        then (p_patch->>'fast_track_enabled')::boolean
      else sp.fast_track_enabled end,
    fsp_region=case
      when p_patch ? 'fsp_region' then v_region
      else sp.fsp_region end,
    current_goal=case
      when p_patch ? 'current_goal' then v_goal
      else sp.current_goal end,
    updated_at=now()
  where sp.user_id=v_user;

  if not found then
    raise exception 'study_preferences row is missing for current member' using errcode='23503';
  end if;

  return (
    select jsonb_build_object(
      'daily_minutes_target',sp.daily_minutes_target,
      'preferred_study_time',sp.preferred_study_time,
      'exam_target_date',sp.exam_target_date,
      'fast_track_enabled',sp.fast_track_enabled,
      'fsp_region',sp.fsp_region,
      'current_goal',sp.current_goal,
      'mastery_target',sp.mastery_target,
      'goethe_readiness_target',sp.goethe_readiness_target,
      'adaptive_reviews',sp.adaptive_reviews
    )
    from public.study_preferences sp
    where sp.user_id=v_user
  );
end;
$$;

revoke all on function public.update_my_study_preferences(jsonb) from public,anon;
grant execute on function public.update_my_study_preferences(jsonb) to authenticated,service_role;

commit;
