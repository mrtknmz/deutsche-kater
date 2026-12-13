-- Typed application data boundaries and transactional trusted state writes.
-- All learner-state mutations below require service_role unless explicitly granted.
begin;

alter table public.exercise_attempts add column if not exists request_id uuid;
alter table public.exercise_attempts add column if not exists state_applied_at timestamptz;
alter table public.exercise_attempts add column if not exists grading_status text not null default 'pending'
  check(grading_status in ('pending','grading','graded','failed'));
alter table public.exercise_attempts add column if not exists grading_feedback jsonb;
alter table public.exercise_attempts add column if not exists retry_of bigint references public.exercise_attempts(id);
create unique index if not exists dm_exercise_request_id on public.exercise_attempts(user_id,request_id) where request_id is not null;
alter table public.tutor_threads add column if not exists summary text;
alter table public.tutor_messages add column if not exists request_id uuid;
create unique index if not exists dm_tutor_request_role on public.tutor_messages(user_id,request_id,role) where request_id is not null;
-- Browser-authored assistant/system history must never become trusted tutor context.
revoke insert,update,delete on public.tutor_threads,public.tutor_messages from authenticated;
grant select,insert,update,delete on public.tutor_threads,public.tutor_messages to service_role;
grant usage,select on sequence public.tutor_messages_id_seq to service_role;

create table if not exists public.app_rate_windows(
  user_id uuid not null references public.profiles(user_id), bucket text not null,
  window_start timestamptz not null, request_count integer not null default 1,
  primary key(user_id,bucket,window_start)
);
alter table public.app_rate_windows enable row level security;
revoke all on public.app_rate_windows from anon,authenticated;
grant all on public.app_rate_windows to service_role;

create or replace function public.consume_app_rate_limit(p_bucket text,p_limit integer,p_window_seconds integer)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_start timestamptz; v_count integer;
begin
  perform public.dm_assert_member();
  -- Limits are server policy; ordinary callers cannot choose a larger quota.
  if p_bucket not in ('tutor','grade','submit') then raise exception 'invalid rate bucket' using errcode='22023'; end if;
  p_limit:=least(greatest(p_limit,1),case when p_bucket='submit' then 100 else 20 end);
  p_window_seconds:=greatest(p_window_seconds,60);
  v_start:=to_timestamp(floor(extract(epoch from now())/p_window_seconds)*p_window_seconds);
  insert into public.app_rate_windows(user_id,bucket,window_start) values(auth.uid(),p_bucket,v_start)
    on conflict(user_id,bucket,window_start) do update set request_count=app_rate_windows.request_count+1 returning request_count into v_count;
  delete from public.app_rate_windows where user_id=auth.uid() and window_start<now()-interval '2 days';
  return v_count<=p_limit;
end $$;
revoke all on function public.consume_app_rate_limit(text,integer,integer) from public,anon;
grant execute on function public.consume_app_rate_limit(text,integer,integer) to authenticated,service_role;

create or replace function public.get_curriculum_overview()
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  perform public.dm_assert_member();
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',c.id,'topic_code',c.topic_code,'title',c.title,'phase_code',c.phase_code,'phase_name',c.phase_name,
    'phase_order',c.phase_order,'module_code',c.module_code,'module_name',c.module_name,'module_order',c.module_order,
    'objective_order',c.objective_order,'cefr_target',c.cefr_target,'skills',c.skills,
    'unlock_state',ge.unlock_state,'mastery_score',coalesce(s.mastery_score,0),'first_seen_at',s.first_seen_at,'next_review_at',s.next_review_at
  ) order by c.phase_order,c.module_order,c.objective_order)
  from public.objective_catalog c
  join public.learning_objectives lo on lo.id=c.id and lo.is_active
  cross join lateral public.get_objective_eligibility(c.topic_code) ge
  left join public.user_objective_state s on s.objective_id=c.id and s.user_id=auth.uid()),'[]');
end $$;
revoke all on function public.get_curriculum_overview() from public,anon;
grant execute on function public.get_curriculum_overview() to authenticated,service_role;

