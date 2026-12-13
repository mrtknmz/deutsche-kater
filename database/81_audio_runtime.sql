-- Private, content-addressed audio metadata for Hören and pronunciation TTS.
-- Audio bytes live in a private Supabase Storage bucket and are only returned
-- through short-lived signed URLs from the authenticated application routes.
begin;

create table if not exists public.audio_assets (
  asset_id             text primary key,
  simulation_task_id   uuid references public.simulation_tasks(id) on delete cascade,
  source_key           text not null,
  kind                 text not null check (kind in ('simulation','tts')),
  provider             text not null check (provider in ('azure-speech')),
  locale               text not null check (locale in ('de-DE','tr-TR')),
  voice                text not null,
  output_format        text not null,
  content_hash         text not null,
  storage_bucket       text not null,
  storage_path         text not null unique,
  mime_type            text not null check (mime_type = 'audio/mpeg'),
  byte_length          bigint not null check (byte_length > 0),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists idx_audio_assets_task on public.audio_assets(simulation_task_id);
create index if not exists idx_audio_assets_source on public.audio_assets(kind,source_key);

alter table public.audio_assets enable row level security;
revoke all on public.audio_assets from anon,authenticated;
grant select,insert,update on public.audio_assets to service_role;

-- Hosted Supabase has storage.buckets; the guard keeps the local PostgreSQL
-- harness installable without the Storage extension. The service-role client
-- performs all object reads/uploads and no public bucket URL is used.
do $outer$
begin
  if to_regclass('storage.buckets') is not null then
    execute $sql$
      insert into storage.buckets(id,name,public)
      values ('audio-private','audio-private',false)
      on conflict (id) do update set name=excluded.name, public=false
    $sql$;
  end if;
end
$outer$;

commit;
