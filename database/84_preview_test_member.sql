-- Optional runtime exception for the isolated Vercel Preview test member.
-- The row is never seeded by the clean installer; it is created only in the
-- dedicated Preview Supabase project after explicit owner authorization.
begin;

do $$
declare
  c text;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid='public.private_app_members'::regclass
      and contype='c'
      and pg_get_constraintdef(oid) ilike '%handle%'
  loop
    execute format('alter table public.private_app_members drop constraint %I', c);
  end loop;
end $$;

alter table public.private_app_members
  add constraint private_app_members_handle_check
  check (handle in ('kardelen','mert','preview'));

commit;