create or replace function public.get_objective_bundle(p_topic_code text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_eligibility record; v_objective jsonb; v_content jsonb:='[]'; v_exercises jsonb:='[]'; v_state jsonb; v_profile jsonb;
begin
  perform public.dm_assert_member();
  select * into v_eligibility from public.get_objective_eligibility(p_topic_code);
  select c.id,jsonb_build_object(
    'id',c.id,'topic_code',c.topic_code,'title',c.title,'phase_code',c.phase_code,'phase_name',c.phase_name,
    'phase_order',c.phase_order,'module_code',c.module_code,'module_name',c.module_name,'module_order',c.module_order,
    'objective_order',c.objective_order,'cefr_target',c.cefr_target,'skills',c.skills,
    'unlock_state',v_eligibility.unlock_state,'mastery_score',coalesce(s.mastery_score,0),'first_seen_at',s.first_seen_at,'next_review_at',s.next_review_at
  ) into v_id,v_objective from public.objective_catalog c
    left join public.user_objective_state s on s.objective_id=c.id and s.user_id=auth.uid() where c.topic_code=p_topic_code;
  if v_id is null then raise exception 'unknown objective' using errcode='22023'; end if;
  select to_jsonb(s) into v_state from public.user_objective_state s where s.objective_id=v_id and s.user_id=auth.uid();
  if v_eligibility.unlock_state<>'LOCKED' then
    select coalesce(jsonb_agg(jsonb_build_object('code',ci.code,'structured_body',ci.structured_body) order by link.display_order),'[]') into v_content
      from public.objective_content_items link join public.content_items ci on ci.id=link.content_item_id and ci.status='published'
      where link.objective_id=v_id;
    select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'code',e.code,'prompt_markdown',e.prompt_markdown,'instructions_tr',e.instructions_tr,
      'options',coalesce((select jsonb_agg(jsonb_build_object('option_order',o.option_order,'option_text',o.option_text) order by o.option_order)
        from public.exercise_options o where o.exercise_id=e.id),'[]')) order by e.code),'[]') into v_exercises
      from public.exercise_objectives eo join public.exercises e on e.id=eo.exercise_id and e.is_published where eo.objective_id=v_id;
    select jsonb_build_object('code',rp.code,'offsets',jsonb_agg(step.day_offset order by step.step_no)) into v_profile
      from public.objective_review_profiles link join public.review_profiles rp on rp.id=link.review_profile_id
      join public.review_profile_steps step on step.review_profile_id=rp.id where link.objective_id=v_id and link.is_primary group by rp.code;
  end if;
  return jsonb_build_object('objective',v_objective,'eligibility',to_jsonb(v_eligibility),'content',v_content,'exercises',v_exercises,'state',v_state,'profile',v_profile);
end $$;
revoke all on function public.get_objective_bundle(text) from public,anon;
grant execute on function public.get_objective_bundle(text) to authenticated,service_role;

create or replace function public.dm_assert_trusted_member(p_user_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.private_app_members where user_id=p_user_id and is_active and handle in ('mert','kardelen','preview')) then
    raise exception 'active member required' using errcode='42501';
  end if;
end $$;
revoke all on function public.dm_assert_trusted_member(uuid) from public,anon,authenticated;
grant execute on function public.dm_assert_trusted_member(uuid) to service_role;

create or replace function public.save_daily_plan(p_user_id uuid,p_plan_date date,p_target integer,p_items jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_curriculum uuid; v_item jsonb; v_order integer:=0; v_minutes integer:=0;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select curriculum_id into v_curriculum from public.study_preferences where user_id=p_user_id;
  if p_target<10 or p_target>720 or jsonb_typeof(p_items)<>'array' then raise exception 'invalid plan' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_plan_date::text,0));
  select id into v_id from public.daily_study_plans where user_id=p_user_id and plan_date=p_plan_date;
  if v_id is not null then return v_id; end if;
  insert into public.daily_study_plans(user_id,plan_date,curriculum_id,target_minutes,generated_by,rationale)
  values(p_user_id,p_plan_date,v_curriculum,p_target,'algorithm','Önce zamanı gelen tekrarlar, hata onarımı, Core Review ve üretim. Gereksiz dolgu yok.') returning id into v_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_order:=v_order+1; v_minutes:=v_minutes+(v_item->>'minutes')::integer;
    if v_minutes>p_target then raise exception 'plan exceeds target' using errcode='22023'; end if;
    insert into public.daily_study_plan_items(plan_id,item_order,activity_type,objective_id,planned_minutes,rationale)
    values(v_id,v_order,v_item->>'kind',nullif(v_item->>'id','')::uuid,(v_item->>'minutes')::integer,v_item->>'rationale');
  end loop;
  return v_id;
