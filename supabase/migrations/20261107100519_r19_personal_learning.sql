begin;

create sequence public.r19_personal_learning_revision as bigint;
revoke all on sequence public.r19_personal_learning_revision from public,anon,authenticated;
grant usage,select on sequence public.r19_personal_learning_revision to service_role;

create table public.r19_personal_learning (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  material_edition_id uuid not null references public.material_editions(id) on delete cascade,
  kind text not null check(kind in ('word','word_review','followup','followup_reply','session','workspace')),
  record_key text not null check(length(record_key) between 1 and 240),
  value jsonb check(value is null or (jsonb_typeof(value)='object' and octet_length(value::text)<=180000)),
  revision bigint not null default nextval('public.r19_personal_learning_revision'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id,material_edition_id,kind,record_key)
);
create index r19_personal_learning_edition on public.r19_personal_learning(material_edition_id);
create index r19_personal_learning_recent on public.r19_personal_learning(user_id,material_edition_id,kind,updated_at desc,record_key);
create unique index r19_personal_learning_active_session on public.r19_personal_learning(user_id,material_edition_id)
 where kind='session' and value->>'status'='active';
alter table public.r19_personal_learning enable row level security;
revoke all on public.r19_personal_learning from public,anon,authenticated;
grant select on public.r19_personal_learning to authenticated;
grant select,insert,update,delete on public.r19_personal_learning to service_role;
grant select on public.private_app_members,public.material_editions,public.material_topics,
 public.material_nodes,public.exercises,public.exercise_attempts to service_role;
create policy r19_personal_learning_read on public.r19_personal_learning for select to authenticated
using(user_id=(select auth.uid()) and (select public.is_private_app_member()) and exists(
 select 1 from public.material_editions e where e.id=material_edition_id and e.is_active
));

