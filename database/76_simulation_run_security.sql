-- Forward-only application runtime extension. Frozen content is untouched.
begin;

alter table public.assessment_runs add column if not exists deadline_at timestamptz;
alter table public.assessment_runs add column if not exists runtime_sequence bigint generated always as identity;
alter table public.simulation_attempts add column if not exists grading_status text not null default 'pending'
  check(grading_status in ('pending','grading','graded','failed'));
alter table public.simulation_attempts add column if not exists grading_feedback jsonb;
alter table public.simulation_attempts add column if not exists grading_claimed_at timestamptz;
create unique index if not exists dm_one_response_per_run_task
  on public.simulation_attempts(assessment_run_id,simulation_task_id) where assessment_run_id is not null;
grant usage,select on sequence public.assessment_runs_runtime_sequence_seq to service_role;

-- RLS alone does not mask correctness columns. Column privileges do.
revoke select on public.simulation_attempts from authenticated;
grant select(id,user_id,simulation_task_id,assessment_run_id,attempt_no,response_text,response_json,started_at,submitted_at,created_at)
  on public.simulation_attempts to authenticated;

create or replace function public.start_simulation_section(p_set_code text,p_section_code text,p_new_attempt boolean default false)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_set public.simulation_sets; v_section public.assessment_sections; v_run public.assessment_runs;
begin
  perform public.dm_assert_member();
  select * into v_set from public.simulation_sets where code=p_set_code and is_published;
  select * into v_section from public.assessment_sections where assessment_system_id=v_set.assessment_system_id and code=p_section_code;
  if v_set.id is null or v_section.id is null then raise exception 'unknown section' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_set.id::text||v_section.id::text,0));
  select * into v_run from public.assessment_runs
    where user_id=auth.uid() and simulation_set_id=v_set.id and assessment_section_id=v_section.id
    order by runtime_sequence desc limit 1;
  if v_run.id is null or (p_new_attempt and v_run.finished_at is not null) then
    insert into public.assessment_runs(user_id,assessment_system_id,assessment_section_id,simulation_set_id,deadline_at,timed)
    values(auth.uid(),v_set.assessment_system_id,v_section.id,v_set.id,now()+make_interval(mins=>v_section.duration_minutes),true)
    returning * into v_run;
  end if;
  return jsonb_build_object('id',v_run.id,'assessment_section_id',v_run.assessment_section_id,
    'simulation_set_id',v_run.simulation_set_id,'started_at',v_run.started_at,'finished_at',v_run.finished_at,
    'deadline_at',v_run.deadline_at,'percentage_score',v_run.percentage_score,'timed',v_run.timed);
end $$;
revoke all on function public.start_simulation_section(text,text,boolean) from public,anon;
grant execute on function public.start_simulation_section(text,text,boolean) to authenticated,service_role;

create or replace function public.dm_task_run(p_task_code text,p_create boolean)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_set text; v_section text; v_id uuid;
begin
  perform public.dm_assert_member();
  select ss.code,sec.code into v_set,v_section from public.simulation_tasks st
    join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
    join public.assessment_sections sec on sec.id=st.assessment_section_id where st.task_code=p_task_code;
  if v_set is null then raise exception 'unknown task' using errcode='22023'; end if;
  if p_create then return (public.start_simulation_section(v_set,v_section,false)->>'id')::uuid; end if;
  select ar.id into v_id from public.assessment_runs ar
    join public.simulation_sets ss on ss.id=ar.simulation_set_id
    join public.assessment_sections sec on sec.id=ar.assessment_section_id
    where ar.user_id=auth.uid() and ss.code=v_set and sec.code=v_section
    order by ar.runtime_sequence desc limit 1;
  return v_id;
end $$;
revoke all on function public.dm_task_run(text,boolean) from public,anon,authenticated;

