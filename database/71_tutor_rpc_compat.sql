-- Forward repair: qualify PL/pgSQL output-column names and preserve historical mastery through decay.
begin;

create or replace function public.get_objective_eligibility(p_topic_code text)
returns table (
  topic_code text,
  unlock_state text,
  own_status text,
  own_mastery numeric,
  mastery_threshold numeric,
  blocker_count integer,
  weak_prerequisite_count integer,
  blockers jsonb,
  weak_prerequisites jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_target uuid;
  v_threshold numeric := 0.8000;
  v_own_status text;
  v_own_mastery numeric := 0;
  v_own_first_unlocked timestamptz;
  v_own_first_mastered timestamptz;
  v_blockers jsonb := '[]'::jsonb;
  v_weak jsonb := '[]'::jsonb;
  v_blocker_count integer := 0;
  v_weak_count integer := 0;
begin
  perform public.dm_assert_member();

  select lo.id into v_target
  from public.learning_objectives lo
  where lo.topic_code=p_topic_code and lo.is_active;

  if v_target is null then
    raise exception 'unknown or inactive topic_code: %', p_topic_code using errcode='22023';
  end if;

  select coalesce(sp.mastery_target,0.8000)
  into v_threshold
  from public.study_preferences sp
  where sp.user_id=v_user;

  v_threshold := coalesce(v_threshold,0.8000);

  select coalesce(uos.status,'locked'), coalesce(uos.mastery_score,0), uos.first_unlocked_at, uos.first_mastered_at
  into v_own_status, v_own_mastery, v_own_first_unlocked, v_own_first_mastered
  from (select 1) x
  left join public.user_objective_state uos
    on uos.user_id=v_user and uos.objective_id=v_target;

  with prereq as (
    select
      p.topic_code,
      p.title,
      coalesce(s.mastery_score,0) as mastery_score,
      s.first_mastered_at,
      s.status,
      op.weight
    from public.objective_prerequisites op
    join public.learning_objectives p on p.id=op.prerequisite_objective_id
    left join public.user_objective_state s
      on s.user_id=v_user and s.objective_id=p.id
    where op.objective_id=v_target and op.is_required
  ),
  b as (
    select * from prereq
    where v_own_first_unlocked is null
      and v_own_first_mastered is null
      and coalesce(v_own_status,'locked')<>'mastered'
      and first_mastered_at is null
      and coalesce(mastery_score,0) < v_threshold
      and coalesce(status,'locked') <> 'mastered'
  ),
  w as (
    select * from prereq
    where coalesce(mastery_score,0) < v_threshold
      and (
        v_own_first_unlocked is not null
        or v_own_first_mastered is not null
        or v_own_status='mastered'
        or first_mastered_at is not null
        or status='mastered'
      )
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object(
      'topic_code',b.topic_code,'title',b.title,'mastery',b.mastery_score,'weight',b.weight
    ) order by b.weight desc, b.topic_code) from b),'[]'::jsonb),
    coalesce((select count(*) from b),0),
    coalesce((select jsonb_agg(jsonb_build_object(
      'topic_code',w.topic_code,'title',w.title,'mastery',w.mastery_score,'weight',w.weight
    ) order by w.mastery_score asc, w.weight desc) from w),'[]'::jsonb),
    coalesce((select count(*) from w),0)
  into v_blockers,v_blocker_count,v_weak,v_weak_count;

  return query
  select
    p_topic_code,
    case
      when v_own_status='mastered' and v_own_mastery>=v_threshold then 'MASTERED'
      when v_blocker_count>0 then 'LOCKED'
      when v_weak_count>0 or (v_own_first_mastered is not null and v_own_mastery<v_threshold) then 'OPEN_WITH_REVIEW'
      else 'OPEN'
    end,
    v_own_status,
    v_own_mastery,
    v_threshold,
    v_blocker_count,
    v_weak_count,
    v_blockers,
    v_weak;
end;
$$;

revoke all on function public.get_objective_eligibility(text) from public, anon;
grant execute on function public.get_objective_eligibility(text) to authenticated, service_role;


commit;
