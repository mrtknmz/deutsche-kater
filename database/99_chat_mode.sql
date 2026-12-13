-- Chat Mode keeps the existing tutor persistence path while allowing a
-- separate, general conversation mode. Curriculum and learner-state writes
-- remain owned by the deterministic runtime.
begin;
create or replace function public.begin_tutor_turn(p_user_id uuid,p_thread_id uuid,p_request_id uuid,p_message text,p_mode text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_thread uuid; v_message text; v_mode text;
begin
 perform public.dm_assert_trusted_member(p_user_id);
 if p_request_id is null or length(trim(p_message)) not between 1 and 6000 or p_mode not in ('learn','exam','chat') then raise exception 'invalid tutor turn' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_request_id::text,0));
 select thread_id,message_text,message_json->>'mode' into v_thread,v_message,v_mode from public.tutor_messages where user_id=p_user_id and request_id=p_request_id and role='user';
 if v_thread is not null then
  if v_message<>p_message or coalesce(v_mode,'')<>p_mode then raise exception 'request mismatch' using errcode='22023'; end if;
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
commit;
