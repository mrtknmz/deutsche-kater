\set ON_ERROR_STOP on
create or replace function pg_temp.dm_assert(ok boolean,msg text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception '%',msg;end if;end$$;
create or replace function pg_temp.dm_denied(statement text) returns boolean language plpgsql as $$begin execute statement;return false;exception when insufficient_privilege then return true;end$$;
begin;
create temp table dm_app_ctx(mert uuid,kardelen uuid,run_id uuid,old_run uuid,task_code text,empty_task_code text,locked_code text,production_code text,production_attempt bigint);
insert into dm_app_ctx(mert,kardelen) values(:'mert_uuid'::uuid,:'kardelen_uuid'::uuid);
grant select,update on dm_app_ctx to authenticated,service_role;
set local role authenticated;
select set_config('request.jwt.claim.sub',:'mert_uuid',true);
select pg_temp.dm_assert(jsonb_array_length(public.get_curriculum_overview())=310,'catalog does not expose all 310 objectives');
update dm_app_ctx set locked_code=(select c.topic_code from public.objective_catalog c cross join lateral public.get_objective_eligibility(c.topic_code) e where e.unlock_state='LOCKED' limit 1);
select pg_temp.dm_assert((select locked_code is not null from dm_app_ctx),'test requires a never-opened locked objective');
select pg_temp.dm_assert(jsonb_array_length(public.get_objective_bundle((select locked_code from dm_app_ctx))->'content')=0,'locked bundle contains lesson content');
select pg_temp.dm_assert(jsonb_array_length(public.get_objective_bundle((select locked_code from dm_app_ctx))->'exercises')=0,'locked bundle contains exercises');
select pg_temp.dm_assert(pg_temp.dm_denied('select structured_body from public.content_items limit 1'),'authenticated client can read raw content payload');
select pg_temp.dm_assert(
  pg_temp.dm_denied('select public.get_mastery_protected_review(''FSP-AUS-002'')'),
  'mastery protected review released before a graded submission'
);
select pg_temp.dm_assert(pg_temp.dm_denied('select is_correct from public.simulation_attempts'),'simulation correctness is directly selectable');
select pg_temp.dm_assert(pg_temp.dm_denied('select grading_feedback from public.simulation_attempts'),'simulation grading feedback is directly selectable');
select pg_temp.dm_assert(pg_temp.dm_denied('select * from public.simulation_task_secrets'),'simulation secrets are readable');
select pg_temp.dm_assert(pg_temp.dm_denied('select public.save_daily_plan(auth.uid(),current_date,180,''[]''::jsonb)'),'authenticated client can create authoritative plans');
select pg_temp.dm_assert(pg_temp.dm_denied('insert into public.tutor_messages(thread_id,user_id,role,message_text) values(gen_random_uuid(),auth.uid(),''assistant'',''forged'')'),'client can author trusted assistant memory');

update dm_app_ctx set run_id=(public.start_simulation_section('GOE-FULL-01','LESEN',false)->>'id')::uuid;
select public.finish_simulation_section((select run_id from dm_app_ctx));
update dm_app_ctx set old_run=run_id,run_id=(public.start_simulation_section('GOE-FULL-01','LESEN',true)->>'id')::uuid;
update dm_app_ctx set task_code=(select st.task_code from public.simulation_tasks st join public.assessment_runs r on r.simulation_set_id=st.simulation_set_id and r.assessment_section_id=st.assessment_section_id where r.id=dm_app_ctx.run_id order by st.task_order limit 1);
select pg_temp.dm_assert((select run_id<>old_run from dm_app_ctx),'new attempt reused completed run');
select pg_temp.dm_assert(pg_temp.dm_denied(format('select public.get_simulation_review_for_run(%L,%L::uuid)',task_code,run_id)),'old completion released new-run review') from dm_app_ctx;
select public.submit_simulation_choice_for_run(task_code,'A',run_id) from dm_app_ctx;
select pg_temp.dm_assert((select correct_count is null and percent is null and not complete from public.get_simulation_section_result('GOE-FULL-01','LESEN')),'partial result leaks correctness');
select pg_temp.dm_assert(pg_temp.dm_denied(format('select public.get_simulation_review_for_run(%L,%L::uuid)',task_code,run_id)),'one answer released section review') from dm_app_ctx;
select public.finish_simulation_section((select run_id from dm_app_ctx));
select pg_temp.dm_assert(public.get_simulation_review_for_run(task_code,run_id) is not null,'complete own section cannot review') from dm_app_ctx;
select set_config('request.jwt.claim.sub',:'kardelen_uuid',true);
select pg_temp.dm_assert(pg_temp.dm_denied(format('select public.get_simulation_review_for_run(%L,%L::uuid)',task_code,run_id)),'cross-user review allowed') from dm_app_ctx;
select pg_temp.dm_assert(pg_temp.dm_denied(format('select public.finish_simulation_section(%L::uuid)',run_id)),'cross-user finish allowed') from dm_app_ctx;
select set_config('request.jwt.claim.sub',:'mert_uuid',true);

update dm_app_ctx set run_id=(public.start_simulation_section('GOE-FULL-01','HOEREN',false)->>'id')::uuid;
select public.finish_simulation_section((select run_id from dm_app_ctx));
update dm_app_ctx set run_id=(public.start_simulation_section('GOE-FULL-01','HOEREN',true)->>'id')::uuid;
update dm_app_ctx set task_code=(select st.task_code from public.simulation_tasks st join public.assessment_runs r on r.simulation_set_id=st.simulation_set_id and r.assessment_section_id=st.assessment_section_id where r.id=dm_app_ctx.run_id order by st.task_order limit 1);
select public.submit_simulation_choice_for_run(task_code,'A',run_id) from dm_app_ctx;
select pg_temp.dm_assert(pg_temp.dm_denied(format('select public.get_simulation_review_for_run(%L,%L::uuid)',task_code,run_id)),'one Horen answer released transcript') from dm_app_ctx;
select public.finish_simulation_section((select run_id from dm_app_ctx));
select pg_temp.dm_assert(public.get_simulation_review_for_run(task_code,run_id) is not null,'completed Horen review unavailable') from dm_app_ctx;

-- Finished unanswered open tasks are deterministic zero/no-evidence. They may
-- complete section scoring, but they never satisfy the FSP review gate.
update dm_app_ctx set run_id=(public.start_simulation_section('FSP-FULL-01','ARZT_PATIENT',true)->>'id')::uuid;
update dm_app_ctx set task_code=(select st.task_code from public.simulation_tasks st join public.assessment_runs r on r.simulation_set_id=st.simulation_set_id and r.assessment_section_id=st.assessment_section_id where r.id=dm_app_ctx.run_id order by st.task_order limit 1),
  empty_task_code=(select st.task_code from public.simulation_tasks st join public.assessment_runs r on r.simulation_set_id=st.simulation_set_id and r.assessment_section_id=st.assessment_section_id where r.id=dm_app_ctx.run_id order by st.task_order offset 1 limit 1);
select public.submit_simulation_open_response_for_run(task_code,'Synthetischer Patient berichtet über Brustschmerzen.',run_id) from dm_app_ctx;
select public.finish_simulation_section((select run_id from dm_app_ctx));
select pg_temp.dm_assert((select pg_temp.dm_denied(format('select public.get_simulation_review_for_run(%L,%L::uuid)',empty_task_code,run_id)) from dm_app_ctx),'empty FSP task released patient-card review') from dm_app_ctx;

-- Claim fencing: a reclaimed owner can commit, while the stale owner cannot
-- commit or clear the newer owner claim. Final replay returns the stored grade.
set local role service_role;
update public.simulation_attempts set grading_status='grading',grading_claimed_at=now()-interval '3 minutes',grading_claim_token='11111111-1111-4111-8111-111111111111'::uuid
where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx));
update public.simulation_attempts set grading_status='failed'
where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx))
  and grading_status='grading' and grading_claim_token='22222222-2222-4222-8222-222222222222'::uuid;
