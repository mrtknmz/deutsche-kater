\set ON_ERROR_STOP on
begin;

do $$
begin
  if to_regclass('public.audio_assets') is null then
    raise exception 'audio_assets table missing';
  end if;
  if has_table_privilege('anon','public.audio_assets','SELECT')
     or has_table_privilege('authenticated','public.audio_assets','SELECT') then
    raise exception 'audio metadata is readable by browser roles';
  end if;
  if not has_table_privilege('service_role','public.audio_assets','SELECT') then
    raise exception 'service role cannot read audio metadata';
  end if;
end $$;

rollback;
\echo 'AUDIO SECURITY TEST PASS'