-- Only vetted server routes can change personal schedules, session evidence and
-- source-bound content. A null value is a tombstone: old devices cannot revive it.
create function public.r19_commit_personal_learning(p_user_id uuid,p_edition_id uuid,p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c jsonb; k text; rkey text; v jsonb; old public.r19_personal_learning;
 expected bigint; saved public.r19_personal_learning; result jsonb='[]'::jsonb;
 item jsonb; ev jsonb;
begin
 if not exists(select 1 from public.private_app_members where user_id=p_user_id and is_active)
 then raise exception 'MEMBER_REQUIRED' using errcode='42501'; end if;
 if not exists(select 1 from public.material_editions where id=p_edition_id and is_active)
 then raise exception 'MATERIAL_CHANGED' using errcode='55000'; end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 24
 then raise exception 'INVALID_CHANGE_SET' using errcode='22023'; end if;
 if (select count(*) from jsonb_array_elements(p_changes))<>(select count(distinct (x->>'kind',x->>'key')) from jsonb_array_elements(p_changes) x)
 then raise exception 'DUPLICATE_CHANGE' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('r19-personal-learning:'||p_user_id::text||p_edition_id::text,0));
 for c in select x from jsonb_array_elements(p_changes) x loop
  k=c->>'kind';rkey=c->>'key';v=nullif(c->'value','null'::jsonb);expected=(c->>'expectedRevision')::bigint;
  if k is null or k not in ('word','word_review','followup','followup_reply','session','workspace') or rkey is null or length(rkey) not between 1 and 240
    or expected is null or expected<0 or (v is not null and (jsonb_typeof(v)<>'object' or octet_length(v::text)>180000))
  then raise exception 'INVALID_CHANGE' using errcode='22023'; end if;
  select * into old from public.r19_personal_learning where user_id=p_user_id and material_edition_id=p_edition_id and kind=k and record_key=rkey for update;
  if coalesce(old.revision,0)<>expected then raise exception 'PERSONAL_RECORD_CHANGED' using errcode='PT409';end if;
  if k='workspace' and v is not null and rkey ~ '^draft:tutor:[a-f0-9-]{36}$' and not exists(
    select 1 from public.tutor_threads t where t.id::text=substring(rkey from 13) and t.user_id=p_user_id
    and t.material_edition_id=p_edition_id and t.archived_at is null)
   then raise exception 'CONVERSATION_NOT_FOUND' using errcode='22023';end if;
  if v is not null and k in ('word','followup') then
   if not exists(select 1 from public.material_nodes n join public.material_topics t on t.id=n.topic_id and t.edition_id=n.edition_id
    where n.edition_id=p_edition_id and n.source_id=v->'source'->>'sourceId' and n.source_sha256=v->'source'->>'sourceHash'
     and t.topic_code=v->'source'->>'topicCode') then raise exception 'INVALID_SOURCE' using errcode='22023';end if;
   if old.value is not null and old.value->'source' is distinct from v->'source'
    then raise exception 'SOURCE_IDENTITY_CHANGED' using errcode='22023';end if;
  end if;
  if v is not null and k in ('word_review','followup_reply') then
   if not exists(select 1 from public.r19_personal_learning where user_id=p_user_id and material_edition_id=p_edition_id
    and kind=case k when 'word_review' then 'word' else 'followup' end
    and record_key=v->>case k when 'word_review' then 'cardKey' else 'taskKey' end and value is not null)
   then raise exception 'PARENT_NOT_FOUND' using errcode='22023';end if;
  end if;
  if v is not null and k='session' then
   if jsonb_typeof(v->'items') is distinct from 'array' or jsonb_array_length(v->'items') not between 1 and 20
    then raise exception 'INVALID_SESSION' using errcode='22023';end if;
   if old.value is not null and old.value->'items' is distinct from v->'items'
    then raise exception 'SESSION_ITEMS_CHANGED' using errcode='22023';end if;
   for item in select x from jsonb_array_elements(v->'items') x loop
    if item->>'kind'='exercise' then
     if not exists(select 1 from public.exercises e where e.material_edition_id=p_edition_id and e.code=item->>'exerciseCode'
      and e.material_content_sha256=item->>'contentHash' and e.is_published)
     then raise exception 'INVALID_SESSION_SOURCE' using errcode='22023';end if;
    elsif item->>'kind' in ('word','followup') then
     if not exists(select 1 from public.r19_personal_learning where user_id=p_user_id and material_edition_id=p_edition_id
      and kind=item->>'kind' and record_key=item->>'targetKey' and value is not null)
     then raise exception 'INVALID_SESSION_PARENT' using errcode='22023';end if;
    else raise exception 'INVALID_SESSION_KIND' using errcode='22023';end if;
   end loop;
   for ev in select x from jsonb_array_elements(coalesce(v->'completed','[]'::jsonb)) x loop
    select x into item from jsonb_array_elements(v->'items') x where x->>'id'=ev->>'itemId';
    if item is null then raise exception 'INVALID_SESSION_EVIDENCE' using errcode='22023';end if;
    if ev->>'skipped'='true' then continue;end if;
    if item->>'kind'='exercise' then
     if not exists(select 1 from public.exercise_attempts a join public.exercises e on e.id=a.exercise_id
      where a.user_id=p_user_id and a.material_edition_id=p_edition_id and a.id::text=ev->>'evidenceKey'
      and e.code=item->>'exerciseCode' and a.material_content_sha256=item->>'contentHash'
      and a.submitted_at>=(v->>'createdAt')::timestamptz)
     then raise exception 'INVALID_SESSION_EVIDENCE' using errcode='22023';end if;
    elsif not exists(select 1 from public.r19_personal_learning r where r.user_id=p_user_id and r.material_edition_id=p_edition_id
     and r.kind=case item->>'kind' when 'word' then 'word_review' else 'followup_reply' end
     and r.record_key=ev->>'evidenceKey' and r.value is not null
     and r.value->>case item->>'kind' when 'word' then 'cardKey' else 'taskKey' end=item->>'targetKey'
     and (r.value->>'createdAt')::timestamptz>=(v->>'createdAt')::timestamptz)
     then raise exception 'INVALID_SESSION_EVIDENCE' using errcode='22023';end if;
   end loop;
  end if;
  insert into public.r19_personal_learning(user_id,material_edition_id,kind,record_key,value)
    values(p_user_id,p_edition_id,k,rkey,v)
  on conflict(user_id,material_edition_id,kind,record_key) do update set value=excluded.value,
    revision=nextval('public.r19_personal_learning_revision'),updated_at=statement_timestamp()
  returning * into saved;
  result=result||jsonb_build_array(jsonb_build_object('kind',k,'key',rkey,'value',saved.value,'revision',saved.revision,'updatedAt',saved.updated_at));
 end loop;
 return result;