create or replace function public.dm_finish_completed_run(p_run_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_run public.assessment_runs; v_total integer; v_correct integer; v_closed integer; v_percent numeric; v_pass numeric;
begin
  select * into v_run from public.assessment_runs where id=p_run_id and user_id=auth.uid() for update;
  if v_run.id is null then raise exception 'run unavailable' using errcode='42501'; end if;
  select count(*),count(*) filter(where sec.secret_payload ? 'answer') into v_total,v_closed
    from public.simulation_tasks st join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
    where st.simulation_set_id=v_run.simulation_set_id and st.assessment_section_id=v_run.assessment_section_id;
  if (select count(*) from public.simulation_attempts where assessment_run_id=v_run.id and user_id=auth.uid() and submitted_at is not null)<v_total then return; end if;
  select count(*) into v_correct from public.simulation_attempts where assessment_run_id=v_run.id and is_correct;
  v_percent:=case when v_closed>0 then round(v_correct::numeric/v_closed*100,2) else null end;
  select passing_score_percent into v_pass from public.assessment_sections where id=v_run.assessment_section_id;
  update public.assessment_runs set finished_at=coalesce(finished_at,now()),percentage_score=v_percent,
    raw_score=case when v_closed>0 then v_correct else null end,
    passed=case when v_percent is not null and v_pass is not null then v_percent>=v_pass else null end
    where id=v_run.id;
end $$;
revoke all on function public.dm_finish_completed_run(uuid) from public,anon,authenticated;

create or replace function public.submit_simulation_choice_for_run(p_task_code text,p_selected_answer text,p_run_id uuid)
returns table(attempt_id uuid,accepted boolean) language plpgsql security definer set search_path=public as $$
declare v_task public.simulation_tasks; v_run public.assessment_runs; v_secret jsonb; v_attempt uuid; v_order integer; v_choice text;
begin
  perform public.dm_assert_member();
  select * into v_run from public.assessment_runs where id=p_run_id and user_id=auth.uid() for update;
  select st.* into v_task from public.simulation_tasks st join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
    where st.task_code=p_task_code and st.simulation_set_id=v_run.simulation_set_id and st.assessment_section_id=v_run.assessment_section_id;
  if v_run.id is null or v_task.id is null then raise exception 'run/task unavailable' using errcode='42501'; end if;
  select id into v_attempt from public.simulation_attempts where assessment_run_id=v_run.id and simulation_task_id=v_task.id;
  if v_attempt is not null then return query select v_attempt,true; return; end if;
  if v_run.finished_at is not null or v_run.deadline_at<now() then raise exception 'section ended' using errcode='42501'; end if;
  select secret_payload into v_secret from public.simulation_task_secrets where simulation_task_id=v_task.id;
  if not (v_secret ? 'answer') then raise exception 'not closed choice' using errcode='22023'; end if;
  v_choice:=upper(trim(p_selected_answer));
  if v_choice !~ '^[A-Z]$' or ascii(v_choice)-64 not between 1 and jsonb_array_length(v_task.public_payload->'options')
    then raise exception 'invalid option' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_task.id::text,0));
  select coalesce(max(attempt_no),0)+1 into v_order from public.simulation_attempts where user_id=auth.uid() and simulation_task_id=v_task.id;
  insert into public.simulation_attempts(user_id,simulation_task_id,assessment_run_id,attempt_no,response_json,is_correct,submitted_at)
    values(auth.uid(),v_task.id,v_run.id,v_order,jsonb_build_object('selected_answer',v_choice),v_choice=upper(trim(v_secret->>'answer')),now()) returning id into v_attempt;
  perform public.dm_finish_completed_run(v_run.id);
  return query select v_attempt,true;
end $$;
revoke all on function public.submit_simulation_choice_for_run(text,text,uuid) from public,anon;
grant execute on function public.submit_simulation_choice_for_run(text,text,uuid) to authenticated,service_role;

create or replace function public.submit_simulation_choice(p_task_code text,p_selected_answer text)
returns table(attempt_id uuid,accepted boolean) language plpgsql security definer set search_path=public as $$
begin return query select * from public.submit_simulation_choice_for_run(p_task_code,p_selected_answer,public.dm_task_run(p_task_code,true)); end $$;

create or replace function public.submit_simulation_open_response_for_run(p_task_code text,p_response_text text,p_run_id uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_task public.simulation_tasks; v_run public.assessment_runs; v_secret jsonb; v_attempt uuid; v_order integer;
begin
  perform public.dm_assert_member();
  if length(trim(p_response_text))<3 or length(p_response_text)>16000 then raise exception 'invalid response length' using errcode='22023'; end if;
  select * into v_run from public.assessment_runs where id=p_run_id and user_id=auth.uid() for update;
  select st.* into v_task from public.simulation_tasks st join public.simulation_sets ss on ss.id=st.simulation_set_id and ss.is_published
    where st.task_code=p_task_code and st.simulation_set_id=v_run.simulation_set_id and st.assessment_section_id=v_run.assessment_section_id;
  if v_run.id is null or v_task.id is null then raise exception 'run/task unavailable' using errcode='42501'; end if;
  select id into v_attempt from public.simulation_attempts where assessment_run_id=v_run.id and simulation_task_id=v_task.id;
  if v_attempt is not null then return v_attempt; end if;
  if v_run.finished_at is not null or v_run.deadline_at<now() then raise exception 'section ended' using errcode='42501'; end if;
  select secret_payload into v_secret from public.simulation_task_secrets where simulation_task_id=v_task.id;
  if v_secret ? 'answer' then raise exception 'closed-choice requires choice RPC' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_task.id::text,0));
  select coalesce(max(attempt_no),0)+1 into v_order from public.simulation_attempts where user_id=auth.uid() and simulation_task_id=v_task.id;
  insert into public.simulation_attempts(user_id,simulation_task_id,assessment_run_id,attempt_no,response_text,response_json,submitted_at)
    values(auth.uid(),v_task.id,v_run.id,v_order,trim(p_response_text),'{}',now()) returning id into v_attempt;
  perform public.dm_finish_completed_run(v_run.id);
  return v_attempt;
end $$;
revoke all on function public.submit_simulation_open_response_for_run(text,text,uuid) from public,anon;
grant execute on function public.submit_simulation_open_response_for_run(text,text,uuid) to authenticated,service_role;

