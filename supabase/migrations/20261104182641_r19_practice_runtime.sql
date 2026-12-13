-- Edition-bound capture and feedback reuse the existing deterministic engine and attempt ledger.
begin;

alter policy dm_member_read_curricula on public.curricula using (
  (select public.is_private_app_member()) and is_active and (
    not exists(select 1 from public.material_editions where is_active)
    or exists(select 1 from public.material_editions e where e.curriculum_id=curricula.id and e.is_active)
  )
);

alter table public.exercises
  add column material_activity_kind text check (material_activity_kind in ('closed','open_feedback')),
  add constraint r19_exercise_metadata check (material_edition_id is null or (
    material_activity_kind is not null and material_content_sha256 is not null
    and material_source_refs is not null and jsonb_typeof(material_source_refs)='array' and jsonb_array_length(material_source_refs)>0
  ));
alter table public.exercise_attempts
  add column material_edition_id uuid references public.material_editions(id) on delete cascade,
  add column material_content_sha256 text check (material_content_sha256 ~ '^[a-f0-9]{64}$');
create index r19_attempts_edition on public.exercise_attempts(material_edition_id);

create function r19_private.check_exercise_source()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_ref jsonb;
begin
  if new.material_edition_id is null then return new; end if;
  for v_ref in select value from jsonb_array_elements(new.material_source_refs) loop
    if not exists(select 1 from public.material_nodes n where n.id=(v_ref->>'node_id')::uuid
      and n.edition_id=new.material_edition_id and n.source_sha256=v_ref->>'source_sha256'
      and length(coalesce(v_ref->>'quote',''))>0 and position(v_ref->>'quote' in n.markdown)>0) then
      raise exception 'R19_ITEM_SOURCE_MISMATCH' using errcode='22023';
    end if;
  end loop;
  if tg_op='UPDATE' and old.material_edition_id is not null and old.is_published
    and new.material_content_sha256 is distinct from old.material_content_sha256
    and exists(select 1 from public.exercise_attempts where exercise_id=old.id) then
    raise exception 'R19_ITEM_VERSION_IN_USE' using errcode='55000';
  end if;
  return new;
end;
$$;
revoke all on function r19_private.check_exercise_source() from public,anon,authenticated;
grant execute on function r19_private.check_exercise_source() to service_role;
create trigger r19_exercise_source before insert or update on public.exercises
  for each row execute function r19_private.check_exercise_source();

create function r19_private.check_exercise_goal()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_edition uuid;
begin
  select material_edition_id into v_edition from public.exercises where id=new.exercise_id;
  if v_edition is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.exercise_id::text,0));
  if not exists(select 1 from public.learning_objectives where id=new.objective_id and material_edition_id=v_edition)
    or exists(select 1 from public.exercise_objectives where exercise_id=new.exercise_id and objective_id<>new.objective_id) then
    raise exception 'R19_ITEM_OBJECTIVE_MISMATCH' using errcode='22023';
  end if;
  return new;
end;
$$;
revoke all on function r19_private.check_exercise_goal() from public,anon,authenticated;
grant execute on function r19_private.check_exercise_goal() to service_role;
create trigger r19_exercise_goal before insert or update on public.exercise_objectives
  for each row execute function r19_private.check_exercise_goal();

create function r19_private.checked_item(p_edition uuid,p_code text,p_hash text)
returns public.exercises language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(p_edition); v_item public.exercises; v_goal uuid;
begin
  if p_edition is null or p_hash is null then raise exception 'R19_ITEM_IDENTITY_REQUIRED' using errcode='22023'; end if;
  select * into v_item from public.exercises where code=p_code and material_edition_id=v_edition and is_published;
  if v_item.id is null or v_item.material_content_sha256 is distinct from p_hash then
    raise exception 'R19_STALE_ITEM' using errcode='55000';
  end if;
  if (select count(*) from public.exercise_objectives where exercise_id=v_item.id)<>1 then
    raise exception 'R19_ITEM_OBJECTIVE_MISMATCH' using errcode='22023';
  end if;
  select g.id into v_goal from public.exercise_objectives l join public.learning_objectives g on g.id=l.objective_id
    where l.exercise_id=v_item.id and g.material_edition_id=v_edition and g.is_active;
  if v_goal is null or exists(select 1 from jsonb_array_elements(v_item.material_source_refs) ref where not exists (
    select 1 from public.material_node_objectives l where l.objective_id=v_goal and l.node_id=(ref->>'node_id')::uuid
      and l.edition_id=v_edition)) then
    raise exception 'R19_ITEM_OBJECTIVE_MISMATCH' using errcode='22023';
  end if;
  return v_item;