end;
$$;
revoke all on function public.r19_commit_personal_learning(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.r19_commit_personal_learning(uuid,uuid,jsonb) to service_role;
comment on table public.r19_personal_learning is 'Private R19 word practice, study sessions and workspace state; separate from canonical objective mastery.';

-- Search every own turn, including older assistant explanations. The caller's
-- RLS remains in effect; topic matches do not expose another member's threads.
create function public.r19_search_tutor_history(p_edition_id uuid,p_query text default '',p_topic_code text default null,p_limit integer default 13,p_offset integer default 0)
returns table(id uuid,updated_at timestamptz,topic_code text,preview text)
language plpgsql stable security invoker set search_path='' as $$
begin
 if not public.is_private_app_member() then raise exception 'MEMBER_REQUIRED' using errcode='42501';end if;
 if not exists(select 1 from public.material_editions e where e.id=p_edition_id and e.is_active)
 then raise exception 'MATERIAL_CHANGED' using errcode='55000';end if;
 if length(coalesce(p_query,''))>100 or p_offset<0 or p_offset>120000 then raise exception 'INVALID_QUERY' using errcode='22023';end if;
 return query
 select t.id,t.updated_at,last_turn.message_json->>'focus_topic_code',left(regexp_replace(coalesce(last_turn.message_text,''),'\s+',' ','g'),112)
 from public.tutor_threads t
 join lateral(select m.message_text,m.message_json from public.tutor_messages m
   where m.thread_id=t.id and m.user_id=auth.uid() and m.material_edition_id=p_edition_id and m.role='user'
   and (p_topic_code is null or m.message_json->>'focus_topic_code'=p_topic_code)
   order by m.id desc limit 1) last_turn on true
 where t.user_id=auth.uid() and t.material_edition_id=p_edition_id and t.archived_at is null
 and (trim(coalesce(p_query,''))='' or exists(select 1 from public.tutor_messages m where m.thread_id=t.id
   and m.user_id=auth.uid() and m.material_edition_id=p_edition_id
   and position(r19_private.search_fold(trim(p_query)) in r19_private.search_fold(coalesce(m.message_text,'')))>0))
 order by t.updated_at desc,t.id desc limit least(13,greatest(1,p_limit)) offset p_offset;
end;$$;
revoke all on function public.r19_search_tutor_history(uuid,text,text,integer,integer) from public,anon;
grant execute on function public.r19_search_tutor_history(uuid,text,text,integer,integer) to authenticated;

grant select,delete on public.tutor_threads to service_role;
create function public.r19_delete_tutor_history(p_user_id uuid,p_edition_id uuid,p_thread_id uuid default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if not exists(select 1 from public.private_app_members where user_id=p_user_id and is_active)
 then raise exception 'MEMBER_REQUIRED' using errcode='42501';end if;
 if not exists(select 1 from public.material_editions where id=p_edition_id and is_active)
 then raise exception 'MATERIAL_CHANGED' using errcode='55000';end if;
 perform pg_advisory_xact_lock(hashtextextended('r19-personal-learning:'||p_user_id::text||p_edition_id::text,0));
 insert into public.r19_personal_learning(user_id,material_edition_id,kind,record_key,value)
 select p_user_id,p_edition_id,'workspace','draft:tutor:'||t.id::text,null from public.tutor_threads t
 where t.user_id=p_user_id and t.material_edition_id=p_edition_id and (p_thread_id is null or t.id=p_thread_id)
 on conflict(user_id,material_edition_id,kind,record_key) do update set value=null,
 revision=nextval('public.r19_personal_learning_revision'),updated_at=statement_timestamp();
 delete from public.tutor_threads t where t.user_id=p_user_id and t.material_edition_id=p_edition_id
 and (p_thread_id is null or t.id=p_thread_id);
 get diagnostics n=row_count;
 return n;
end;$$;
revoke all on function public.r19_delete_tutor_history(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.r19_delete_tutor_history(uuid,uuid,uuid) to service_role;
commit;
