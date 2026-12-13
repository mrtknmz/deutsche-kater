-- Free Piper audio runtime.
-- Piper WAVs are generated ahead of time (recommended for Hören) or by an
-- explicitly configured self-hosted Node worker, then kept in the same
-- private Supabase Storage bucket as Azure assets.
begin;

do $$
begin
  if to_regclass('public.audio_assets') is null then
    raise exception 'audio_assets table missing; apply 81_audio_runtime.sql first';
  end if;
  alter table public.audio_assets
    drop constraint if exists audio_assets_provider_check;
  alter table public.audio_assets
    drop constraint if exists audio_assets_mime_type_check;
end
$$;

alter table public.audio_assets
  add constraint audio_assets_provider_check
  check (provider in ('azure-speech','piper-local'));

alter table public.audio_assets
  add constraint audio_assets_mime_type_check
  check (mime_type in ('audio/mpeg','audio/wav'));

comment on column public.audio_assets.provider is
  'azure-speech or piper-local; provider/voice/output are part of the immutable content hash';
comment on column public.audio_assets.output_format is
  'audio-24khz-96kbitrate-mono-mp3 for Azure or audio/wav for Piper';

commit;
