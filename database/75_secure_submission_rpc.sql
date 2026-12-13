-- Deutsch Master v5.2 secure submission RPCs.
-- Normal app runtime does NOT need the service-role key to reveal answer keys.
begin;

create or replace function public.submit_mcq_answer(
  p_exercise_code text,
  p_selected_option_order smallint,
  p_confidence smallint default null,
  p_response_ms integer default null
)
returns table(
  attempt_id bigint,
  is_correct boolean,
  correct_option_order smallint,
  explanation_tr text
)
language plpgsql
security definer
set search_path=public
as $$
declare
  v_user uuid:=auth.uid();
  v_exercise uuid;
  v_selected uuid;
  v_correct_order smallint;
  v_correct boolean;
  v_explanation text;
  v_attempt_no integer;
  v_attempt_id bigint;
begin
  perform public.dm_assert_member();

  if p_confidence is not null and (p_confidence<1 or p_confidence>4) then
    raise exception 'confidence must be 1..4' using errcode='22023';
  end if;

  select e.id into v_exercise
  from public.exercises e
  where e.code=p_exercise_code and e.is_published;

  if v_exercise is null then
    raise exception 'unknown/unpublished exercise: %',p_exercise_code using errcode='22023';
  end if;

  -- Closed practice cannot be used to bypass a HARD lesson lock.
  if exists (
    select 1
    from public.exercise_objectives eo
    join public.learning_objectives lo on lo.id=eo.objective_id
    cross join lateral public.get_objective_eligibility(lo.topic_code) ge
    where eo.exercise_id=v_exercise
      and ge.unlock_state='LOCKED'
  ) then
    raise exception 'exercise belongs to a locked objective' using errcode='42501';
  end if;

  select eo.id into v_selected
  from public.exercise_options eo
  where eo.exercise_id=v_exercise and eo.option_order=p_selected_option_order;

  if v_selected is null then
    raise exception 'invalid option' using errcode='22023';
  end if;

  select k.is_correct into v_correct
  from public.exercise_option_keys k where k.option_id=v_selected;

  select eo.option_order into v_correct_order
  from public.exercise_options eo
  join public.exercise_option_keys k on k.option_id=eo.id and k.is_correct
  where eo.exercise_id=v_exercise;

  select es.explanation_tr into v_explanation
  from public.exercise_solutions es where es.exercise_id=v_exercise;

  perform pg_advisory_xact_lock(hashtextextended(v_user::text||v_exercise::text,0));
  select coalesce(max(ea.attempt_no),0)+1 into v_attempt_no
  from public.exercise_attempts ea
  where ea.user_id=v_user and ea.exercise_id=v_exercise;

  insert into public.exercise_attempts(
    user_id,exercise_id,attempt_no,submitted_at,response_json,is_correct,confidence,response_ms
  )
  values(
    v_user,v_exercise,v_attempt_no,now(),
    jsonb_build_object('selected_option_order',p_selected_option_order),
    v_correct,p_confidence,p_response_ms
  )
  returning id into v_attempt_id;

  return query select v_attempt_id,v_correct,v_correct_order,v_explanation;
end;
$$;

revoke all on function public.submit_mcq_answer(text,smallint,smallint,integer) from public,anon;
grant execute on function public.submit_mcq_answer(text,smallint,smallint,integer) to authenticated,service_role;

create or replace function public.submit_simulation_choice(
  p_task_code text,
  p_selected_answer text
)
returns table(
  attempt_id uuid,
  accepted boolean
)
language plpgsql
security definer
set search_path=public
as $$
declare
  v_task uuid;
  v_secret jsonb;
  v_answer text;
  v_ok boolean;
  v_attempt_no integer;
  v_attempt_id uuid;
begin
  perform public.dm_assert_member();

  select st.id,sec.secret_payload into v_task,v_secret
  from public.simulation_tasks st
  join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
  join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
  where st.task_code=p_task_code;

  if v_task is null then
    raise exception 'unknown simulation task: %',p_task_code using errcode='22023';
  end if;

  v_answer:=v_secret->>'answer';
  if v_answer is null then
    raise exception 'task is not closed-choice' using errcode='22023';
  end if;
  v_ok:=upper(trim(p_selected_answer))=upper(trim(v_answer));

  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_task::text,0));
  select coalesce(max(sa.attempt_no),0)+1 into v_attempt_no
  from public.simulation_attempts sa
  where sa.user_id=auth.uid() and sa.simulation_task_id=v_task;

  insert into public.simulation_attempts(
    user_id,simulation_task_id,attempt_no,response_json,is_correct,submitted_at
  )
  values(
    auth.uid(),v_task,v_attempt_no,jsonb_build_object('selected_answer',p_selected_answer),v_ok,now()
  )
  returning id into v_attempt_id;

  -- Full simulation choices are intentionally blind at item submission time.
  -- Correctness/answer/rationale are available only through gated review after the section is complete.
  return query select v_attempt_id,true;
end;
$$;

revoke all on function public.submit_simulation_choice(text,text) from public,anon;
grant execute on function public.submit_simulation_choice(text,text) to authenticated,service_role;


