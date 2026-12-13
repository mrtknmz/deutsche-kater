-- Edge neural voice metadata for on-demand pronunciation.
-- Timed Hören remains backed by stored Piper WAVs and never synthesizes from
-- its server-only transcript through this provider.
begin;

do $$
begin
  if to_regclass('public.audio_assets') is null then
    raise exception 'audio_assets table missing; apply 81_audio_runtime.sql first';
  end if;
  alter table public.audio_assets
    drop constraint if exists audio_assets_provider_check;
end
$$;

alter table public.audio_assets
  add constraint audio_assets_provider_check
  check (provider in ('azure-speech','piper-local','edge-tts'));

comment on column public.audio_assets.provider is
  'azure-speech, piper-local or edge-tts; provider/voice/output/prosody are part of the immutable content hash';

commit;
