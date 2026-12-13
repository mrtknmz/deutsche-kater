begin;

-- Invoker search keeps the caller's existing RLS in force. No learner content
-- is copied into a shared search table or sent to an AI service.
create function public.r19_search_personal(
 p_edition_id uuid, p_query text, p_kind text default 'all',
 p_limit integer default 21, p_offset integer default 0
) returns table(kind text,record_key text,title text,excerpt text,topic_code text,
 source_id text,message_id bigint,has_note boolean,bookmarked boolean,updated_at timestamptz)
language plpgsql stable security invoker set search_path='' as $$
declare v_user uuid=(select auth.uid()); needle text=r19_private.search_fold(btrim(p_query));
begin
 if v_user is null or not public.is_private_app_member() then raise exception 'MEMBER_REQUIRED' using errcode='42501';end if;
 if not exists(select 1 from public.material_editions e where e.id=p_edition_id and e.is_active)
 then raise exception 'MATERIAL_CHANGED' using errcode='55000';end if;
 if p_query is null or length(btrim(p_query)) not between 2 and 100 or needle=''
  or p_kind is null or p_kind not in ('all','note','word','conversation')
  or p_limit is null or p_limit not between 1 and 61 or p_offset is null or p_offset not between 0 and 40000
 then raise exception 'INVALID_QUERY' using errcode='22023';end if;
 return query
 with matches as (
  select 'note'::text kind,n.topic_id::text||':'||n.source_id record_key,t.title,
    case when n.note_text='' then 'Kaydedilen ders' else n.note_text end document,
    t.topic_code,n.source_id,null::bigint message_id,n.note_text<>'' has_note,n.bookmarked,n.updated_at
  from public.r19_personal_annotations n
  join public.material_topics t on t.id=n.topic_id and t.edition_id=n.material_edition_id
  where n.user_id=v_user and n.material_edition_id=p_edition_id and p_kind in ('all','note')
   and position(needle in r19_private.search_fold(n.note_text||' '||t.title||' '||t.de_title))>0
  union all
  select 'word',w.record_key,w.value->>'phrase',
    (w.value->>'phrase')||' · '||(w.value->'profile'->>'meaningTr'),
    w.value->'source'->>'topicCode',w.value->'source'->>'sourceId',null::bigint,false,false,w.updated_at
  from public.r19_personal_learning w
  where w.user_id=v_user and w.material_edition_id=p_edition_id and w.kind='word' and w.value is not null
   and p_kind in ('all','word') and position(needle in r19_private.search_fold(coalesce(w.value->>'searchText','')))>0
  union all
  select 'conversation',t.id::text,left(coalesce(last_user.message_text,'Konuşma'),120),
    matched.message_text,last_user.message_json->>'focus_topic_code','',matched.id,false,false,t.updated_at
  from public.tutor_threads t
  join lateral(select m.id,m.message_text from public.tutor_messages m
    where m.thread_id=t.id and m.user_id=v_user and m.material_edition_id=p_edition_id and m.role in ('user','assistant')
     and position(needle in r19_private.search_fold(coalesce(m.message_text,'')))>0
    order by m.id desc limit 1) matched on true
  left join lateral(select m.message_text,m.message_json from public.tutor_messages m
    where m.thread_id=t.id and m.user_id=v_user and m.material_edition_id=p_edition_id and m.role='user'
    order by m.id desc limit 1) last_user on true
  where t.user_id=v_user and t.material_edition_id=p_edition_id and t.archived_at is null and p_kind in ('all','conversation')
 ), ranked as (
  select m.*,regexp_replace(m.document,'\s+',' ','g') clean,
    row_number() over(partition by m.kind order by m.updated_at desc,m.record_key) ordinal
  from matches m
 ), located as (
  select r.*,greatest(1,position(needle in r19_private.search_fold(r.clean))) match_at from ranked r
 )
 select r.kind,r.record_key,r.title,
  case when r.match_at>61 then '… ' else '' end||substring(r.clean from greatest(1,r.match_at-60) for 220)
    ||case when length(r.clean)>greatest(1,r.match_at-60)+219 then ' …' else '' end,
  r.topic_code,r.source_id,r.message_id,r.has_note,r.bookmarked,r.updated_at
 from located r order by r.ordinal,r.kind limit p_limit offset p_offset;
end;$$;
revoke all on function public.r19_search_personal(uuid,text,text,integer,integer) from public,anon;
grant execute on function public.r19_search_personal(uuid,text,text,integer,integer) to authenticated;
comment on function public.r19_search_personal(uuid,text,text,integer,integer) is 'Literal folded search of only the active member edition; balanced result types, bounded pagination, existing RLS.';
commit;