end $$;
revoke all on function public.save_daily_plan(uuid,date,integer,jsonb) from public,anon,authenticated;
grant execute on function public.save_daily_plan(uuid,date,integer,jsonb) to service_role;

create or replace function public.record_production_submission(p_user_id uuid,p_topic_code text,p_response text,p_confidence smallint,p_request_id uuid,p_retry_of bigint default null)
returns bigint language plpgsql security definer set search_path=public as $$
declare v_exercise uuid; v_order integer; v_attempt bigint; v_objective uuid; v_old_claim text; v_state text;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  if length(trim(p_response))<3 or length(p_response)>12000 or p_confidence not between 1 and 4 then raise exception 'invalid response' using errcode='22023'; end if;
  v_old_claim:=current_setting('request.jwt.claim.sub',true);
  perform set_config('request.jwt.claim.sub',p_user_id::text,true);
  select unlock_state into v_state from public.get_objective_eligibility(p_topic_code);
  perform set_config('request.jwt.claim.sub',coalesce(v_old_claim,''),true);
  if v_state='LOCKED' then raise exception 'objective locked' using errcode='42501'; end if;
  select e.id,lo.id into v_exercise,v_objective from public.exercises e join public.exercise_objectives eo on eo.exercise_id=e.id
    join public.learning_objectives lo on lo.id=eo.objective_id where lo.topic_code=p_topic_code and e.code=p_topic_code||'__MASTERY' and e.is_published;
  if v_exercise is null then raise exception 'mastery exercise missing' using errcode='22023'; end if;
  if p_retry_of is not null and not exists(select 1 from public.exercise_attempts where id=p_retry_of and user_id=p_user_id and exercise_id=v_exercise and grading_feedback->>'retryRequired'='true') then
    raise exception 'invalid retry source' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||v_exercise::text,0));
  select id into v_attempt from public.exercise_attempts where user_id=p_user_id and request_id=p_request_id;
  if v_attempt is not null then return v_attempt; end if;
  select coalesce(max(attempt_no),0)+1 into v_order from public.exercise_attempts where user_id=p_user_id and exercise_id=v_exercise;
  insert into public.exercise_attempts(user_id,exercise_id,attempt_no,response_text,confidence,submitted_at,request_id,retry_of)
  values(p_user_id,v_exercise,v_order,p_response,p_confidence,now(),p_request_id,p_retry_of) returning id into v_attempt;
  return v_attempt;
end $$;
revoke all on function public.record_production_submission(uuid,text,text,smallint,uuid,bigint) from public,anon,authenticated;
grant execute on function public.record_production_submission(uuid,text,text,smallint,uuid,bigint) to service_role;

