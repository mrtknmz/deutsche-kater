-- Source-bound chat ledger. Does not activate R19 or delete history.
begin;
alter table public.tutor_threads add column material_edition_id uuid references public.material_editions(id) on delete cascade;
alter table public.tutor_messages add column material_edition_id uuid references public.material_editions(id) on delete cascade;
create index r19_tutor_threads_edition on public.tutor_threads(material_edition_id);
create index r19_tutor_messages_edition on public.tutor_messages(material_edition_id);

create function r19_private.guard_tutor_source()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_edition uuid; v_thread public.tutor_threads; v_ref jsonb;
begin
  select id into v_edition from public.material_editions where is_active;
  if v_edition is null and new.material_edition_id is null then return new; end if;
  if v_edition is null or new.material_edition_id is distinct from v_edition then
    raise exception 'R19_STALE_CONVERSATION' using errcode='55000'; end if;
  if tg_table_name='tutor_messages' then
    select * into v_thread from public.tutor_threads where id=new.thread_id;
    if v_thread.user_id is distinct from new.user_id or v_thread.material_edition_id is distinct from v_edition or v_thread.archived_at is not null then
      raise exception 'R19_THREAD_DENIED' using errcode='42501'; end if;
    if new.role not in ('user','assistant') or new.message_json->>'edition_id' is distinct from v_edition::text
      or new.message_json->>'mode' is distinct from 'chat' or jsonb_typeof(new.message_json->'source_refs') is distinct from 'array'
      or jsonb_array_length(new.message_json->'source_refs')>30 then
      raise exception 'R19_CONVERSATION_SOURCE_REQUIRED' using errcode='22023'; end if;
    if new.message_json->>'focus_topic_code' is not null and not exists(select 1 from public.material_topics t
      where t.topic_code=new.message_json->>'focus_topic_code' and t.edition_id=v_edition) then
      raise exception 'R19_CONVERSATION_SOURCE_MISMATCH' using errcode='22023'; end if;
    for v_ref in select value from jsonb_array_elements(new.message_json->'source_refs') loop
      if not exists(select 1 from public.material_nodes n join public.material_topics t on t.id=n.topic_id
        where n.edition_id=v_edition and n.source_id=v_ref->>'node_id' and t.topic_code=v_ref->>'topic_code') then
        raise exception 'R19_CONVERSATION_SOURCE_MISMATCH' using errcode='22023'; end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function r19_private.guard_tutor_source() from public,anon,authenticated;
grant execute on function r19_private.guard_tutor_source() to service_role;
create trigger r19_thread_source before insert or update on public.tutor_threads for each row execute function r19_private.guard_tutor_source();
create trigger r19_message_source before insert or update on public.tutor_messages for each row execute function r19_private.guard_tutor_source();

create function public.r19_begin_tutor_turn(p_user_id uuid,p_edition_id uuid,p_thread_id uuid,p_request_id uuid,p_message text,p_topic_code text,p_source_refs jsonb)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_thread uuid; v_old public.tutor_messages;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  if p_edition_id is null or not exists(select 1 from public.material_editions where id=p_edition_id and is_active) then
    raise exception 'R19_STALE_CONVERSATION' using errcode='55000'; end if;
  if p_request_id is null or p_message is null or length(trim(p_message)) not between 1 and 6000
    or jsonb_typeof(p_source_refs) is distinct from 'array' or jsonb_array_length(p_source_refs)>30 then
    raise exception 'R19_INVALID_TUTOR_TURN' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_request_id::text,0));
  select * into v_old from public.tutor_messages where user_id=p_user_id and request_id=p_request_id and role='user';
  if v_old.id is not null then
    if v_old.message_text is distinct from p_message or v_old.material_edition_id is distinct from p_edition_id
      or v_old.message_json->>'request_topic_code' is distinct from p_topic_code
      or (p_thread_id is not null and v_old.thread_id<>p_thread_id) then
      raise exception 'R19_REQUEST_MISMATCH' using errcode='22023'; end if;
    return v_old.thread_id;
  end if;
  if p_thread_id is not null then
    select id into v_thread from public.tutor_threads where id=p_thread_id and user_id=p_user_id and material_edition_id=p_edition_id and archived_at is null;
    if v_thread is null then raise exception 'R19_THREAD_DENIED' using errcode='42501'; end if;
  else
    insert into public.tutor_threads(user_id,title,material_edition_id) values(p_user_id,'Birlikte Almanca',p_edition_id) returning id into v_thread;
  end if;
  insert into public.tutor_messages(thread_id,user_id,role,message_text,message_json,request_id,material_edition_id)
    values(v_thread,p_user_id,'user',p_message,jsonb_build_object('mode','chat','edition_id',p_edition_id,
      'request_topic_code',p_topic_code,'focus_topic_code',coalesce(p_topic_code,p_source_refs->0->>'topic_code'),'source_refs',p_source_refs),p_request_id,p_edition_id);
  update public.tutor_threads set updated_at=now() where id=v_thread;
  return v_thread;