end;
$$;
revoke all on function r19_private.checked_item(uuid,text,text) from public,anon,authenticated;
grant execute on function r19_private.checked_item(uuid,text,text) to service_role;

create function r19_private.guard_attempt()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_item public.exercises;
begin
  select * into v_item from public.exercises where id=new.exercise_id;
  if v_item.material_edition_id is null and not exists(select 1 from public.material_editions where is_active) then return new; end if;
  if not exists(select 1 from public.material_editions where id=v_item.material_edition_id and is_active)
    or not v_item.is_published then raise exception 'R19_STALE_ITEM' using errcode='55000'; end if;
  if tg_op='UPDATE' and (old.material_edition_id is distinct from v_item.material_edition_id
    or old.material_content_sha256 is distinct from v_item.material_content_sha256) then
    raise exception 'R19_STALE_ITEM' using errcode='55000';
  end if;
  if (new.material_edition_id is not null and new.material_edition_id<>v_item.material_edition_id)
    or (new.material_content_sha256 is not null and new.material_content_sha256<>v_item.material_content_sha256) then
    raise exception 'R19_ATTEMPT_SOURCE_MISMATCH' using errcode='22023';
  end if;
  if v_item.material_activity_kind='open_feedback' and (new.is_correct is not null or new.score is not null) then
    raise exception 'R19_OPEN_RESPONSE_IS_FEEDBACK_ONLY' using errcode='42501';
  end if;
  new.material_edition_id:=v_item.material_edition_id;
  new.material_content_sha256:=v_item.material_content_sha256;
  return new;
end;
$$;
revoke all on function r19_private.guard_attempt() from public,anon,authenticated;
grant execute on function r19_private.guard_attempt() to service_role;
create trigger r19_attempt_source before insert or update on public.exercise_attempts
  for each row execute function r19_private.guard_attempt();

create function r19_private.guard_practice_state()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_goal public.learning_objectives;
begin
  select * into v_goal from public.learning_objectives where id=new.objective_id;
  if v_goal.material_edition_id is null and not exists(select 1 from public.material_editions where is_active) then return new; end if;
  if not v_goal.is_active or not exists(select 1 from public.material_editions where id=v_goal.material_edition_id and is_active) then
    raise exception 'R19_STALE_OBJECTIVE' using errcode='55000';
  end if;
  if v_goal.activity_eligibility->>'closed_counts_toward_practice_state' is distinct from 'true' then
    raise exception 'R19_SUPPORT_IS_NOT_WHOLE_GOAL_MASTERY' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function r19_private.guard_practice_state() from public,anon,authenticated;
grant execute on function r19_private.guard_practice_state() to service_role;
create trigger r19_practice_state_source before insert or update on public.user_objective_state
  for each row execute function r19_private.guard_practice_state();

create function r19_private.submit_closed(p_edition uuid,p_code text,p_hash text,p_option smallint,
  p_confidence smallint,p_response_ms integer,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_item public.exercises:=r19_private.checked_item(p_edition,p_code,p_hash); v_old public.exercise_attempts;
begin
  if v_item.material_activity_kind<>'closed' or p_request_id is null or p_option is null
    or p_confidence is null or p_confidence not between 1 and 4 or p_response_ms<0 then
    raise exception 'R19_INVALID_CLOSED_RESPONSE' using errcode='22023';
  end if;
  if (select count(*) from public.exercise_options o join public.exercise_option_keys k on k.option_id=o.id
    where o.exercise_id=v_item.id and k.is_correct)<>1
    or exists(select 1 from public.exercise_options o left join public.exercise_option_keys k on k.option_id=o.id
      where o.exercise_id=v_item.id and k.option_id is null)
    or (select count(*) from public.exercise_options where exercise_id=v_item.id)<2 then
    raise exception 'R19_INVALID_CLOSED_KEY' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_id::text,0));
  select * into v_old from public.exercise_attempts where user_id=auth.uid() and request_id=p_request_id;
  if v_old.id is not null and (v_old.exercise_id<>v_item.id or v_old.confidence is distinct from p_confidence
    or v_old.response_ms is distinct from p_response_ms or v_old.material_content_sha256 is distinct from p_hash
    or (v_old.response_json->>'selected_option_order')::smallint is distinct from p_option) then
    raise exception 'R19_REQUEST_MISMATCH' using errcode='22023';
  end if;
  return public.submit_mcq_once(p_code,p_option,p_confidence,p_response_ms,p_request_id);
