-- Atomic replay-safe MCQ capture; learner state is still applied only by trusted engine.
begin;
create unique index if not exists dm_tutor_request_role_full on public.tutor_messages(user_id,request_id,role);
create or replace function public.begin_tutor_turn(p_user_id uuid,p_thread_id uuid,p_request_id uuid,p_message text,p_mode text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_thread uuid; v_message text;
begin
 perform public.dm_assert_trusted_member(p_user_id);
 if p_request_id is null or length(trim(p_message)) not between 1 and 6000 or p_mode not in ('learn','exam') then raise exception 'invalid tutor turn' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_request_id::text,0));
 select thread_id,message_text into v_thread,v_message from public.tutor_messages where user_id=p_user_id and request_id=p_request_id and role='user';
 if v_thread is not null then
  if v_message<>p_message then raise exception 'request mismatch' using errcode='22023'; end if;
  return v_thread;
 end if;
 if p_thread_id is not null then
  select id into v_thread from public.tutor_threads where id=p_thread_id and user_id=p_user_id and archived_at is null;
  if v_thread is null then raise exception 'thread denied' using errcode='42501'; end if;
 else
  insert into public.tutor_threads(user_id,title) values(p_user_id,'Almanca çalışma') returning id into v_thread;
 end if;
 insert into public.tutor_messages(thread_id,user_id,role,message_text,message_json,request_id) values(v_thread,p_user_id,'user',p_message,jsonb_build_object('mode',p_mode),p_request_id);
 return v_thread;
end $$;
revoke all on function public.begin_tutor_turn(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.begin_tutor_turn(uuid,uuid,uuid,text,text) to service_role;
create or replace function public.submit_mcq_once(p_exercise_code text,p_selected_option_order smallint,p_confidence smallint,p_response_ms integer,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.exercise_attempts; r record;
begin
 perform public.dm_assert_member();
 if p_request_id is null then raise exception 'request id required' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request_id::text,0));
 select * into a from public.exercise_attempts where user_id=auth.uid() and request_id=p_request_id;
 if a.id is not null then
  if not exists(select 1 from public.exercises where id=a.exercise_id and code=p_exercise_code)
   or (a.response_json->>'selected_option_order')::smallint<>p_selected_option_order then raise exception 'request mismatch' using errcode='22023'; end if;
  return jsonb_build_object('attempt_id',a.id,'is_correct',a.is_correct,'explanation_tr',a.response_json->>'explanation_tr');
 end if;
 select * into r from public.submit_mcq_answer(p_exercise_code,p_selected_option_order,p_confidence,p_response_ms);
 update public.exercise_attempts set request_id=p_request_id,response_json=response_json||jsonb_build_object('explanation_tr',r.explanation_tr) where id=r.attempt_id;
 return jsonb_build_object('attempt_id',r.attempt_id,'is_correct',r.is_correct,'explanation_tr',r.explanation_tr);
end $$;
revoke all on function public.submit_mcq_once(text,smallint,smallint,integer,uuid) from public,anon;
grant execute on function public.submit_mcq_once(text,smallint,smallint,integer,uuid) to authenticated,service_role;

-- A validated grader result and section total are committed together, after the exam gate.
create or replace function public.apply_simulation_grade(p_user_id uuid,p_attempt_id uuid,p_score numeric,p_feedback jsonb,p_provider text,p_model text)
returns void language plpgsql security definer set search_path=public as $$
declare a public.simulation_attempts; r public.assessment_runs; v_count integer; v_total integer; v_score numeric; v_pass numeric;
begin
 perform public.dm_assert_trusted_member(p_user_id);
 select * into a from public.simulation_attempts where id=p_attempt_id and user_id=p_user_id for update;
 select * into r from public.assessment_runs where id=a.assessment_run_id and user_id=p_user_id for update;
 if a.id is null or r.finished_at is null or p_score not between 0 and 1 then raise exception 'invalid grade gate' using errcode='42501'; end if;
 update public.simulation_attempts set score=p_score,grading_feedback=p_feedback,grading_status='graded',model_provider=p_provider,model_name=p_model where id=a.id;
 select count(*),count(*) filter(where grading_status='graded'),avg(score)*100 into v_total,v_count,v_score from public.simulation_attempts where assessment_run_id=r.id and user_id=p_user_id;
 if v_count=v_total then
  select passing_score_percent into v_pass from public.assessment_sections where id=r.assessment_section_id;
  update public.assessment_runs set percentage_score=round(v_score,2),raw_score=round(v_score,2),passed=case when v_pass is null then null else v_score>=v_pass end where id=r.id;
 end if;
end $$;
revoke all on function public.apply_simulation_grade(uuid,uuid,numeric,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.apply_simulation_grade(uuid,uuid,numeric,jsonb,text,text) to service_role;
commit;
