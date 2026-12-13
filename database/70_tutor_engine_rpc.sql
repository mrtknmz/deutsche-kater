-- Deutsch Master / App layer
-- Deterministic AI Tutor RPCs.
-- Apply AFTER the Final v5.1 database migration/security pack.
--
-- Important:
-- * The LLM MUST NOT decide unlock state.
-- * Only objective_prerequisites (HARD) can lock a topic.
-- * SEQUENCING is advisory only.
-- * REINFORCES is review exposure only.
-- * Functions use auth.uid(); callers cannot request another user's state.
-- * first_unlocked_at is durable: prerequisite decay may cause review, never re-lock an opened target.

begin;

create or replace function public.dm_assert_member()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_private_app_member() then
    raise exception 'private app membership required' using errcode='42501';
  end if;
end;
$$;

revoke all on function public.dm_assert_member() from public, anon;
grant execute on function public.dm_assert_member() to authenticated, service_role;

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

  select coalesce(uos.status,'locked'), coalesce(uos.mastery_score,0), uos.first_unlocked_at
  into v_own_status, v_own_mastery, v_own_first_unlocked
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
      and first_mastered_at is null
      and coalesce(mastery_score,0) < v_threshold
      and coalesce(status,'locked') <> 'mastered'
  ),
  w as (
    select * from prereq
    where coalesce(mastery_score,0) < v_threshold
      and (
        v_own_first_unlocked is not null
        or first_mastered_at is not null
        or status='mastered'
      )
  )
  select
    coalesce((select jsonb_agg(jsonb_build_object(
      'topic_code',topic_code,'title',title,'mastery',mastery_score,'weight',weight
    ) order by weight desc, topic_code) from b),'[]'::jsonb),
    coalesce((select count(*) from b),0),
    coalesce((select jsonb_agg(jsonb_build_object(
      'topic_code',topic_code,'title',title,'mastery',mastery_score,'weight',weight
    ) order by mastery_score asc, weight desc) from w),'[]'::jsonb),
    coalesce((select count(*) from w),0)
  into v_blockers,v_blocker_count,v_weak,v_weak_count;

  return query
  select
    p_topic_code,
    case
      when v_own_status='mastered' then 'MASTERED'
      when v_blocker_count>0 then 'LOCKED'
      when v_weak_count>0 then 'OPEN_WITH_REVIEW'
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

