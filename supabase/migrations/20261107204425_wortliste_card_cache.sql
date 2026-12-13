-- Educational cache, shared by active members. No personal learning history.
create table public.wortliste_cards (
 corpus_hash text not null check(corpus_hash ~ '^[a-f0-9]{64}$'),
 entry_id text not null check(entry_id ~ '^g-[a-f0-9]{20}$'),
 recipe text not null check(length(recipe) between 1 and 100),
 explanation jsonb not null check(jsonb_typeof(explanation)='object' and octet_length(explanation::text)<16000),
 model text not null check(model='gemini-3.8-live'),
 created_at timestamptz not null default now(),
 primary key(corpus_hash,entry_id,recipe)
);
alter table public.wortliste_cards enable row level security;
revoke all on public.wortliste_cards from public,anon,authenticated;
grant select on public.wortliste_cards to authenticated;
grant select,insert,update,delete on public.wortliste_cards to service_role;
create policy wortliste_member_read on public.wortliste_cards for select to authenticated
 using((select public.is_private_app_member()));
comment on table public.wortliste_cards is 'Source and recipe bound lexical explanations. Shared educational content, not learner state. Only the trusted application can populate it.';
