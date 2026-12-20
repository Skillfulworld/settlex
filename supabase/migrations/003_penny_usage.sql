-- 003: daily message counter for the Penny assistant (one row per wallet per day).
-- Run once in the Supabase SQL Editor. Safe to run again.

create table if not exists penny_usage (
  owner_wallet text not null check (owner_wallet ~ '^0x[a-f0-9]{40}$'),
  day date not null,
  count integer not null default 0,
  primary key (owner_wallet, day)
);

-- Locked down: only the server (service-role key) can touch it
alter table penny_usage enable row level security;
revoke all on penny_usage from anon, authenticated;

-- Atomically add one message and return how many were used today
create or replace function penny_hit(p_wallet text, p_day date)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into penny_usage (owner_wallet, day, count)
  values (lower(p_wallet), p_day, 1)
  on conflict (owner_wallet, day)
  do update set count = penny_usage.count + 1
  returning count;
$$;

revoke all on function penny_hit(text, date) from public, anon, authenticated;

notify pgrst, 'reload schema';
