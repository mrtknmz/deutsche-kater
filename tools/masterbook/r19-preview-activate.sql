-- Preview ivhuyfuzatwaptukcuck only. No history/corpus deletion or Production mutation.
begin;
set local statement_timeout='30s';
select pg_advisory_xact_lock(hashtextextended('45c52e21-1a5e-5055-b1e5-2d3035261c68/preview-activate',0));
do $guard$ begin
 if not exists(select 1 from public.material_editions where id='45c52e21-1a5e-5055-b1e5-2d3035261c68'
   and corpus_sha256='279d3893121eb9c5ded3ca7ee7a67538780fa4ac40996bd9bc552d3f9392cb91'
   and objectives_sha256='6e48ae349e9dbf8f619b9b9546727fda643c6e5f439621ebcce88a3196098146')
   or exists(select 1 from public.material_editions where is_active and id<>'45c52e21-1a5e-5055-b1e5-2d3035261c68')
   or (select count(*) from public.material_topics where edition_id='45c52e21-1a5e-5055-b1e5-2d3035261c68')<>183
   or (select count(*) from public.material_nodes where edition_id='45c52e21-1a5e-5055-b1e5-2d3035261c68')<>2337
   or (select count(*) from public.material_diagrams where edition_id='45c52e21-1a5e-5055-b1e5-2d3035261c68')<>6
   or (select count(*) from public.learning_objectives where material_edition_id='45c52e21-1a5e-5055-b1e5-2d3035261c68')<>404
   or (select count(*) from public.exercises where material_edition_id='45c52e21-1a5e-5055-b1e5-2d3035261c68' and is_published)<>446
   or to_regprocedure('public.r19_save_daily_plan(uuid,date,integer,jsonb,text)') is null
 then raise exception 'PREVIEW_R19_ACTIVATION_INCOMPLETE';end if;
end $guard$;
create temporary table r19_preview_preferences on commit drop as select user_id,
 to_jsonb(p)-array['curriculum_id','current_goal','exam_target_date','fsp_region','updated_at']::text[] as compatible from public.study_preferences p;
create temporary table r19_preview_counts on commit drop as select
 (select count(*) from public.exercise_attempts) as attempts,
 (select count(*) from public.user_objective_state) as states,
 (select count(*) from public.daily_study_plans) as plans,
 (select count(*) from public.private_app_members) as memberships;
update public.curricula set is_active=(id='a1eeff47-0d7a-506a-99c0-4f51edd44b57');
update public.learning_objectives set is_active=(material_edition_id is not distinct from '45c52e21-1a5e-5055-b1e5-2d3035261c68'::uuid);
update public.material_editions set is_active=true,activated_at=coalesce(activated_at,now()) where id='45c52e21-1a5e-5055-b1e5-2d3035261c68';
update public.study_preferences set curriculum_id='a1eeff47-0d7a-506a-99c0-4f51edd44b57',current_goal='R19',exam_target_date=null,fsp_region='NONE',updated_at=now();
insert into public.study_preferences(user_id,curriculum_id,current_goal,fsp_region)
 select user_id,'a1eeff47-0d7a-506a-99c0-4f51edd44b57','R19','NONE' from public.private_app_members where is_active on conflict(user_id) do nothing;
do $verify$ begin
 if exists(select 1 from pg_temp.r19_preview_preferences b left join public.study_preferences p using(user_id)
   where p.user_id is null or to_jsonb(p)-array['curriculum_id','current_goal','exam_target_date','fsp_region','updated_at']::text[] is distinct from b.compatible)
   or not exists(select 1 from pg_temp.r19_preview_counts b where
    b.attempts=(select count(*) from public.exercise_attempts) and b.states=(select count(*) from public.user_objective_state)
    and b.plans=(select count(*) from public.daily_study_plans) and b.memberships=(select count(*) from public.private_app_members))
 then raise exception 'PREVIEW_R19_ACTIVATION_CHANGED_LEARNER_DATA';end if;
end $verify$;
select jsonb_build_object('status','PREVIEW_ACTIVE_NO_CLEAN_CUTOVER','edition_id','45c52e21-1a5e-5055-b1e5-2d3035261c68',
 'active_editions',(select count(*) from public.material_editions where is_active),
 'topics',183,'goals',404,'activities',446,'compatible_preferences_preserved',true,'learner_history_unchanged',true,
 'history_or_corpus_deleted',false,'production_changed',false) as preview_activation_proof;
commit;
