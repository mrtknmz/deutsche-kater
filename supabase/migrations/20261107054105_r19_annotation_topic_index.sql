-- Keep source FK checks independent of the account-first reading indexes.
begin;
create index r19_personal_annotations_topic on public.r19_personal_annotations(topic_id, material_edition_id);
commit;