create or replace function public.submit_simulation_open_response(p_task_code text,p_response_text text default null,p_response_json jsonb default null)
returns uuid language plpgsql security definer set search_path=public as $$
begin
  return public.submit_simulation_open_response_for_run(p_task_code,p_response_text,public.dm_task_run(p_task_code,true));
end $$;

create or replace function public.finish_simulation_section(p_run_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_run public.assessment_runs; v_task record; v_order integer;
begin
  perform public.dm_assert_member();
  select * into v_run from public.assessment_runs where id=p_run_id and user_id=auth.uid() for update;
  if v_run.id is null then raise exception 'run unavailable' using errcode='42501'; end if;
  if v_run.finished_at is null then
    for v_task in select st.id,sec.secret_payload ? 'answer' as closed from public.simulation_tasks st
      join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
      where st.simulation_set_id=v_run.simulation_set_id and st.assessment_section_id=v_run.assessment_section_id
      and not exists(select 1 from public.simulation_attempts a where a.assessment_run_id=v_run.id and a.simulation_task_id=st.id)
    loop
      perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||v_task.id::text,0));
      select coalesce(max(attempt_no),0)+1 into v_order from public.simulation_attempts where user_id=auth.uid() and simulation_task_id=v_task.id;
      insert into public.simulation_attempts(user_id,simulation_task_id,assessment_run_id,attempt_no,response_json,is_correct,submitted_at)
      values(auth.uid(),v_task.id,v_run.id,v_order,'{"unanswered":true}',case when v_task.closed then false else null end,now());
    end loop;
    perform public.dm_finish_completed_run(v_run.id);
  end if;
  return jsonb_build_object('finished',true,'runId',v_run.id);
end $$;
revoke all on function public.finish_simulation_section(uuid) from public,anon;
grant execute on function public.finish_simulation_section(uuid) to authenticated,service_role;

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
  if not exists(select 1 from public.simulation_attempts where user_id=auth.uid() and assessment_run_id=v_run.id and simulation_task_id=v_task.id and submitted_at is not null) then
    raise exception 'submit task first' using errcode='42501';
  end if;
  return v_secret;
end $$;
revoke all on function public.get_simulation_review_for_run(text,uuid) from public,anon;
grant execute on function public.get_simulation_review_for_run(text,uuid) to authenticated,service_role;

create or replace function public.get_simulation_review(p_task_code text)
returns jsonb language plpgsql security definer set search_path=public as $$
begin return public.get_simulation_review_for_run(p_task_code,public.dm_task_run(p_task_code,false)); end $$;

create or replace function public.get_simulation_section_result(p_set_code text,p_section_code text)
returns table(total_closed integer,submitted_closed integer,correct_count integer,complete boolean,percent numeric)
language plpgsql security definer set search_path=public as $$
declare v_run public.assessment_runs; v_set uuid; v_section uuid; v_total integer; v_submitted integer; v_correct integer;
begin
  perform public.dm_assert_member();
  select ss.id,sec.id into v_set,v_section from public.simulation_sets ss
    join public.assessment_sections sec on sec.assessment_system_id=ss.assessment_system_id
    where ss.code=p_set_code and sec.code=p_section_code and ss.is_published;
  if v_set is null then raise exception 'unknown section' using errcode='22023'; end if;
  select * into v_run from public.assessment_runs where user_id=auth.uid() and simulation_set_id=v_set and assessment_section_id=v_section order by runtime_sequence desc limit 1;
  select count(*) into v_total from public.simulation_tasks st join public.simulation_task_secrets sec on sec.simulation_task_id=st.id
    where st.simulation_set_id=v_set and st.assessment_section_id=v_section and sec.secret_payload ? 'answer';
  select count(*),count(*) filter(where a.is_correct) into v_submitted,v_correct
    from public.simulation_attempts a join public.simulation_task_secrets sec on sec.simulation_task_id=a.simulation_task_id
    where a.user_id=auth.uid() and a.assessment_run_id=v_run.id and a.submitted_at is not null and sec.secret_payload ? 'answer';
  return query select v_total,v_submitted,
    case when v_run.finished_at is not null then v_correct else null end,
    v_run.finished_at is not null,
    case when v_run.finished_at is not null then v_run.percentage_score else null end;
end $$;

create or replace function public.get_simulation_feedback(p_run_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
begin
  perform public.dm_assert_member();
  if not exists(select 1 from public.assessment_runs where id=p_run_id and user_id=auth.uid() and finished_at is not null) then
    raise exception 'complete own section first' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('taskCode',st.task_code,'status',a.grading_status,'feedback',a.grading_feedback,'provider',a.model_provider,'model',a.model_name,'score',a.score))
    from public.simulation_attempts a join public.simulation_tasks st on st.id=a.simulation_task_id
    where a.user_id=auth.uid() and a.assessment_run_id=p_run_id),'[]');
end $$;
revoke all on function public.get_simulation_feedback(uuid) from public,anon;
grant execute on function public.get_simulation_feedback(uuid) to authenticated,service_role;

commit;
