-- Deutsch Master v5.2 assessment/simulation runtime.
-- Public task payloads + public source passages are member-readable.
-- Answer keys, Hören transcripts, FSP patient cards/model openings stay server-only.
begin;

create table if not exists public.simulation_sets (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  assessment_system_id uuid not null references public.assessment_systems(id) on delete cascade,
  title text not null,
  kind text not null,
  version_label text not null,
  metadata jsonb not null default '{}'::jsonb,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.simulation_tasks (
  id uuid primary key default gen_random_uuid(),
  simulation_set_id uuid not null references public.simulation_sets(id) on delete cascade,
  assessment_section_id uuid not null references public.assessment_sections(id) on delete restrict,
  task_code text not null unique,
  task_order smallint not null,
  public_payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(simulation_set_id,task_order)
);

create table if not exists public.simulation_task_secrets (
  simulation_task_id uuid primary key references public.simulation_tasks(id) on delete cascade,
  secret_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.simulation_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  simulation_task_id uuid not null references public.simulation_tasks(id) on delete cascade,
  assessment_run_id uuid references public.assessment_runs(id) on delete set null,
  attempt_no integer not null default 1,
  response_text text,
  response_json jsonb,
  is_correct boolean,
  score numeric(7,3),
  feedback_markdown text,
  model_provider text,
  model_name text,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id,simulation_task_id,attempt_no),
  check(attempt_no>0)
);

alter table public.assessment_runs
  add column if not exists simulation_set_id uuid references public.simulation_sets(id) on delete set null;

create index if not exists idx_sim_tasks_set_order on public.simulation_tasks(simulation_set_id,task_order);
create index if not exists idx_sim_attempts_user_date on public.simulation_attempts(user_id,created_at desc);

alter table public.simulation_sets enable row level security;
alter table public.simulation_tasks enable row level security;
alter table public.simulation_task_secrets enable row level security;
alter table public.simulation_attempts enable row level security;

revoke all on public.simulation_sets,public.simulation_tasks,public.simulation_task_secrets,public.simulation_attempts from anon,authenticated;
grant select on public.simulation_sets,public.simulation_tasks to authenticated,service_role;
grant select,insert,update,delete on public.simulation_sets,public.simulation_tasks,public.simulation_task_secrets,public.simulation_attempts to service_role;
grant select on public.simulation_attempts to authenticated;

drop policy if exists dm_member_read_simulation_sets on public.simulation_sets;
create policy dm_member_read_simulation_sets on public.simulation_sets
for select to authenticated using (is_published and public.is_private_app_member());

drop policy if exists dm_member_read_simulation_tasks on public.simulation_tasks;
create policy dm_member_read_simulation_tasks on public.simulation_tasks
for select to authenticated using (
  public.is_private_app_member()
  and exists(select 1 from public.simulation_sets s where s.id=simulation_set_id and s.is_published)
);

drop policy if exists simulation_attempts_own_all on public.simulation_attempts;
drop policy if exists simulation_attempts_own_select on public.simulation_attempts;
create policy simulation_attempts_own_select on public.simulation_attempts
for select to authenticated
using (public.is_private_app_member() and auth.uid()=user_id);

-- No anon/authenticated policy is created for simulation_task_secrets.
revoke all on public.simulation_task_secrets from anon,authenticated;
grant select,insert,update,delete on public.simulation_task_secrets to service_role;

commit;