end;
$$;
revoke all on function r19_private.submit_closed(uuid,text,text,smallint,smallint,integer,uuid) from public,anon,authenticated;
grant execute on function r19_private.submit_closed(uuid,text,text,smallint,smallint,integer,uuid) to authenticated,service_role;
create function public.r19_submit_closed(p_edition_id uuid,p_exercise_code text,p_content_sha256 text,
  p_selected_option_order smallint,p_confidence smallint,p_response_ms integer,p_request_id uuid)
returns jsonb language sql security invoker set search_path=''
as $$ select r19_private.submit_closed(p_edition_id,p_exercise_code,p_content_sha256,p_selected_option_order,p_confidence,p_response_ms,p_request_id); $$;
revoke all on function public.r19_submit_closed(uuid,text,text,smallint,smallint,integer,uuid) from public,anon,authenticated;
grant execute on function public.r19_submit_closed(uuid,text,text,smallint,smallint,integer,uuid) to authenticated,service_role;

create function r19_private.submit_open(p_edition uuid,p_code text,p_hash text,p_response text,
  p_confidence smallint,p_request_id uuid,p_retry_of bigint)
returns bigint language plpgsql security definer set search_path=''
as $$
declare v_item public.exercises:=r19_private.checked_item(p_edition,p_code,p_hash); v_old public.exercise_attempts; v_number integer; v_id bigint;
begin
  if v_item.material_activity_kind<>'open_feedback' or p_request_id is null or p_response is null
    or length(trim(p_response)) not between 3 and 12000 or p_confidence is null or p_confidence not between 1 and 4 then
    raise exception 'R19_INVALID_OPEN_RESPONSE' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_id::text,0));
  select * into v_old from public.exercise_attempts where user_id=auth.uid() and request_id=p_request_id;
  if v_old.id is not null then
    if v_old.exercise_id<>v_item.id or v_old.response_text is distinct from p_response or v_old.confidence is distinct from p_confidence
      or v_old.retry_of is distinct from p_retry_of or v_old.material_content_sha256 is distinct from p_hash then
      raise exception 'R19_REQUEST_MISMATCH' using errcode='22023'; end if;
    return v_old.id;
  end if;
  if p_retry_of is not null and not exists(select 1 from public.exercise_attempts where id=p_retry_of and user_id=auth.uid()
    and exercise_id=v_item.id and grading_feedback->>'retryRequired'='true') then
    raise exception 'R19_RETRY_DENIED' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_item.id::text,0));
  select coalesce(max(attempt_no),0)+1 into v_number from public.exercise_attempts where user_id=auth.uid() and exercise_id=v_item.id;
  insert into public.exercise_attempts(user_id,exercise_id,attempt_no,response_text,confidence,submitted_at,request_id,retry_of)
    values(auth.uid(),v_item.id,v_number,p_response,p_confidence,now(),p_request_id,p_retry_of) returning id into v_id;
  return v_id;
end;
$$;
revoke all on function r19_private.submit_open(uuid,text,text,text,smallint,uuid,bigint) from public,anon,authenticated;
grant execute on function r19_private.submit_open(uuid,text,text,text,smallint,uuid,bigint) to authenticated,service_role;
create function public.r19_submit_open(p_edition_id uuid,p_exercise_code text,p_content_sha256 text,
  p_response text,p_confidence smallint,p_request_id uuid,p_retry_of bigint default null)
returns bigint language sql security invoker set search_path=''
as $$ select r19_private.submit_open(p_edition_id,p_exercise_code,p_content_sha256,p_response,p_confidence,p_request_id,p_retry_of); $$;
revoke all on function public.r19_submit_open(uuid,text,text,text,smallint,uuid,bigint) from public,anon,authenticated;
grant execute on function public.r19_submit_open(uuid,text,text,text,smallint,uuid,bigint) to authenticated,service_role;