create or replace function public.get_unlock_blockers(p_topic_code text)
returns table (
  prerequisite_topic_code text,
  prerequisite_title text,
  mastery_score numeric,
  ever_mastered boolean,
  weight numeric
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target uuid;
  v_ever_unlocked boolean := false;
begin
  perform public.dm_assert_member();

  select lo.id, (uos.first_unlocked_at is not null or uos.status='mastered')
  into v_target, v_ever_unlocked
  from public.learning_objectives lo
  left join public.user_objective_state uos
    on uos.user_id=auth.uid() and uos.objective_id=lo.id
  where lo.topic_code=p_topic_code and lo.is_active;

  if v_target is null then
    raise exception 'unknown or inactive topic_code: %', p_topic_code using errcode='22023';
  end if;

  -- Historical unlock is durable: a target that has already opened has no true blockers.
  if coalesce(v_ever_unlocked,false) then
    return;
  end if;

  return query
  select
    p.topic_code,
    p.title,
    coalesce(s.mastery_score,0),
    (s.first_mastered_at is not null or s.status='mastered'),
    op.weight
  from public.objective_prerequisites op
  join public.learning_objectives p on p.id=op.prerequisite_objective_id
  left join public.user_objective_state s
    on s.user_id=auth.uid() and s.objective_id=p.id
  left join public.study_preferences sp
    on sp.user_id=auth.uid()
  where op.objective_id=v_target
    and op.is_required
    and s.first_mastered_at is null
    and coalesce(s.status,'locked') <> 'mastered'
    and coalesce(s.mastery_score,0) < coalesce(sp.mastery_target,0.8000)
  order by op.weight desc,p.topic_code;
end;
$$;

revoke all on function public.get_unlock_blockers(text) from public, anon;
grant execute on function public.get_unlock_blockers(text) to authenticated, service_role;

create or replace function public.get_reinforcement_targets(p_topic_code text)
returns table (
  topic_code text,
  title text,
  strength numeric,
  current_mastery numeric,
  next_review_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.dm_assert_member();
  return query
  select
    dst.topic_code,
    dst.title,
    r.strength,
    coalesce(s.mastery_score,0),
    s.next_review_at
  from public.learning_objectives src
  join public.objective_relations r on r.source_objective_id=src.id
  join public.objective_relation_types rt
    on rt.id=r.relation_type_id and rt.code='REINFORCES'
  join public.learning_objectives dst on dst.id=r.target_objective_id
  left join public.user_objective_state s
    on s.user_id=auth.uid() and s.objective_id=dst.id
  where src.topic_code=p_topic_code
  order by r.strength desc,coalesce(s.mastery_score,0) asc,dst.topic_code;
end;
$$;

revoke all on function public.get_reinforcement_targets(text) from public, anon;
grant execute on function public.get_reinforcement_targets(text) to authenticated, service_role;

create or replace function public.get_due_reviews(p_limit integer default 30)
returns table (
  topic_code text,
  title text,
  status text,
  mastery_score numeric,
  next_review_at timestamptz,
  days_overdue numeric
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.dm_assert_member();
  return query
  select
    lo.topic_code,
    lo.title,
    s.status,
    s.mastery_score,
    s.next_review_at,
    extract(epoch from (now()-s.next_review_at))/86400.0
  from public.user_objective_state s
  join public.learning_objectives lo on lo.id=s.objective_id
  where s.user_id=auth.uid()
    and s.status not in ('suspended')
    and s.next_review_at is not null
    and s.next_review_at<=now()
  order by s.next_review_at asc, s.mastery_score asc
  limit greatest(1,least(coalesce(p_limit,30),100));
end;
$$;

revoke all on function public.get_due_reviews(integer) from public, anon;
grant execute on function public.get_due_reviews(integer) to authenticated, service_role;

create or replace function public.get_recommended_next_objectives(p_limit integer default 6)
returns table (
  topic_code text,
  title text,
  phase_code text,
  module_name text,
  current_mastery numeric,
  unmet_soft_sequence integer,
  hard_prerequisite_strength numeric,
  error_pressure numeric,
  priority_rank bigint
)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.dm_assert_member();

  return query
  with target as (
    select
      lo.id,
      lo.topic_code,
      lo.title,
      p.code as phase_code,
      p.phase_order,
      m.name as module_name,
      m.module_order,
      lo.objective_order,
      coalesce(s.mastery_score,0) as mastery,
      coalesce(s.status,'locked') as own_status,
      s.first_unlocked_at
    from public.learning_objectives lo
    join public.modules m on m.id=lo.module_id
    join public.curriculum_phases p on p.id=m.phase_id
    left join public.user_objective_state s
      on s.user_id=auth.uid() and s.objective_id=lo.id
    where lo.is_active
      and coalesce(s.status,'locked') not in ('mastered','suspended')
  ),
  eligible as (
    select t.*
    from target t
    where t.first_unlocked_at is not null
       or not exists (
      select 1
      from public.objective_prerequisites op
      left join public.user_objective_state ps
        on ps.user_id=auth.uid() and ps.objective_id=op.prerequisite_objective_id
      left join public.study_preferences sp on sp.user_id=auth.uid()
      where op.objective_id=t.id
        and op.is_required
        and ps.first_mastered_at is null
        and coalesce(ps.status,'locked')<>'mastered'
        and coalesce(ps.mastery_score,0)<coalesce(sp.mastery_target,0.8000)
    )
  ),
  scored as (
    select
      e.*,
      (
        select count(*)::integer
        from public.objective_relations r
        join public.objective_relation_types rt
          on rt.id=r.relation_type_id and rt.code='SEQUENCING'
        left join public.user_objective_state ss
          on ss.user_id=auth.uid() and ss.objective_id=r.source_objective_id
        where r.target_objective_id=e.id
          and coalesce(ss.status,'locked')<>'mastered'
          and ss.first_mastered_at is null
          and coalesce(ss.mastery_score,0)<0.8000
      ) as unmet_soft,
      coalesce((
        select avg(coalesce(ps.mastery_score,0) * op.weight)
        from public.objective_prerequisites op
        left join public.user_objective_state ps
          on ps.user_id=auth.uid() and ps.objective_id=op.prerequisite_objective_id
        where op.objective_id=e.id and op.is_required
      ),1.0)::numeric as prereq_strength,
      coalesce((
        select sum(ues.occurrence_count * (1.0-ues.mastery_score))
        from public.user_error_state ues
        where ues.user_id=auth.uid()
          and ues.objective_id=e.id
          and ues.resolved_at is null
      ),0)::numeric as error_pressure
    from eligible e
  )
  select
    s.topic_code,
    s.title,
    s.phase_code,
    s.module_name,
    s.mastery,
    s.unmet_soft,
    s.prereq_strength,
    s.error_pressure,
    row_number() over (
      order by
        s.unmet_soft asc,
        case when s.error_pressure>0 then 0 else 1 end asc,
        s.error_pressure desc,
        s.phase_order asc,
        s.module_order asc,
        s.objective_order asc,
        s.mastery asc
    )
  from scored s
  order by priority_rank
  limit greatest(1,least(coalesce(p_limit,6),30));
end;
$$;

revoke all on function public.get_recommended_next_objectives(integer) from public, anon;
grant execute on function public.get_recommended_next_objectives(integer) to authenticated, service_role;

create or replace function public.mark_objective_opened(p_topic_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_state text;
begin
  perform public.dm_assert_member();

  select lo.id into v_id from public.learning_objectives lo
  where lo.topic_code=p_topic_code and lo.is_active;

  if v_id is null then
    raise exception 'unknown topic_code: %',p_topic_code using errcode='22023';
  end if;

  select unlock_state into v_state
  from public.get_objective_eligibility(p_topic_code);

  if v_state='LOCKED' then
    raise exception 'objective is locked: %',p_topic_code using errcode='42501';
  end if;

  insert into public.user_objective_state(
    user_id,objective_id,status,first_seen_at,first_unlocked_at
  )
  values(
    auth.uid(),v_id,'learning',now(),now()
  )
  on conflict(user_id,objective_id) do update
  set first_seen_at=coalesce(public.user_objective_state.first_seen_at,now()),
      first_unlocked_at=coalesce(public.user_objective_state.first_unlocked_at,now()),
      status=case
        when public.user_objective_state.status='mastered' then 'mastered'
        else 'learning'
      end,
      updated_at=now();
end;
$$;

revoke all on function public.mark_objective_opened(text) from public, anon;
grant execute on function public.mark_objective_opened(text) to authenticated, service_role;

commit;
