-- Runtime repair: foundation source OFF_IDS_GRAMMIS and frozen v5 source
-- OFF_GRAMMIS denote the same URL. Preserve the source UUID and all references.
begin;
update public.source_documents
set source_code='OFF_GRAMMIS'
where source_code='OFF_IDS_GRAMMIS'
  and url='https://grammis.ids-mannheim.de/'
  and not exists(select 1 from public.source_documents where source_code='OFF_GRAMMIS');
commit;