-- The internal nine-argument implementation remains private; the fenced wrapper adds source/evidence checks.
create or replace function public.apply_learning_result(
  p_user_id uuid,p_attempt_id bigint,p_expected_updated_at timestamptz,p_state jsonb,
  p_is_review boolean,p_errors jsonb,p_feedback jsonb,p_provider text,p_model text,p_claim_token uuid
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_attempt public.exercise_attempts; v_item public.exercises; v_goal public.learning_objectives; v_result jsonb;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select * into v_attempt from public.exercise_attempts where id=p_attempt_id and user_id=p_user_id for update;
  select * into v_item from public.exercises where id=v_attempt.exercise_id;
  select g.* into v_goal from public.exercise_objectives l join public.learning_objectives g on g.id=l.objective_id where l.exercise_id=v_item.id;
  if v_attempt.id is null or not exists(select 1 from public.material_editions e where e.id=v_item.material_edition_id and e.is_active)
    or v_attempt.material_edition_id is distinct from v_item.material_edition_id
    or v_attempt.material_content_sha256 is distinct from v_item.material_content_sha256 or not v_item.is_published or v_goal.id is null or not v_goal.is_active then
    raise exception 'R19_STALE_ATTEMPT' using errcode='55000'; end if;
  if v_item.material_activity_kind<>'closed' or v_goal.activity_eligibility->>'closed_counts_toward_practice_state' is distinct from 'true'
    or v_attempt.is_correct is null then raise exception 'R19_FEEDBACK_CANNOT_SET_MASTERY' using errcode='42501'; end if;
  if p_provider is distinct from 'deterministic' or (p_feedback->>'deterministicPerformance')::numeric is distinct from
    (case when v_attempt.is_correct then 1 else 0 end)::numeric then raise exception 'R19_INVALID_CLOSED_RESULT' using errcode='22023'; end if;
  if v_attempt.state_applied_at is not null then
    return jsonb_build_object('applied',false,'duplicate',true,'feedback',v_attempt.grading_feedback,
      'score',v_attempt.score,'provider',v_attempt.model_provider,'model',v_attempt.model_name); end if;
  if not ((v_attempt.grading_status='grading' and v_attempt.grading_claim_token is not distinct from p_claim_token)
    or (v_attempt.grading_status='pending' and p_claim_token is null)) then
    raise exception 'grading claim lost' using errcode='40001'; end if;
  v_result:=public.apply_learning_result(p_user_id,p_attempt_id,p_expected_updated_at,p_state,p_is_review,p_errors,p_feedback,p_provider,p_model);
  select * into v_attempt from public.exercise_attempts where id=p_attempt_id and user_id=p_user_id;
  return coalesce(v_result,'{}'::jsonb)||jsonb_build_object('feedback',v_attempt.grading_feedback,
    'score',v_attempt.score,'provider',v_attempt.model_provider,'model',v_attempt.model_name);
end;
$$;
revoke all on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text,uuid) from public,anon,authenticated;
grant execute on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text,uuid) to service_role;

