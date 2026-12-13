-- Forward-only grading recovery hardening. Frozen educational rows are untouched.
-- A provider call can outlive the 120 second recovery lease, so the lease owner
-- must be fenced at both state commit and failure cleanup.
begin;

alter table public.exercise_attempts add column if not exists grading_claim_token uuid;
alter table public.simulation_attempts add column if not exists grading_claim_token uuid;

create index if not exists dm_exercise_grading_claim_token_idx
  on public.exercise_attempts(id,grading_claim_token)
  where grading_status='grading';
create index if not exists dm_simulation_grading_claim_token_idx
  on public.simulation_attempts(id,grading_claim_token)
  where grading_status='grading';

create or replace function public.dm_clear_grading_lease()
returns trigger language plpgsql as $$
begin
  if new.grading_status in ('pending','failed','graded') then
    new.grading_claimed_at:=null;
    new.grading_claim_token:=null;
  end if;
  return new;
end $$;

-- The pre-fencing signatures remain in the database only as private migration
-- implementation details. Application callers must use the tokenized wrappers.
revoke all on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text) from public,anon,authenticated,service_role;

create or replace function public.apply_learning_result(
  p_user_id uuid,p_attempt_id bigint,p_expected_updated_at timestamptz,p_state jsonb,
  p_is_review boolean,p_errors jsonb,p_feedback jsonb,p_provider text,p_model text,
  p_claim_token uuid
)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_attempt public.exercise_attempts; v_result jsonb;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select * into v_attempt from public.exercise_attempts where id=p_attempt_id and user_id=p_user_id for update;
  if v_attempt.id is null then raise exception 'attempt unavailable' using errcode='42501'; end if;
  if v_attempt.state_applied_at is not null then
    return jsonb_build_object('applied',false,'duplicate',true,'feedback',v_attempt.grading_feedback,
      'score',v_attempt.score,'provider',v_attempt.model_provider,'model',v_attempt.model_name);
  end if;
  if not (
    (v_attempt.grading_status='grading' and v_attempt.grading_claim_token is not distinct from p_claim_token)
    or (v_attempt.grading_status='pending' and p_claim_token is null)
  ) then
    raise exception 'grading claim lost' using errcode='40001';
  end if;
  v_result:=public.apply_learning_result(
    p_user_id,p_attempt_id,p_expected_updated_at,p_state,p_is_review,p_errors,
    p_feedback,p_provider,p_model
  );
  select * into v_attempt from public.exercise_attempts where id=p_attempt_id and user_id=p_user_id;
  return coalesce(v_result,'{}'::jsonb)||jsonb_build_object('feedback',v_attempt.grading_feedback,
    'score',v_attempt.score,'provider',v_attempt.model_provider,'model',v_attempt.model_name);
end $$;
revoke all on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text,uuid) from public,anon,authenticated;
grant execute on function public.apply_learning_result(uuid,bigint,timestamptz,jsonb,boolean,jsonb,jsonb,text,text,uuid) to service_role;

-- Keep the private six-argument implementation replay-safe while counting a
-- finished unanswered task as deterministic zero/no-evidence. The provider is
-- called only for answered open tasks.
create or replace function public.apply_simulation_grade(p_user_id uuid,p_attempt_id uuid,p_score numeric,p_feedback jsonb,p_provider text,p_model text)
returns void language plpgsql security definer set search_path=public as $$
declare a public.simulation_attempts; r public.assessment_runs; v_count integer; v_total integer; v_score numeric; v_pass numeric;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select * into a from public.simulation_attempts where id=p_attempt_id and user_id=p_user_id for update;
  select * into r from public.assessment_runs where id=a.assessment_run_id and user_id=p_user_id for update;
  if a.id is null or r.finished_at is null or p_score not between 0 and 1 then raise exception 'invalid grade gate' using errcode='42501'; end if;
  update public.simulation_attempts set score=p_score,grading_feedback=p_feedback,grading_status='graded',model_provider=p_provider,model_name=p_model where id=a.id;
  select count(*) into v_total from public.simulation_attempts where assessment_run_id=r.id and user_id=p_user_id and submitted_at is not null;
  select count(*) filter(where grading_status='graded' or (response_json->>'unanswered')='true') into v_count
    from public.simulation_attempts where assessment_run_id=r.id and user_id=p_user_id and submitted_at is not null;
  select coalesce(sum(case when grading_status='graded' then coalesce(score,0) else 0 end),0)::numeric/nullif(v_total,0)*100 into v_score
    from public.simulation_attempts where assessment_run_id=r.id and user_id=p_user_id and submitted_at is not null;
  if v_count=v_total then
    select passing_score_percent into v_pass from public.assessment_sections where id=r.assessment_section_id;
    update public.assessment_runs set percentage_score=round(v_score,2),raw_score=round(v_score,2),passed=case when v_pass is null then null else v_score>=v_pass end where id=r.id;
  end if;
