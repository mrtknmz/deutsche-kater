-- Preview-only behavioral test. All synthetic turns and activation are rolled back.
begin;
set local statement_timeout='15s';
create temporary table r19_tutor_test_results(name text primary key, passed boolean) on commit drop;
grant all on r19_tutor_test_results to service_role,authenticated;
select set_config('r19test.owner',(select user_id::text from public.private_app_members where is_active and handle in ('mert','kardelen','preview') order by handle limit 1),true);
select set_config('r19test.other',(select user_id::text from public.private_app_members where is_active and handle in ('mert','kardelen','preview') and user_id::text<>current_setting('r19test.owner') order by handle limit 1),true);
select set_config('r19test.request',gen_random_uuid()::text,true);
select set_config('r19test.state_count',(select count(*)::text from public.user_objective_state),true);
do $$ begin
  if coalesce(current_setting('r19test.owner',true),'')='' or coalesce(current_setting('r19test.other',true),'')='' then
    raise exception 'Two existing Preview members required';
  end if;
  if exists(select 1 from public.material_editions where is_active) then raise exception 'Preview source must initially be inactive'; end if;
end $$;
update public.material_editions set is_active=true where id='45c52e21-1a5e-5055-b1e5-2d3035261c68';
set local role service_role;
do $$ declare v_thread uuid; v_replay uuid; v_refs jsonb:='[{"topic_code":"R19-T-001","node_id":"r19-t001-n001"}]'; v_result jsonb;
begin
  v_thread:=public.r19_begin_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',null,current_setting('r19test.request')::uuid,'Bu konuyu birlikte açabilir miyiz?','R19-T-001',v_refs);
  perform set_config('r19test.thread',v_thread::text,true);
  v_replay:=public.r19_begin_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',null,current_setting('r19test.request')::uuid,'Bu konuyu birlikte açabilir miyiz?','R19-T-001',v_refs);
  if v_replay<>v_thread then raise exception 'Replay changed thread'; end if;
  insert into r19_tutor_test_results values('begin_replay',true);
  begin
    perform public.r19_begin_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',v_thread,current_setting('r19test.request')::uuid,'Changed payload','R19-T-001',v_refs);
    raise exception 'Expected request identity mismatch';
  exception when sqlstate '22023' then insert into r19_tutor_test_results values('payload_mismatch_rejected',true); end;
  begin
    perform public.r19_begin_tutor_turn(current_setting('r19test.other')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',v_thread,gen_random_uuid(),'Another member','R19-T-001',v_refs);
    raise exception 'Expected cross-member denial';
  exception when sqlstate '42501' then insert into r19_tutor_test_results values('cross_member_thread_rejected',true); end;
  begin
    perform public.r19_begin_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',null,gen_random_uuid(),'Invalid source','R19-T-001','[{"topic_code":"R19-T-002","node_id":"r19-t001-n001"}]');
    raise exception 'Expected source mismatch';
  exception when sqlstate '22023' then insert into r19_tutor_test_results values('source_mismatch_rejected',true); end;
  v_result:=public.r19_finish_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',v_thread,current_setting('r19test.request')::uuid,'Çekimli fiil ikinci konumdadır.',v_refs,'fixture','synthetic');
  if v_result->>'text'<>'Çekimli fiil ikinci konumdadır.' then raise exception 'Stored answer mismatch'; end if;
  v_result:=public.r19_finish_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',v_thread,current_setting('r19test.request')::uuid,'Concurrent replacement',v_refs,'fixture','synthetic');
  if v_result->>'text'<>'Çekimli fiil ikinci konumdadır.' then raise exception 'First committed answer was replaced'; end if;
  insert into r19_tutor_test_results values('first_answer_preserved',true);
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('r19test.owner'),true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('r19test.owner'),'role','authenticated')::text,true);
do $$ begin
  if (select count(*) from public.tutor_messages where thread_id=current_setting('r19test.thread')::uuid)<>2 then raise exception 'Owner cannot read current turns'; end if;
  insert into r19_tutor_test_results values('owner_can_read_two_turns',true);
  begin
    perform public.r19_begin_tutor_turn(current_setting('r19test.owner')::uuid,'45c52e21-1a5e-5055-b1e5-2d3035261c68',null,gen_random_uuid(),'Browser cannot write',null,'[]');
    raise exception 'Expected authenticated writer denial';
  exception when insufficient_privilege then insert into r19_tutor_test_results values('authenticated_writer_denied',true); end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('r19test.other'),true);
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('r19test.other'),'role','authenticated')::text,true);
do $$ begin
  if (select count(*) from public.tutor_messages where thread_id=current_setting('r19test.thread')::uuid)<>0 then raise exception 'Cross-member history leak'; end if;
  insert into r19_tutor_test_results values('other_member_history_hidden',true);
end $$;
reset role;
do $$ begin
  if (select count(*) from public.user_objective_state)::text<>current_setting('r19test.state_count') then raise exception 'Conversation changed measured practice'; end if;
  insert into r19_tutor_test_results values('conversation_does_not_change_practice',true);
end $$;
select jsonb_build_object('scope','Preview real-member roles; synthetic messages; all mutations rolled back','checks',(select jsonb_object_agg(name,passed) from r19_tutor_test_results),'passed',(select count(*) from r19_tutor_test_results)) as proof;
rollback;