create function public.r19_finish_feedback(p_user_id uuid,p_edition_id uuid,p_attempt_id bigint,p_claim_token uuid,
  p_feedback jsonb,p_provider text,p_model text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_attempt public.exercise_attempts; v_item public.exercises; v_goal public.learning_objectives; v_key text; v_error jsonb; v_type uuid;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select * into v_attempt from public.exercise_attempts where id=p_attempt_id and user_id=p_user_id for update;
  select * into v_item from public.exercises where id=v_attempt.exercise_id;
  select g.* into v_goal from public.exercise_objectives l join public.learning_objectives g on g.id=l.objective_id where l.exercise_id=v_item.id;
  if p_edition_id is null or v_attempt.id is null or v_item.material_edition_id is distinct from p_edition_id
    or v_attempt.material_edition_id is distinct from p_edition_id or v_attempt.material_content_sha256 is distinct from v_item.material_content_sha256
    or not exists(select 1 from public.material_editions where id=p_edition_id and is_active)
    or not v_item.is_published or v_goal.id is null or not v_goal.is_active then raise exception 'R19_STALE_ATTEMPT' using errcode='55000'; end if;
  if v_item.material_activity_kind<>'open_feedback' and v_goal.activity_eligibility->>'closed_counts_toward_practice_state'='true' then
    raise exception 'R19_CLOSED_RESULT_REQUIRES_ENGINE' using errcode='42501'; end if;
  if v_attempt.state_applied_at is not null then
    return jsonb_build_object('applied',false,'duplicate',true,'feedback',v_attempt.grading_feedback); end if;
  if not ((v_attempt.grading_status='grading' and v_attempt.grading_claim_token is not distinct from p_claim_token)
    or (v_attempt.grading_status='pending' and p_claim_token is null)) then
    raise exception 'grading claim lost' using errcode='40001'; end if;
  if jsonb_typeof(p_feedback) is distinct from 'object' or jsonb_typeof(p_feedback->'summaryTr') is distinct from 'string'
    or length(trim(p_feedback->>'summaryTr'))=0 or jsonb_typeof(p_feedback->'retryRequired') is distinct from 'boolean'
    or jsonb_typeof(p_feedback->'errors') is distinct from 'array' then
    raise exception 'R19_INVALID_FEEDBACK' using errcode='22023'; end if;
  for v_key in select jsonb_object_keys(p_feedback) loop
    if v_key not in ('summaryTr','strengthsTr','suggestionsTr','correctedText','errors','retryRequired') then
      raise exception 'R19_FEEDBACK_HAS_STATE_FIELDS' using errcode='22023'; end if;
  end loop;
  for v_error in select value from jsonb_array_elements(p_feedback->'errors') loop
    select id into v_type from public.error_types where code=v_error->>'typeCode';
    if v_type is null or coalesce((v_error->>'severity')::integer,0) not between 1 and 3 then
      raise exception 'R19_INVALID_FEEDBACK_ERROR' using errcode='22023'; end if;
    insert into public.attempt_errors(attempt_id,error_type_id,objective_id,excerpt,correction,explanation_tr,severity)
      values(v_attempt.id,v_type,v_goal.id,v_error->>'excerpt',v_error->>'correctedForm',v_error->>'explanationTr',(v_error->>'severity')::smallint);
  end loop;
  update public.exercise_attempts set grading_status='graded',state_applied_at=now(),score=null,
    grading_feedback=p_feedback||jsonb_build_object('assessmentDimension',case when v_item.material_activity_kind='closed' then 'supporting_knowledge' else 'formative_response' end),
    feedback_markdown=p_feedback->>'summaryTr',model_provider=p_provider,model_name=p_model where id=v_attempt.id;
  return jsonb_build_object('applied',true,'duplicate',false,'feedback',p_feedback);
end;
$$;
revoke all on function public.r19_finish_feedback(uuid,uuid,bigint,uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.r19_finish_feedback(uuid,uuid,bigint,uuid,jsonb,text,text) to service_role;

-- All R19 lessons are open. This preserves the public eligibility signature without old dependency locks.
create or replace function public.get_objective_eligibility(p_topic_code text)
returns table(topic_code text,unlock_state text,own_status text,own_mastery numeric,mastery_threshold numeric,
  blocker_count integer,weak_prerequisite_count integer,blockers jsonb,weak_prerequisites jsonb)
language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(); v_goal uuid;
begin
  select g.id into v_goal from public.learning_objectives g where g.topic_code=p_topic_code and g.material_edition_id=v_edition and g.is_active;
  if v_goal is null then raise exception 'R19_OBJECTIVE_NOT_FOUND' using errcode='22023'; end if;
  return query select p_topic_code,case when s.status='mastered' then 'MASTERED' else 'OPEN' end,
    s.status,coalesce(s.mastery_score,0),coalesce(p.mastery_target,0.8),0,0,'[]'::jsonb,'[]'::jsonb
  from (select 1) x left join public.user_objective_state s on s.user_id=auth.uid() and s.objective_id=v_goal
    left join public.study_preferences p on p.user_id=auth.uid();
end;
$$;

create or replace function public.get_due_reviews(p_limit integer default 30)
returns table(topic_code text,title text,status text,mastery_score numeric,next_review_at timestamptz,days_overdue numeric)
language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return query select g.topic_code,g.title,s.status,s.mastery_score,s.next_review_at,
    extract(epoch from(now()-s.next_review_at))/86400.0
  from public.user_objective_state s join public.learning_objectives g on g.id=s.objective_id
  where s.user_id=auth.uid() and g.material_edition_id=v_edition and g.is_active
    and g.activity_eligibility->>'closed_counts_toward_practice_state'='true'
    and s.status<>'suspended' and s.next_review_at<=now()
  order by s.next_review_at,s.mastery_score,g.objective_order limit least(100,greatest(1,coalesce(p_limit,30)));
end;
$$;

create function public.r19_get_practice(p_objective_code text)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(); v_goal public.learning_objectives; v_eligibility record;
begin
  select * into v_goal from public.learning_objectives g where g.topic_code=p_objective_code and g.material_edition_id=v_edition and g.is_active;
  if v_goal.id is null then raise exception 'R19_OBJECTIVE_NOT_FOUND' using errcode='22023'; end if;
  select * into v_eligibility from public.get_objective_eligibility(p_objective_code);
  return jsonb_build_object('edition_id',v_edition,
    'objective',jsonb_build_object('id',v_goal.id,'code',v_goal.topic_code,'title',v_goal.title,'outcome',v_goal.description,'assessment',v_goal.activity_eligibility),
    'eligibility',to_jsonb(v_eligibility),
    'topics',coalesce((select jsonb_agg(jsonb_build_object('code',t.topic_code,'title',t.title) order by t.sort_order)
      from public.material_topics t where t.edition_id=v_edition and exists(select 1 from public.material_nodes n
        join public.material_node_objectives l on l.node_id=n.id where n.topic_id=t.id and l.objective_id=v_goal.id)),'[]'::jsonb),
    'exercises',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'code',e.code,'kind',e.material_activity_kind,
      'content_sha256',e.material_content_sha256,'prompt_markdown',e.prompt_markdown,'instructions_tr',e.instructions_tr,
      'options',coalesce((select jsonb_agg(jsonb_build_object('option_order',o.option_order,'option_text',o.option_text) order by o.option_order)
        from public.exercise_options o where o.exercise_id=e.id),'[]'::jsonb)) order by e.code)
      from public.exercises e join public.exercise_objectives l on l.exercise_id=e.id and l.objective_id=v_goal.id
      where e.material_edition_id=v_edition and e.is_published),'[]'::jsonb),
    'profile',(select jsonb_build_object('code',rp.code,'offsets',jsonb_agg(s.day_offset order by s.step_no))
      from public.objective_review_profiles l join public.review_profiles rp on rp.id=l.review_profile_id
      join public.review_profile_steps s on s.review_profile_id=rp.id where l.objective_id=v_goal.id and l.is_primary group by rp.code)
  );