end;
$$;
revoke all on function public.r19_begin_tutor_turn(uuid,uuid,uuid,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.r19_begin_tutor_turn(uuid,uuid,uuid,uuid,text,text,jsonb) to service_role;

create function public.r19_finish_tutor_turn(p_user_id uuid,p_edition_id uuid,p_thread_id uuid,p_request_id uuid,p_message text,p_source_refs jsonb,p_provider text,p_model text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_user public.tutor_messages; v_answer public.tutor_messages;
begin
  perform public.dm_assert_trusted_member(p_user_id);
  if p_edition_id is null or not exists(select 1 from public.material_editions where id=p_edition_id and is_active) then
    raise exception 'R19_STALE_CONVERSATION' using errcode='55000'; end if;
  if p_message is null or length(trim(p_message)) not between 1 and 16000 then raise exception 'R19_INVALID_TUTOR_ANSWER' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_request_id::text,0));
  select * into v_user from public.tutor_messages where user_id=p_user_id and thread_id=p_thread_id and request_id=p_request_id and role='user' and material_edition_id=p_edition_id;
  if v_user.id is null then raise exception 'R19_THREAD_DENIED' using errcode='42501'; end if;
  insert into public.tutor_messages(thread_id,user_id,role,message_text,message_json,request_id,material_edition_id,model_provider,model_name)
    values(p_thread_id,p_user_id,'assistant',p_message,jsonb_build_object('mode','chat','edition_id',p_edition_id,'focus_topic_code',v_user.message_json->>'focus_topic_code','source_refs',p_source_refs),p_request_id,p_edition_id,p_provider,p_model)
    on conflict(user_id,request_id,role) do nothing;
  select * into v_answer from public.tutor_messages where user_id=p_user_id and request_id=p_request_id and role='assistant';
  update public.tutor_threads set updated_at=now() where id=p_thread_id and user_id=p_user_id;
  return jsonb_build_object('text',v_answer.message_text,'message_json',v_answer.message_json);
end;
$$;
revoke all on function public.r19_finish_tutor_turn(uuid,uuid,uuid,uuid,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.r19_finish_tutor_turn(uuid,uuid,uuid,uuid,text,jsonb,text,text) to service_role;
revoke all on function public.begin_tutor_turn(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;

alter policy tutor_threads_own_all on public.tutor_threads using (
  (select public.is_private_app_member()) and user_id=(select auth.uid()) and (
    (material_edition_id is null and not exists(select 1 from public.material_editions where is_active))
    or exists(select 1 from public.material_editions e where e.id=material_edition_id and e.is_active)));
alter policy tutor_messages_own_all on public.tutor_messages using (
  (select public.is_private_app_member()) and user_id=(select auth.uid()) and (
    (material_edition_id is null and not exists(select 1 from public.material_editions where is_active))
    or exists(select 1 from public.material_editions e where e.id=material_edition_id and e.is_active)));
commit;
