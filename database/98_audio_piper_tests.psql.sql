\set ON_ERROR_STOP on
begin;

do $$
declare
  provider_definition text;
  mime_definition text;
begin
  select pg_get_constraintdef(oid)
    into provider_definition
    from pg_constraint
   where conrelid = 'public.audio_assets'::regclass
     and conname = 'audio_assets_provider_check';
  select pg_get_constraintdef(oid)
    into mime_definition
    from pg_constraint
   where conrelid = 'public.audio_assets'::regclass
     and conname = 'audio_assets_mime_type_check';
  if provider_definition is null
     or provider_definition not like '%piper-local%' then
    raise exception 'Piper provider constraint missing';
  end if;
  if mime_definition is null
     or mime_definition not like '%audio/wav%' then
    raise exception 'WAV MIME constraint missing';
  end if;
end $$;

rollback;
\echo 'PIPER AUDIO SCHEMA TEST PASS'