select pg_temp.dm_assert((select grading_status='grading' and grading_claim_token='11111111-1111-4111-8111-111111111111'::uuid from public.simulation_attempts where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx))),'stale cleanup changed the active owner claim');
update public.simulation_attempts set grading_status='grading',grading_claimed_at=now(),grading_claim_token='22222222-2222-4222-8222-222222222222'::uuid
where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx));
do $$
begin
  begin
    perform public.apply_simulation_grade((select mert from dm_app_ctx),(select id from public.simulation_attempts where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx))),0.7,'{}'::jsonb,'stale','model','11111111-1111-4111-8111-111111111111'::uuid);
    raise exception 'stale claim was accepted';
  exception when sqlstate '40001' then null;
  end;
end $$;
select pg_temp.dm_assert((select grading_status='grading' and grading_claim_token='22222222-2222-4222-8222-222222222222'::uuid from public.simulation_attempts where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx))),'stale commit or cleanup changed the newer claim');
select pg_temp.dm_assert((public.apply_simulation_grade((select mert from dm_app_ctx),(select id from public.simulation_attempts where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx))),0.7,'{"overallResult":"strong"}'::jsonb,'fresh','model','22222222-2222-4222-8222-222222222222'::uuid)->>'applied')='true','fresh owner could not commit grade');
select pg_temp.dm_assert((public.apply_simulation_grade((select mert from dm_app_ctx),(select id from public.simulation_attempts where assessment_run_id=(select run_id from dm_app_ctx) and simulation_task_id=(select id from public.simulation_tasks where task_code=(select task_code from dm_app_ctx))),0.1,'{"overallResult":"retry"}'::jsonb,'stale','other-model','11111111-1111-4111-8111-111111111111'::uuid)->>'duplicate')='true','final grade replay did not return stored result');
select pg_temp.dm_assert((select percentage_score is not null from public.assessment_runs where id=(select run_id from dm_app_ctx)),'finished unanswered tasks prevented deterministic section score');