end;
$$;
revoke all on function public.r19_get_practice(text) from public,anon,authenticated;
grant execute on function public.r19_get_practice(text) to authenticated,service_role;

alter policy dm_member_read_published_exercises on public.exercises using (
  is_published and (select public.is_private_app_member()) and (
    (material_edition_id is null and not exists(select 1 from public.material_editions where is_active))
    or exists(select 1 from public.material_editions e where e.id=material_edition_id and e.is_active)
  )
);
alter policy dm_member_read_exercise_options on public.exercise_options using (
  (select public.is_private_app_member()) and exists(select 1 from public.exercises e where e.id=exercise_id)
);
alter policy dm_member_read_exercise_objectives on public.exercise_objectives using (
  (select public.is_private_app_member()) and exists(select 1 from public.exercises e where e.id=exercise_id)
    and exists(select 1 from public.learning_objectives g where g.id=objective_id)
);
alter policy exercise_attempts_own_select on public.exercise_attempts using (
  (select public.is_private_app_member()) and user_id=(select auth.uid()) and (
    (material_edition_id is null and not exists(select 1 from public.material_editions where is_active))
    or exists(select 1 from public.material_editions e where e.id=material_edition_id and e.is_active)
  )
);
alter policy user_objective_state_own_select on public.user_objective_state using (
  (select public.is_private_app_member()) and user_id=(select auth.uid())
  and exists(select 1 from public.learning_objectives g where g.id=objective_id)
);
alter policy review_events_own_select on public.review_events using (
  (select public.is_private_app_member()) and user_id=(select auth.uid())
  and exists(select 1 from public.learning_objectives g where g.id=objective_id)
);
alter policy user_error_state_own_select on public.user_error_state using (
  (select public.is_private_app_member()) and user_id=(select auth.uid())
  and exists(select 1 from public.learning_objectives g where g.id=objective_id)
);
create trigger r19_review_source before insert or update on public.review_events
  for each row execute function r19_private.guard_practice_state();
create trigger r19_error_state_source before insert or update on public.user_error_state
  for each row execute function r19_private.guard_practice_state();

-- Preserve the existing recommendation ranking; restrict its candidates to the active source.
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
security invoker
set search_path = ''
as $$
declare v_edition uuid:=r19_private.active_edition();
begin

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
    where lo.is_active and lo.material_edition_id=v_edition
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


create function r19_private.guard_plan_source()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_edition public.material_editions; v_curriculum uuid;
begin
  select * into v_edition from public.material_editions where is_active;
  if tg_table_name='daily_study_plans' then
    v_curriculum:=new.curriculum_id;
  else
    select curriculum_id into v_curriculum from public.daily_study_plans where id=new.plan_id;
  end if;
  if v_edition.id is null then
    if exists(select 1 from public.material_editions where curriculum_id=v_curriculum) then
      raise exception 'R19_EDITION_NOT_ACTIVE' using errcode='55000'; end if;
    return new;
  end if;
  if v_curriculum is distinct from v_edition.curriculum_id then
    raise exception 'R19_STALE_PLAN' using errcode='55000'; end if;
  if tg_table_name='daily_study_plan_items' then
    if new.objective_id is null or not exists(select 1 from public.learning_objectives g where
      g.id=new.objective_id and g.material_edition_id=v_edition.id and g.is_active) then
      raise exception 'R19_PLAN_OBJECTIVE_REQUIRED' using errcode='22023'; end if;
  end if;
  return new;
