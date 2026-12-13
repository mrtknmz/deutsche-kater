-- Preview only: preserve all persistent data with a final rollback.
begin;
set local statement_timeout='15s';
select set_config('r19plan.owner',(select m.user_id::text from public.private_app_members m where m.is_active
  and m.handle in ('mert','kardelen','preview') and not exists(select 1 from public.daily_study_plans p where p.user_id=m.user_id
    and p.plan_date=(current_timestamp at time zone 'Europe/Istanbul')::date) order by m.handle limit 1),true);
do $$ begin if coalesce(current_setting('r19plan.owner',true),'')='' then raise exception 'An existing member without a plan today is required';end if;end $$;
update public.material_editions set is_active=true where id='45c52e21-1a5e-5055-b1e5-2d3035261c68';
update public.curricula set is_active=(id='a1eeff47-0d7a-506a-99c0-4f51edd44b57');
update public.learning_objectives set is_active=true where material_edition_id='45c52e21-1a5e-5055-b1e5-2d3035261c68';
insert into public.study_preferences(user_id,curriculum_id) values(current_setting('r19plan.owner')::uuid,'a1eeff47-0d7a-506a-99c0-4f51edd44b57')
  on conflict(user_id) do update set curriculum_id=excluded.curriculum_id;
select set_config('r19plan.goal1',(select id::text from public.learning_objectives where topic_code='R19-O-001'),true);
select set_config('r19plan.goal2',(select id::text from public.learning_objectives where topic_code='R19-O-002'),true);
select set_config('r19plan.state_before',(select count(*)::text from public.user_objective_state where user_id=current_setting('r19plan.owner')::uuid),true);
set local role service_role;
do $$ declare v_plan uuid;v_repeat uuid;v_items jsonb;v_goal uuid;
begin
  v_items:=jsonb_build_array(jsonb_build_object('id',current_setting('r19plan.goal1'),'kind','learn','minutes',20,'rationale','Kitaptan birlikte devam edebiliriz.'),
    jsonb_build_object('id',current_setting('r19plan.goal2'),'kind','grammar_production','minutes',20,'rationale','Kendi cümlelerinle deneyebilirsin.'));
  v_plan:=public.r19_save_daily_plan(current_setting('r19plan.owner')::uuid,(current_timestamp at time zone 'Europe/Istanbul')::date,60,v_items,repeat('a',64));
  v_repeat:=public.r19_save_daily_plan(current_setting('r19plan.owner')::uuid,(current_timestamp at time zone 'Europe/Istanbul')::date,60,v_items,repeat('a',64));
  if v_plan<>v_repeat then raise exception 'Daily plan replay changed identity';end if;
  perform set_config('r19plan.id',v_plan::text,true);
end $$;
reset role;
update public.daily_study_plan_items set status='completed' where plan_id=current_setting('r19plan.id')::uuid and activity_type='learn';
select set_config('r19plan.completed_id',(select id::text from public.daily_study_plan_items where plan_id=current_setting('r19plan.id')::uuid and status='completed'),true);
set local role service_role;
do $$ declare v_items jsonb;v_id uuid;
begin
  v_items:=jsonb_build_array(jsonb_build_object('id',current_setting('r19plan.goal1'),'kind','learn','minutes',10,'rationale','Kısa okuma önerisi.'),
    jsonb_build_object('id',current_setting('r19plan.goal2'),'kind','grammar_production','minutes',10,'rationale','Kısa yazılı çalışma önerisi.'));
  v_id:=public.r19_save_daily_plan(current_setting('r19plan.owner')::uuid,(current_timestamp at time zone 'Europe/Istanbul')::date,30,v_items,repeat('b',64));
  if v_id::text<>current_setting('r19plan.id') then raise exception 'Preference refresh replaced plan identity';end if;
  if not exists(select 1 from public.daily_study_plan_items where id=current_setting('r19plan.completed_id')::uuid and status='completed' and planned_minutes=20) then raise exception 'Completed work was changed';end if;
  if (select sum(planned_minutes) from public.daily_study_plan_items where plan_id=v_id)<>30 then raise exception 'New target was not respected';end if;
  if (select target_minutes from public.daily_study_plans where id=v_id)<>30 then raise exception 'Target remains stale';end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('r19plan.owner'),true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('r19plan.owner'),'role','authenticated')::text,true);
do $$ begin
  if (select count(*) from public.daily_study_plans where id=current_setting('r19plan.id')::uuid)<>1 then raise exception 'Owner cannot read plan';end if;
  begin
    perform public.r19_save_daily_plan(current_setting('r19plan.owner')::uuid,(current_timestamp at time zone 'Europe/Istanbul')::date,30,'[]',repeat('c',64));
    raise exception 'Authenticated client could overwrite plan';
  exception when insufficient_privilege then null;end;
end $$;
reset role;
do $$ begin if (select count(*)::text from public.user_objective_state where user_id=current_setting('r19plan.owner')::uuid)<>current_setting('r19plan.state_before') then raise exception 'Plan refresh changed learning state';end if;end $$;
select jsonb_build_object('scope','Preview actual member roles; synthetic plan; all changes rolled back','replay_identity',true,'pending_suggestions_refreshed',true,
  'completed_item_preserved',true,'new_target_respected',true,'owner_read',true,'authenticated_writer_denied',true,'learning_state_unchanged',true) as plan_proof;
rollback;
