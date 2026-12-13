-- Add per-member reading progress for the supplied Masterbook. Legacy course
-- rows remain untouched until the separately tested archive migration.
begin;

create table if not exists public.masterbook_chapter_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  chapter_id text not null check (chapter_id in (
    'start',
    'chapter-01','chapter-02','chapter-03','chapter-04','chapter-05',
    'chapter-06','chapter-07','chapter-08','chapter-09','chapter-10',
    'chapter-11','chapter-12','chapter-13','chapter-14','chapter-15',
    'chapter-16','chapter-17','chapter-18','chapter-19'
  )),
  first_opened_at timestamptz,
  last_opened_at timestamptz,
  open_count integer not null default 0 check (open_count >= 0),
  read_at timestamptz,
  primary key (user_id, chapter_id)
);

alter table public.masterbook_chapter_progress enable row level security;
revoke all on public.masterbook_chapter_progress from anon, authenticated;
grant select on public.masterbook_chapter_progress to authenticated;

drop policy if exists masterbook_chapter_progress_read_own
  on public.masterbook_chapter_progress;
create policy masterbook_chapter_progress_read_own
  on public.masterbook_chapter_progress
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.is_private_app_member())
  );

create or replace function public.record_masterbook_chapter_event(
  p_chapter_id text,
  p_event text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_progress public.masterbook_chapter_progress;
begin
  perform public.dm_assert_member();
  if p_chapter_id not in (
    'start',
    'chapter-01','chapter-02','chapter-03','chapter-04','chapter-05',
    'chapter-06','chapter-07','chapter-08','chapter-09','chapter-10',
    'chapter-11','chapter-12','chapter-13','chapter-14','chapter-15',
    'chapter-16','chapter-17','chapter-18','chapter-19'
  ) or p_event not in ('opened','read') then
    raise exception 'invalid Masterbook progress event' using errcode = '22023';
  end if;

  insert into public.masterbook_chapter_progress (
    user_id, chapter_id, first_opened_at, last_opened_at, open_count, read_at
  ) values (
    (select auth.uid()), p_chapter_id, pg_catalog.clock_timestamp(),
    pg_catalog.clock_timestamp(), case when p_event='opened' then 1 else 0 end,
    case when p_event='read' then pg_catalog.clock_timestamp() else null end
  )
  on conflict (user_id, chapter_id) do update set
    first_opened_at = coalesce(
      public.masterbook_chapter_progress.first_opened_at,
      excluded.first_opened_at
    ),
    last_opened_at = excluded.last_opened_at,
    open_count = public.masterbook_chapter_progress.open_count
      + case when p_event='opened' then 1 else 0 end,
    read_at = coalesce(
      public.masterbook_chapter_progress.read_at,
      excluded.read_at
    )
  returning * into v_progress;

  return pg_catalog.jsonb_build_object(
    'chapter_id', v_progress.chapter_id,
    'first_opened_at', v_progress.first_opened_at,
    'last_opened_at', v_progress.last_opened_at,
    'open_count', v_progress.open_count,
    'read_at', v_progress.read_at
  );
end;
$$;

revoke all on function public.record_masterbook_chapter_event(text,text)
  from public, anon;
grant execute on function public.record_masterbook_chapter_event(text,text)
  to authenticated;

commit;