end;
$$;
revoke all on function r19_private.guard_plan_source() from public,anon,authenticated;
grant execute on function r19_private.guard_plan_source() to service_role;
create trigger r19_plan_source before insert or update on public.daily_study_plans
  for each row execute function r19_private.guard_plan_source();
create trigger r19_plan_item_source before insert or update on public.daily_study_plan_items
  for each row execute function r19_private.guard_plan_source();
alter policy daily_plans_own_select on public.daily_study_plans using (
  (select public.is_private_app_member()) and user_id=(select auth.uid())
  and exists(select 1 from public.curricula c where c.id=curriculum_id and c.is_active)
);

-- Retired exams/protected legacy content have no R19 counterpart. Revoke entry points, including service callers.
do $$
declare v_function regprocedure;
begin
  for v_function in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'submit_simulation_choice','submit_simulation_open_response','get_simulation_review',
      'get_simulation_section_result','start_simulation_section','dm_task_run','finish_simulation_section',
      'apply_simulation_grade','get_simulation_review_for_run','get_mastery_protected_review',
      'get_unlock_blockers','get_reinforcement_targets'
    ) loop
      execute format('revoke all on function %s from public,anon,authenticated,service_role',v_function);
  end loop;
end;
$$;

create or replace view public.objective_catalog with (security_invoker=true) as
select lo.id,lo.topic_code,c.code as curriculum_code,
  cp.code as phase_code,cp.name as phase_name,cp.phase_order,
  m.code as module_code,m.name as module_name,m.module_order,
  lo.objective_order,lo.title,min_cefr.code as cefr_min,target_cefr.code as cefr_target,
  coalesce(string_agg(distinct s.code,',' order by s.code),'') as skills,
  coalesce(string_agg(distinct ct.code,',' order by ct.code),'') as content_types,
  coalesce(string_agg(distinct ad.code,',' order by ad.code),'') as domains
from public.learning_objectives lo
join public.modules m on m.id=lo.module_id
join public.curriculum_phases cp on cp.id=m.phase_id
join public.curricula c on c.id=cp.curriculum_id
left join public.material_editions edition on edition.id=lo.material_edition_id
left join public.cefr_levels min_cefr on min_cefr.id=lo.cefr_min_level_id
left join public.cefr_levels target_cefr on target_cefr.id=lo.cefr_target_level_id
left join public.objective_skills osk on osk.objective_id=lo.id
left join public.skills s on s.id=osk.skill_id
left join public.objective_content_types oct on oct.objective_id=lo.id
left join public.content_types ct on ct.id=oct.content_type_id
left join public.objective_domains od on od.objective_id=lo.id
left join public.application_domains ad on ad.id=od.domain_id
where c.is_active and lo.is_active and ((lo.material_edition_id is null and not exists(select 1 from public.material_editions where is_active)) or edition.is_active)
group by lo.id,lo.topic_code,c.code,cp.code,cp.name,cp.phase_order,
  m.code,m.name,m.module_order,lo.objective_order,lo.title,min_cefr.code,target_cefr.code;


create or replace function public.get_curriculum_overview()
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  perform r19_private.active_edition();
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


create or replace function public.r19_get_catalog()
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition();
begin
  return jsonb_build_object(
    'edition_id',v_edition,
    'chapters',coalesce((select jsonb_agg(jsonb_build_object(
      'id',c.source_id,'title',c.title,'de_title',c.de_title,'order',c.sort_order
    ) order by c.sort_order) from public.material_chapters c where c.edition_id=v_edition),'[]'::jsonb),
    'topics',coalesce((select jsonb_agg(jsonb_build_object(
      'id',t.source_id,'code',t.topic_code,'anchor',t.anchor,'chapter_id',c.source_id,
      'title',t.title,'de_title',t.de_title,'order',t.sort_order,
      'pdf_page_start',t.pdf_page_start,'read_at',r.read_at,'self_assessment',r.self_assessment,
      'objectives',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'code',g.topic_code,'title',g.title) order by g.objective_order)
        from public.learning_objectives g where g.is_active and g.material_edition_id=v_edition and exists (
          select 1 from public.material_node_objectives l join public.material_nodes n on n.id=l.node_id
          where l.objective_id=g.id and n.topic_id=t.id)),'[]'::jsonb)
    ) order by t.sort_order) from public.material_topics t
      join public.material_chapters c on c.id=t.chapter_id
      left join public.user_material_reading r on r.topic_id=t.id and r.edition_id=v_edition and r.user_id=auth.uid()
      where t.edition_id=v_edition),'[]'::jsonb)
  );
