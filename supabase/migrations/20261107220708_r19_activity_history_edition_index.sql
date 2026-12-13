-- Support edition ownership checks and the edition foreign key.
create index r19_activity_versions_edition
  on public.r19_activity_versions(material_edition_id);
