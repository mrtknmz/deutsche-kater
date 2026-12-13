begin;

-- Separate sandbox and live entitlements, even when the same project is used.
create table public.subscriptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  environment text not null check (environment in ('sandbox','production')),
  paddle_customer_id text not null,
  paddle_subscription_id text not null unique,
  plan text not null check (plan in ('monthly','yearly')),
  status text not null check (status in ('active','past_due','canceled','paused','trialing')),
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  voice_minutes_remaining integer not null default 0 check (voice_minutes_remaining >= 0),
  last_event_at timestamptz not null,
  last_event_id text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, environment),
  unique (environment, paddle_customer_id)
);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from public, anon, authenticated;
grant select on public.subscriptions to authenticated;
grant select, insert, update, delete on public.subscriptions to service_role;
create policy read_own_subscription on public.subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);

-- Only server-created transactions can bind a subscription to an account.
create table public.paddle_checkouts (
  transaction_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  environment text not null check (environment in ('sandbox','production')),
  customer_id text not null,
  price_id text not null,
  created_at timestamptz not null default now()
);
alter table public.paddle_checkouts enable row level security;
revoke all on public.paddle_checkouts from public, anon, authenticated;
grant select, insert, delete on public.paddle_checkouts to service_role;

-- Independent of deletable tutor history. No questions or answers stored here.
create table public.tutor_trial_questions (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  question_hash text not null,
  primary key (user_id, request_id)
);
alter table public.tutor_trial_questions enable row level security;
revoke all on public.tutor_trial_questions from public, anon, authenticated;
grant select, insert on public.tutor_trial_questions to service_role;

create function public.reserve_tutor_question(
  p_user_id uuid, p_request_id uuid, p_question_hash text
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  previous_hash text;
begin
  -- Serialize concurrent requests per user, including the very first one.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  select question_hash into previous_hash from public.tutor_trial_questions
    where user_id = p_user_id and request_id = p_request_id;
  if found then
    return previous_hash = p_question_hash;
  end if;
  if (select count(*) from public.tutor_trial_questions where user_id = p_user_id) >= 3 then
    return false;
  end if;
  insert into public.tutor_trial_questions (user_id, request_id, question_hash)
    values (p_user_id, p_request_id, p_question_hash);
  return true;
end;
$$;
revoke all on function public.reserve_tutor_question(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.reserve_tutor_question(uuid,uuid,text) to service_role;

commit;
