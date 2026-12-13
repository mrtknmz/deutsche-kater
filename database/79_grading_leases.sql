-- Forward-only recovery for grader processes that terminate after claiming work.
-- A grading claim is temporary; trusted retries may reclaim claims older than the
-- application lease window. Frozen educational rows are untouched.
begin;

alter table public.exercise_attempts add column if not exists grading_claimed_at timestamptz;

create index if not exists dm_exercise_grading_claim_idx
  on public.exercise_attempts(user_id,grading_claimed_at)
  where grading_status='grading';
create index if not exists dm_simulation_grading_claim_idx
  on public.simulation_attempts(user_id,grading_claimed_at)
  where grading_status='grading';

create or replace function public.dm_clear_grading_lease()
returns trigger language plpgsql as $$
begin
  if new.grading_status in ('pending','failed','graded') then
    new.grading_claimed_at:=null;
  end if;
  return new;
end $$;

drop trigger if exists dm_exercise_clear_grading_lease on public.exercise_attempts;
create trigger dm_exercise_clear_grading_lease
before insert or update of grading_status on public.exercise_attempts
for each row execute function public.dm_clear_grading_lease();

drop trigger if exists dm_simulation_clear_grading_lease on public.simulation_attempts;
create trigger dm_simulation_clear_grading_lease
before insert or update of grading_status on public.simulation_attempts
for each row execute function public.dm_clear_grading_lease();

commit;