end;
$$;

create or replace function public.r19_get_topic(p_topic_code text)
returns jsonb language plpgsql stable security invoker set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(); v_topic public.material_topics%rowtype;
begin
  select * into v_topic from public.material_topics t where t.edition_id=v_edition and t.topic_code=p_topic_code;
  if not found then raise exception 'R19_TOPIC_NOT_FOUND' using errcode='22023'; end if;
  return jsonb_build_object(
    'edition_id',v_edition,'id',v_topic.source_id,'code',v_topic.topic_code,
    'title',v_topic.title,'de_title',v_topic.de_title,'anchor',v_topic.anchor,'pdf_page_start',v_topic.pdf_page_start,
    'chapter_id',(select c.source_id from public.material_chapters c where c.id=v_topic.chapter_id),
    'body_markdown',v_topic.body_markdown,'body_sha256',v_topic.body_sha256,'trailing',v_topic."trailing",
    'nodes',coalesce((select jsonb_agg(jsonb_build_object('id',n.source_id,'order',n.sort_order,
      'kind',n.kind,'leading',n."leading",'markdown',n.markdown,'tree',n.tree,'source_sha256',n.source_sha256)
      order by n.sort_order) from public.material_nodes n where n.topic_id=v_topic.id),'[]'::jsonb),
    'diagrams',coalesce((select jsonb_agg(d.diagram order by d.pdf_page,d.anchor)
      from public.material_diagrams d where d.topic_id=v_topic.id),'[]'::jsonb),
    'objectives',coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'code',g.topic_code,'title',g.title,
      'outcome',g.description,'assessment',g.activity_eligibility) order by g.objective_order)
      from public.learning_objectives g where g.is_active and g.material_edition_id=v_edition and exists (
        select 1 from public.material_node_objectives l join public.material_nodes n on n.id=l.node_id
        where l.objective_id=g.id and n.topic_id=v_topic.id)),'[]'::jsonb)
  );
end;
$$;


create or replace function r19_private.record_reading(p_edition_id uuid,p_topic_code text,p_event text,p_self_assessment text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_edition uuid:=r19_private.active_edition(p_edition_id); v_topic uuid; v_state public.user_material_reading%rowtype;
begin
  if p_edition_id is null or p_event is null or p_event not in ('opened','read','self_assessed') or
     (p_event='self_assessed' and (p_self_assessment is null or p_self_assessment not in ('new','working','comfortable'))) or
     (p_event<>'self_assessed' and p_self_assessment is not null) then
    raise exception 'R19_INVALID_READING_EVENT' using errcode='22023';
  end if;
  select t.id into v_topic from public.material_topics t where t.edition_id=v_edition and t.topic_code=p_topic_code;
  if not found then raise exception 'R19_TOPIC_NOT_FOUND' using errcode='22023'; end if;
  insert into public.user_material_reading(user_id,edition_id,topic_id,first_opened_at,last_opened_at,read_at,self_assessment)
  values(auth.uid(),v_edition,v_topic,
    case when p_event in ('opened','read') then now() end,
    case when p_event in ('opened','read') then now() end,
    case when p_event='read' then now() end,
    case when p_event='self_assessed' then p_self_assessment end)
  on conflict(user_id,edition_id,topic_id) do update set
    first_opened_at=coalesce(user_material_reading.first_opened_at,excluded.first_opened_at),
    last_opened_at=coalesce(excluded.last_opened_at,user_material_reading.last_opened_at),
    read_at=coalesce(excluded.read_at,user_material_reading.read_at),
    self_assessment=coalesce(excluded.self_assessment,user_material_reading.self_assessment),
    updated_at=now()
  returning * into v_state;
  return jsonb_build_object('topic_code',p_topic_code,'read_at',v_state.read_at,'self_assessment',v_state.self_assessment);
end;
$$;
revoke all on function r19_private.record_reading(uuid,text,text,text) from public,anon,authenticated;
grant execute on function r19_private.record_reading(uuid,text,text,text) to authenticated,service_role;


-- Ordinary clients cannot bypass the edition/hash/idempotency wrapper via a legacy capture route.
revoke all on function public.submit_mcq_answer(text,smallint,smallint,integer),
  public.submit_mcq_once(text,smallint,smallint,integer,uuid),
  public.mark_objective_opened(text),public.record_production_submission(uuid,text,text,smallint,uuid,bigint)
  from public,anon,authenticated,service_role;

commit;
