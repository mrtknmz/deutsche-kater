-- Refresh pending suggestions when preferences change; keep existing study records.
begin;
alter table public.daily_study_plans add column plan_preferences_sha256 text
  check (plan_preferences_sha256 ~ '^[a-f0-9]{64}$');

create function public.r19_save_daily_plan(p_user_id uuid,p_plan_date date,p_target integer,p_items jsonb,p_preferences_sha256 text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid;v_curriculum uuid;v_item jsonb;v_plan public.daily_study_plans;
  v_order integer;v_minutes integer;v_duration integer;v_goal uuid;v_kind text;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select curriculum_id into v_curriculum from public.material_editions where is_active;
  if v_curriculum is null or not exists(select 1 from public.study_preferences where user_id=p_user_id and curriculum_id=v_curriculum) then
    raise exception 'R19_STALE_PLAN' using errcode='55000';end if;
  if p_plan_date is null or p_plan_date<>(current_timestamp at time zone 'Europe/Istanbul')::date
    or p_target is null or p_target not between 10 and 720 or jsonb_typeof(p_items) is distinct from 'array'
    or jsonb_array_length(p_items)>100 or p_preferences_sha256 is null or p_preferences_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'R19_INVALID_DAILY_PLAN' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_plan_date::text,0));
  select * into v_plan from public.daily_study_plans where user_id=p_user_id and plan_date=p_plan_date for update;
  if v_plan.id is not null then
    if v_plan.curriculum_id<>v_curriculum then raise exception 'R19_STALE_PLAN' using errcode='55000';end if;
    if v_plan.plan_preferences_sha256=p_preferences_sha256 and v_plan.target_minutes=p_target then return v_plan.id;end if;
    v_id:=v_plan.id;
    delete from public.daily_study_plan_items where plan_id=v_id and status='pending';
    update public.daily_study_plans set target_minutes=p_target,plan_preferences_sha256=p_preferences_sha256 where id=v_id;
  else
    insert into public.daily_study_plans(user_id,plan_date,curriculum_id,target_minutes,generated_by,rationale,plan_preferences_sha256)
      values(p_user_id,p_plan_date,v_curriculum,p_target,'algorithm','Konulara ve önceki çalışmalarına göre günlük öneriler.',p_preferences_sha256) returning id into v_id;
  end if;
  select coalesce(max(item_order),0),coalesce(sum(planned_minutes) filter(where status in ('active','completed')),0)
    into v_order,v_minutes from public.daily_study_plan_items where plan_id=v_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_goal:=(v_item->>'id')::uuid;v_kind:=v_item->>'kind';v_duration:=(v_item->>'minutes')::integer;
    if v_goal is null or not exists(select 1 from public.learning_objectives g join public.material_editions e on e.id=g.material_edition_id
      where g.id=v_goal and g.is_active and e.is_active and e.curriculum_id=v_curriculum)
      or v_kind is null or v_kind not in ('review','error_bank','learn','grammar_production')
      or v_duration is null or v_duration not between 1 and 720 then
      raise exception 'R19_INVALID_PLAN_ITEM' using errcode='22023';end if;
    if v_minutes+v_duration>p_target or exists(select 1 from public.daily_study_plan_items where plan_id=v_id
      and objective_id=v_goal and activity_type=v_kind) then continue;end if;
    v_order:=v_order+1;v_minutes:=v_minutes+v_duration;
    insert into public.daily_study_plan_items(plan_id,item_order,activity_type,objective_id,planned_minutes,rationale)
      values(v_id,v_order,v_kind,v_goal,v_duration,left(v_item->>'rationale',2000));
  end loop;
  return v_id;
end;
$$;
revoke all on function public.r19_save_daily_plan(uuid,date,integer,jsonb,text) from public,anon,authenticated;
grant execute on function public.r19_save_daily_plan(uuid,date,integer,jsonb,text) to service_role;
revoke all on function public.save_daily_plan(uuid,date,integer,jsonb) from public,anon,authenticated,service_role;
commit;