create or replace function public.submit_simulation_open_response(
  p_task_code text,
  p_response_text text default null,
  p_response_json jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
  v_task uuid;
  v_secret jsonb;
  v_attempt_no integer;
  v_attempt_id uuid;
begin
  perform public.dm_assert_member();

  if coalesce(length(trim(p_response_text)),0)=0
     and (p_response_json is null or p_response_json='{}'::jsonb) then
    raise exception 'response is empty' using errcode='22023';
  end if;

  select st.id,sec.secret_payload into v_task,v_secret
  from public.simulation_tasks st
  join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
  join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
  where st.task_code=p_task_code;

  if v_task is null then
    raise exception 'unknown simulation task: %',p_task_code using errcode='22023';
  end if;

  if v_secret ? 'answer' then
    raise exception 'closed-choice task must use submit_simulation_choice' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_task::text,0));
  select coalesce(max(sa.attempt_no),0)+1 into v_attempt_no
  from public.simulation_attempts sa
  where sa.user_id=auth.uid() and sa.simulation_task_id=v_task;

  insert into public.simulation_attempts(
    user_id,simulation_task_id,attempt_no,response_text,response_json,submitted_at
  )
  values(
    auth.uid(),v_task,v_attempt_no,nullif(trim(p_response_text),''),
    coalesce(p_response_json,'{}'::jsonb),now()
  )
  returning id into v_attempt_id;

  return v_attempt_id;
end;
$$;

revoke all on function public.submit_simulation_open_response(text,text,jsonb) from public,anon;
grant execute on function public.submit_simulation_open_response(text,text,jsonb) to authenticated,service_role;

create or replace function public.get_simulation_review(p_task_code text)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  v_task uuid;
  v_set uuid;
  v_section uuid;
  v_kind text;
  v_secret jsonb;
  v_ready boolean := false;
begin
  perform public.dm_assert_member();

  select
    st.id,st.simulation_set_id,st.assessment_section_id,ss.kind,sec.secret_payload
  into v_task,v_set,v_section,v_kind,v_secret
  from public.simulation_tasks st
  join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
  join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
  where st.task_code=p_task_code;

  if v_task is null then
    raise exception 'unknown simulation task: %',p_task_code using errcode='22023';
  end if;

  if v_kind='GOETHE_FULL' and (v_secret ? 'answer') then
    -- Full Goethe simulations are section-level Exam Mode. Do not reveal item answers
    -- or Hören transcripts until every closed item in that module section is submitted.
    select not exists (
      select 1
      from public.simulation_tasks peer
      join public.simulation_task_secrets psec on psec.simulation_task_id=peer.id
      where peer.simulation_set_id=v_set
        and peer.assessment_section_id=v_section
        and psec.secret_payload ? 'answer'
        and not exists (
          select 1 from public.simulation_attempts a
          where a.user_id=auth.uid()
            and a.simulation_task_id=peer.id
            and a.submitted_at is not null
        )
    ) into v_ready;
  else
    select exists (
      select 1 from public.simulation_attempts a
      where a.user_id=auth.uid()
        and a.simulation_task_id=v_task
        and a.submitted_at is not null
    ) into v_ready;
  end if;

  if not coalesce(v_ready,false) then
    raise exception 'review material is not available before the required task/section submission gate' using errcode='42501';
  end if;

  return v_secret;
end;
$$;

revoke all on function public.get_simulation_review(text) from public,anon;
grant execute on function public.get_simulation_review(text) to authenticated,service_role;

create or replace function public.get_simulation_section_result(
  p_set_code text,
  p_section_code text
)
returns table(
  total_closed integer,
  submitted_closed integer,
  correct_count integer,
  complete boolean,
  percent numeric
)
language plpgsql
security definer
set search_path=public
as $$
begin
  perform public.dm_assert_member();

  return query
  with closed as (
    select st.id
    from public.simulation_sets ss
    join public.assessment_systems sys on sys.id=ss.assessment_system_id
    join public.simulation_tasks st on st.simulation_set_id=ss.id
    join public.assessment_sections asec on asec.id=st.assessment_section_id
    join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
    where ss.code=p_set_code
      and ss.is_published
      and asec.code=p_section_code
      and sec.secret_payload ? 'answer'
  ), latest as (
    select distinct on (a.simulation_task_id)
      a.simulation_task_id,a.is_correct
    from public.simulation_attempts a
    join closed c on c.id=a.simulation_task_id
    where a.user_id=auth.uid() and a.submitted_at is not null
    order by a.simulation_task_id,a.attempt_no desc
  ), agg as (
    select
      (select count(*) from closed)::integer as total,
      (select count(*) from latest)::integer as submitted,
      (select count(*) from latest where is_correct)::integer as correct
  )
  select
    a.total,
    a.submitted,
    a.correct,
    (a.total>0 and a.submitted=a.total),
    case when a.total>0 and a.submitted=a.total
      then round((a.correct::numeric/a.total::numeric)*100.0,2)
      else null
    end
  from agg a;
end;
$$;

revoke all on function public.get_simulation_section_result(text,text) from public,anon;
grant execute on function public.get_simulation_section_result(text,text) to authenticated,service_role;

commit;
