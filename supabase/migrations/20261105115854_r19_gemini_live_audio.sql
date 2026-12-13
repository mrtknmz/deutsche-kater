-- Add the R19 provider without invalidating pre-cutover audio metadata.
alter table public.audio_assets
  drop constraint audio_assets_provider_check,
  add constraint audio_assets_provider_check
    check (provider in ('azure-speech', 'piper-local', 'edge-tts', 'gemini-live'));
