-- Runtime repair: the original migration 20 has ON CONFLICT(source_code)
-- but only declares a partial index. A full unique index supports that target
-- while preserving PostgreSQL's multiple-NULL semantics. No rows are rewritten.
begin;
alter table public.source_documents add column if not exists source_code text;
create unique index if not exists dm_source_documents_source_code_unique
  on public.source_documents(source_code);
commit;
