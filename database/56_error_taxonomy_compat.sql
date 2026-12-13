-- The handoff declares 34 taxonomy rows but migration 55 inserts only 33.
-- Add a specific missing diagnostic distinction: verb valency without a preposition.
-- Existing IDs, labels, learner events and all frozen educational items are preserved.
begin;
insert into public.error_types(code,label,description,parent_id)
select 'VERB_VALENCY','Verbvalenz','Fiilin gerektirdiği nesne/öge ve Kasus: ör. helfen + Dativ; edat yönetiminden ayrı tanı.',id
from public.error_types where code='FORM'
on conflict(code) do nothing;
commit;
