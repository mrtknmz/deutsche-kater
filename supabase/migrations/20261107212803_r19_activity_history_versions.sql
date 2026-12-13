-- Preserve the exact former question when editorial corrections change its hash.
create table public.r19_activity_versions (
 exercise_id uuid not null references public.exercises(id) on delete cascade,
 material_edition_id uuid not null references public.material_editions(id) on delete cascade,
 content_sha256 text not null check(content_sha256 ~ '^[a-f0-9]{64}$'),
 payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<100000),
 captured_at timestamptz not null default now(),
 primary key(exercise_id,content_sha256)
);
alter table public.r19_activity_versions enable row level security;
revoke all on public.r19_activity_versions from public,anon,authenticated;
grant select on public.r19_activity_versions to authenticated;
grant select,insert,update,delete on public.r19_activity_versions to service_role;
create index r19_attempt_version_owner on public.exercise_attempts(user_id,exercise_id,material_content_sha256)
 where submitted_at is not null;
create policy r19_activity_version_own_attempt on public.r19_activity_versions for select to authenticated
 using((select public.is_private_app_member()) and exists(
   select 1 from public.exercise_attempts a
   where a.user_id=(select auth.uid()) and a.exercise_id=r19_activity_versions.exercise_id
    and a.material_content_sha256=r19_activity_versions.content_sha256
    and a.material_edition_id=r19_activity_versions.material_edition_id and a.submitted_at is not null
 ) and exists(select 1 from public.material_editions e where e.id=r19_activity_versions.material_edition_id and e.is_active));
create function r19_private.capture_activity_version()
returns trigger language plpgsql security invoker set search_path=''
as $$
begin
 if old.material_edition_id is not null and old.material_content_sha256 is not null
  and old.material_content_sha256 is distinct from new.material_content_sha256 then
  insert into public.r19_activity_versions(exercise_id,material_edition_id,content_sha256,payload)
  values(old.id,old.material_edition_id,old.material_content_sha256,jsonb_build_object(
    'id',old.id,'code',old.code,'kind',old.material_activity_kind,
    'content_sha256',old.material_content_sha256,'prompt_markdown',old.prompt_markdown,
    'options',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'option_order',o.option_order,'option_text',o.option_text) order by o.option_order) from public.exercise_options o where o.exercise_id=old.id),'[]'::jsonb)
  )) on conflict(exercise_id,content_sha256) do nothing;
 end if;
 return new;
end;
$$;
revoke all on function r19_private.capture_activity_version() from public,anon,authenticated;
grant execute on function r19_private.capture_activity_version() to service_role;
create trigger r19_capture_activity_before_revision before update of material_content_sha256 on public.exercises
 for each row execute function r19_private.capture_activity_version();
-- The capture trigger runs before r19_exercise_source. An in-use hash can
-- change only after the exact former question has been preserved atomically.
create or replace function r19_private.check_exercise_source()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare v_ref jsonb;
begin
 if tg_op='UPDATE' and old.material_edition_id is not null
  and new.material_edition_id is distinct from old.material_edition_id then
  raise exception 'R19_ITEM_EDITION_IMMUTABLE' using errcode='55000';
 end if;
 if new.material_edition_id is null then return new; end if;
 for v_ref in select value from jsonb_array_elements(new.material_source_refs) loop
  if not exists(select 1 from public.material_nodes n where n.id=(v_ref->>'node_id')::uuid
   and n.edition_id=new.material_edition_id and n.source_sha256=v_ref->>'source_sha256'
   and length(coalesce(v_ref->>'quote',''))>0 and position(v_ref->>'quote' in n.markdown)>0) then
   raise exception 'R19_ITEM_SOURCE_MISMATCH' using errcode='22023';
  end if;
 end loop;
 if tg_op='UPDATE' and old.material_edition_id is not null then
  if old.is_published and new.material_content_sha256 is distinct from old.material_content_sha256
   and exists(select 1 from public.exercise_attempts where exercise_id=old.id)
   and not exists(select 1 from public.r19_activity_versions h where h.exercise_id=old.id
    and h.content_sha256=old.material_content_sha256 and h.material_edition_id=old.material_edition_id
    and h.payload->>'prompt_markdown'=old.prompt_markdown and h.payload->>'code'=old.code) then
   raise exception 'R19_ITEM_VERSION_IN_USE' using errcode='55000';
  end if;
 end if;
 return new;
end;
$$;
revoke all on function r19_private.check_exercise_source() from public,anon,authenticated;
grant execute on function r19_private.check_exercise_source() to service_role;
comment on table public.r19_activity_versions is 'Exact old R19 question and options. Readable only through the owners submitted attempt. No answer keys or new grading authority.';
