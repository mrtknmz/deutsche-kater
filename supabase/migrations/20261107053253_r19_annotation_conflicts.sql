-- A business-version conflict is HTTP 409, not a retryable serialization failure.
begin;
create or replace function public.r19_save_personal_annotation(
  p_edition_id uuid, p_topic_code text, p_source_id text, p_expected_revision integer,
  p_note_text text default null, p_bookmarked boolean default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_user uuid=auth.uid(); v_topic uuid; v_source text=coalesce(p_source_id,'');
  v_row public.r19_personal_annotations; v_note text; v_mark boolean;
begin
  if v_user is null or not public.is_private_app_member() then
    raise exception 'ANNOTATION_MEMBER_REQUIRED' using errcode='42501';
  end if;
  if p_expected_revision is null or p_expected_revision<0 or (p_note_text is null and p_bookmarked is null)
    or length(p_note_text)>8000 then raise exception 'ANNOTATION_INPUT_INVALID' using errcode='22023'; end if;
  select t.id into v_topic from public.material_topics t join public.material_editions e on e.id=t.edition_id
    where e.id=p_edition_id and e.is_active and t.topic_code=p_topic_code;
  if v_topic is null then raise exception 'R19_STALE_ANNOTATION' using errcode='55000'; end if;
  if v_source<>'' and not exists(select 1 from public.material_nodes n where n.edition_id=p_edition_id
    and n.topic_id=v_topic and n.source_id=v_source) then
    raise exception 'R19_INVALID_ANNOTATION_SOURCE' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('r19-personal:'||v_user::text||v_topic::text||v_source,0));
  select * into v_row from public.r19_personal_annotations
    where user_id=v_user and topic_id=v_topic and source_id=v_source for update;
  if coalesce(v_row.revision,0)<>p_expected_revision then
    raise exception 'ANNOTATION_CHANGED' using errcode='PT409';
  end if;
  v_note=btrim(coalesce(p_note_text,v_row.note_text,''));
  v_mark=coalesce(p_bookmarked,v_row.bookmarked,false);
  if v_note='' and not v_mark then
    delete from public.r19_personal_annotations where user_id=v_user and topic_id=v_topic and source_id=v_source;
    return null;
  end if;
  if v_row.user_id is null then
    insert into public.r19_personal_annotations(user_id,material_edition_id,topic_id,source_id,note_text,bookmarked)
      values(v_user,p_edition_id,v_topic,v_source,v_note,v_mark) returning * into v_row;
  else
    update public.r19_personal_annotations set note_text=v_note,bookmarked=v_mark
      where user_id=v_user and topic_id=v_topic and source_id=v_source returning * into v_row;
  end if;
  return jsonb_build_object('topicCode',p_topic_code,'sourceId',v_row.source_id,'note',v_row.note_text,
    'bookmarked',v_row.bookmarked,'revision',v_row.revision,'updatedAt',v_row.updated_at);
end;
$$;
commit;