create or replace function public.apply_learning_result(p_user_id uuid,p_attempt_id bigint,p_expected_updated_at timestamptz,p_state jsonb,p_is_review boolean,p_errors jsonb,p_feedback jsonb,p_provider text,p_model text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_attempt public.exercise_attempts; v_old public.user_objective_state; v_objective uuid; v_error jsonb; v_type uuid; v_now timestamptz:=now();
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select * into v_attempt from public.exercise_attempts where id=p_attempt_id and user_id=p_user_id for update;
  if v_attempt.id is null then raise exception 'attempt unavailable' using errcode='42501'; end if;
  if v_attempt.state_applied_at is not null then return jsonb_build_object('applied',false,'duplicate',true); end if;
  select objective_id into v_objective from public.exercise_objectives where exercise_id=v_attempt.exercise_id order by weight desc limit 1;
  if v_objective is distinct from (p_state->>'objective_id')::uuid then raise exception 'attempt/objective mismatch' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||v_objective::text,0));
  select * into v_old from public.user_objective_state where user_id=p_user_id and objective_id=v_objective for update;
  if v_old.updated_at is distinct from p_expected_updated_at then raise exception 'concurrent learner update' using errcode='40001'; end if;
  if (p_state->>'attempts_count')::integer<>coalesce(v_old.attempts_count,0)+1
    or (p_state->>'mastery_score')::numeric not between 0 and 1 then raise exception 'invalid state transition' using errcode='22023'; end if;
  insert into public.user_objective_state(user_id,objective_id,status,mastery_score,confidence_score,attempts_count,correct_count,streak_correct,
    first_seen_at,first_unlocked_at,first_mastered_at,last_attempt_at,last_review_at,next_review_at,current_review_step,interval_days)
  values(p_user_id,v_objective,p_state->>'status',(p_state->>'mastery_score')::numeric,(p_state->>'confidence_score')::numeric,
    (p_state->>'attempts_count')::integer,(p_state->>'correct_count')::integer,(p_state->>'streak_correct')::integer,
    coalesce(v_old.first_seen_at,v_now),coalesce(v_old.first_unlocked_at,v_now),coalesce(v_old.first_mastered_at,(p_state->>'first_mastered_at')::timestamptz),
    v_now,case when p_is_review then v_now else v_old.last_review_at end,(p_state->>'next_review_at')::timestamptz,(p_state->>'current_review_step')::smallint,(p_state->>'interval_days')::integer)
  on conflict(user_id,objective_id) do update set status=excluded.status,mastery_score=excluded.mastery_score,confidence_score=excluded.confidence_score,
    attempts_count=excluded.attempts_count,correct_count=excluded.correct_count,streak_correct=excluded.streak_correct,
    first_seen_at=excluded.first_seen_at,first_unlocked_at=excluded.first_unlocked_at,first_mastered_at=excluded.first_mastered_at,
    last_attempt_at=excluded.last_attempt_at,last_review_at=excluded.last_review_at,next_review_at=excluded.next_review_at,
    current_review_step=excluded.current_review_step,interval_days=excluded.interval_days;
  if p_is_review then
    insert into public.review_events(user_id,objective_id,scheduled_for,outcome,mastery_before,mastery_after,notes)
    values(p_user_id,v_objective,v_old.next_review_at,case when (p_state->>'mastery_score')::numeric>=0.8 then 4 else 1 end,coalesce(v_old.mastery_score,0),(p_state->>'mastery_score')::numeric,'Deterministic engine v5.2');
  end if;
  for v_error in select value from jsonb_array_elements(coalesce(p_errors,'[]')) loop
    select id into v_type from public.error_types where code=v_error->>'typeCode';
    if v_type is null then raise exception 'unknown taxonomy code' using errcode='22023'; end if;
    insert into public.attempt_errors(attempt_id,error_type_id,objective_id,excerpt,correction,explanation_tr,severity)
    values(v_attempt.id,v_type,v_objective,v_error->>'excerpt',v_error->>'correctedForm',v_error->>'explanationTr',(v_error->>'severity')::smallint);
    insert into public.user_error_state(user_id,error_type_id,objective_id,occurrence_count,last_seen_at,mastery_score)
    values(p_user_id,v_type,v_objective,1,v_now,0)
    on conflict(user_id,error_type_id,objective_id) do update set occurrence_count=user_error_state.occurrence_count+1,last_seen_at=v_now,resolved_at=null,
      mastery_score=greatest(0,user_error_state.mastery_score-0.2);
  end loop;
  -- Only an assessed rewrite can resolve errors, never a browser "resolved" flag.
  if v_attempt.retry_of is not null and coalesce(jsonb_array_length(p_errors),0)=0 and coalesce((p_feedback->>'retryRequired')::boolean,true)=false then
    update public.user_error_state s set mastery_score=1,resolved_at=v_now
    where s.user_id=p_user_id and s.objective_id=v_objective
      and s.error_type_id in(select error_type_id from public.attempt_errors where attempt_id=v_attempt.retry_of);
  end if;
  update public.exercise_attempts set state_applied_at=v_now,grading_status='graded',grading_feedback=p_feedback,
    feedback_markdown=p_feedback->>'explanationTr',model_provider=p_provider,model_name=p_model,
    score=coalesce((p_feedback->>'deterministicPerformance')::numeric,case when is_correct then 1 else 0 end)
    where id=v_attempt.id;
  update public.daily_study_plan_items item set status='completed',completed_at=v_now
    from public.daily_study_plans plan where item.plan_id=plan.id and plan.user_id=p_user_id and plan.plan_date=(v_now at time zone 'Europe/Istanbul')::date
      and item.objective_id=v_objective and item.status<>'completed'
      and (item.activity_type in ('review','error_bank') or (v_attempt.response_text is not null));
  return jsonb_build_object('applied',true,'duplicate',false);
end $$;
revoke all on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text) to service_role;

commit;