end $$;
revoke all on function public.apply_simulation_grade(uuid,uuid,numeric,jsonb,text,text) from public,anon,authenticated,service_role;

create or replace function public.apply_simulation_grade(
  p_user_id uuid,p_attempt_id uuid,p_score numeric,p_feedback jsonb,p_provider text,p_model text,
  p_claim_token uuid
)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.simulation_attempts;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  select * into a from public.simulation_attempts where id=p_attempt_id and user_id=p_user_id for update;
  if a.id is null then raise exception 'attempt unavailable' using errcode='42501'; end if;
  if a.grading_status='graded' then
    return jsonb_build_object('applied',false,'duplicate',true,'feedback',a.grading_feedback,
      'score',a.score,'provider',a.model_provider,'model',a.model_name);
  end if;
  if a.grading_status<>'grading' or a.grading_claim_token is distinct from p_claim_token then
    raise exception 'grading claim lost' using errcode='40001';
  end if;
  perform public.apply_simulation_grade(p_user_id,p_attempt_id,p_score,p_feedback,p_provider,p_model);
  select * into a from public.simulation_attempts where id=p_attempt_id and user_id=p_user_id;
  return jsonb_build_object('applied',true,'duplicate',false,'feedback',a.grading_feedback,
    'score',a.score,'provider',a.model_provider,'model',a.model_name);
end $$;
revoke all on function public.apply_simulation_grade(uuid,uuid,numeric,jsonb,text,text,uuid) from public,anon,authenticated;
grant execute on function public.apply_simulation_grade(uuid,uuid,numeric,jsonb,text,text,uuid) to service_role;

-- An unanswered FSP task is a deterministic zero, but it must never satisfy the
-- patient-card/model review gate. Goethe closed-task behavior remains section gated.
create or replace function public.get_simulation_review_for_run(p_task_code text,p_run_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_run public.assessment_runs; v_task public.simulation_tasks; v_secret jsonb; v_kind text;
begin
  perform public.dm_assert_member();
  select * into v_run from public.assessment_runs where id=p_run_id and user_id=auth.uid();
  select st.* into v_task from public.simulation_tasks st join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
    where st.task_code=p_task_code and st.simulation_set_id=v_run.simulation_set_id and st.assessment_section_id=v_run.assessment_section_id;
  if v_run.id is null or v_task.id is null then raise exception 'review unavailable' using errcode='42501'; end if;
  select kind into v_kind from public.simulation_sets where id=v_task.simulation_set_id;
  select secret_payload into v_secret from public.simulation_task_secrets where simulation_task_id=v_task.id;
  if v_kind='GOETHE_FULL' and v_run.finished_at is null then raise exception 'complete section first' using errcode='42501'; end if;
  if not exists(
    select 1 from public.simulation_attempts a
    where a.user_id=auth.uid() and a.assessment_run_id=v_run.id and a.simulation_task_id=v_task.id
      and a.submitted_at is not null
      and ((v_secret ? 'answer') or (length(trim(coalesce(a.response_text,'')))>=3 and coalesce(a.response_json->>'unanswered','false')<>'true'))
  ) then raise exception 'submit task first' using errcode='42501'; end if;
  return v_secret;
end $$;
revoke all on function public.get_simulation_review_for_run(text,uuid) from public,anon,authenticated;
grant execute on function public.get_simulation_review_for_run(text,uuid) to authenticated,service_role;

commit;