update dm_app_ctx set production_code=(select c.topic_code from public.objective_catalog c cross join lateral public.get_objective_eligibility(c.topic_code) e where e.unlock_state<>'LOCKED' order by c.topic_code limit 1);
update dm_app_ctx set production_attempt=public.record_production_submission((select mert from dm_app_ctx),production_code,'Hallo Welt'::text,2::smallint,gen_random_uuid(),null::bigint);
update public.exercise_attempts set grading_status='grading',grading_claimed_at=now()-interval '3 minutes',grading_claim_token='33333333-3333-4333-8333-333333333333'::uuid where id=(select production_attempt from dm_app_ctx);
update public.exercise_attempts set grading_status='failed' where id=(select production_attempt from dm_app_ctx) and grading_status='grading' and grading_claim_token='44444444-4444-4444-8444-444444444444'::uuid;
update public.exercise_attempts set grading_status='grading',grading_claimed_at=now(),grading_claim_token='44444444-4444-4444-8444-444444444444'::uuid where id=(select production_attempt from dm_app_ctx);
do $$
begin
  begin
    perform public.apply_learning_result((select mert from dm_app_ctx),(select production_attempt from dm_app_ctx),null,'{}'::jsonb,false,'[]'::jsonb,'{}'::jsonb,'stale','model','33333333-3333-4333-8333-333333333333'::uuid);
    raise exception 'stale production claim was accepted';
  exception when sqlstate '40001' then null;
  end;
end $$;
select pg_temp.dm_assert((select grading_status='grading' and grading_claim_token='44444444-4444-4444-8444-444444444444'::uuid from public.exercise_attempts where id=(select production_attempt from dm_app_ctx)),'stale production commit or cleanup changed the newer claim');

-- Focused content-boundary RPC checks: only an own, graded, state-applied
-- mastery attempt releases the protected post-submission model fields.
set local role service_role;
insert into public.exercise_attempts(
  user_id,exercise_id,attempt_no,response_text,confidence,submitted_at,
  grading_status,grading_feedback,state_applied_at
)
select (select mert from dm_app_ctx),e.id,990001,'synthetic mastery test',2,now(),
  'graded','{}'::jsonb,now()
from public.exercises e where e.code='FSP-AUS-002__MASTERY';
set local role authenticated;
select set_config('request.jwt.claim.sub',(select mert::text from dm_app_ctx),true);
select pg_temp.dm_assert(
  (public.get_mastery_protected_review('FSP-AUS-002')->>'model_after_submission') is not null,
  'own graded mastery submission cannot retrieve its gated model review'
);
select set_config('request.jwt.claim.sub',(select kardelen::text from dm_app_ctx),true);
select pg_temp.dm_assert(
  pg_temp.dm_denied('select public.get_mastery_protected_review(''FSP-AUS-002'')'),
  'cross-user mastery review released'
);
reset role;
rollback;
select 'PASS' as status,'locked payload, correctness columns, repeat-run gates, Horen/FSP gates, fenced grading leases, deterministic unanswered scoring, cross-user runs, trusted memory/plan writes' as test;
