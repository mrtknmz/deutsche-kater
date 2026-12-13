-- Private vocabulary preferences; no assessment, mastery or review scores.
create sequence public.wortliste_mark_revision as bigint;
revoke all on sequence public.wortliste_mark_revision from public,anon,authenticated;
grant usage,select on sequence public.wortliste_mark_revision to service_role;

create table public.wortliste_marks (
 user_id uuid not null references public.profiles(user_id) on delete cascade,
 corpus_hash text not null check(corpus_hash ~ '^[a-f0-9]{64}$'),
 entry_id text not null check(entry_id ~ '^g-[a-f0-9]{20}$'),
 marked boolean not null,
 revision bigint not null default nextval('public.wortliste_mark_revision'),
 updated_at timestamptz not null default now(),
 primary key(user_id,corpus_hash,entry_id)
);
alter table public.wortliste_marks enable row level security;
revoke all on public.wortliste_marks from public,anon,authenticated;
grant select on public.wortliste_marks to authenticated;
grant select,insert,update,delete on public.wortliste_marks to service_role;
create policy wortliste_marks_own_read on public.wortliste_marks for select to authenticated
 using((select public.is_private_app_member()) and user_id=(select auth.uid()));

create function public.wortliste_set_mark(p_user_id uuid,p_corpus_hash text,p_entry_id text,p_marked boolean,p_expected_revision bigint)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare previous public.wortliste_marks; saved public.wortliste_marks;
begin
 if not exists(select 1 from public.private_app_members where user_id=p_user_id and is_active)
 then raise exception 'MEMBER_REQUIRED' using errcode='42501';end if;
 if p_corpus_hash is null or p_corpus_hash !~ '^[a-f0-9]{64}$'
  or p_entry_id is null or p_entry_id !~ '^g-[a-f0-9]{20}$'
  or p_marked is null or p_expected_revision is null or p_expected_revision<0
 then raise exception 'INVALID_VOCABULARY_MARK' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||'/'||p_corpus_hash||'/'||p_entry_id,0));
 select * into previous from public.wortliste_marks
 where user_id=p_user_id and corpus_hash=p_corpus_hash and entry_id=p_entry_id;
 -- A retry of an already applied desired state is safe; a stale opposite
 -- state must not overwrite a newer decision from another tab or device.
 if previous.user_id is not null and previous.marked=p_marked then
  return jsonb_build_object('id',previous.entry_id,'marked',previous.marked,'revision',previous.revision);
 end if;
 if coalesce(previous.revision,0)<>p_expected_revision
 then raise exception 'WORD_MARK_CHANGED' using errcode='PT409';end if;
 if previous.user_id is null and not p_marked then
  return jsonb_build_object('id',p_entry_id,'marked',false,'revision',0);
 end if;
 insert into public.wortliste_marks(user_id,corpus_hash,entry_id,marked)
 values(p_user_id,p_corpus_hash,p_entry_id,p_marked)
 on conflict(user_id,corpus_hash,entry_id) do update set
 marked=excluded.marked,revision=nextval('public.wortliste_mark_revision'),updated_at=statement_timestamp()
 returning * into saved;
 return jsonb_build_object('id',saved.entry_id,'marked',saved.marked,'revision',saved.revision);
end;
$$;
revoke all on function public.wortliste_set_mark(uuid,text,text,boolean,bigint) from public,anon,authenticated;
grant execute on function public.wortliste_set_mark(uuid,text,text,boolean,bigint) to service_role;
comment on table public.wortliste_marks is 'Owned vocabulary preferences bound to lexical corpus and entry, independent of teaching recipe or R19 assessment. Trusted HTTP handler checks the current source bank before writes.';
