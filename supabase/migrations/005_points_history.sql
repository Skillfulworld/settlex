-- Points history cache: each transaction to the
-- points contract is read once and remembered.
-- Only the server (service key) can read or write.

create table if not exists points_history (
  tx_hash text not null,
  log_index integer not null default 0,
  wallet text not null,
  kind text not null,
  title text not null,
  detail text not null,
  points integer not null,
  block_time timestamptz not null,
  created_at timestamptz not null
    default now(),
  primary key (tx_hash, log_index),
  constraint ph_wallet_ok
    check (wallet ~ '^0x[a-f0-9]{40}$'),
  constraint ph_kind_ok
    check (kind in ('checkin', 'task',
      'referral', 'none'))
);

create index if not exists
  points_history_wallet_idx
  on points_history (wallet, block_time desc);

alter table points_history
  enable row level security;

revoke all on points_history
  from anon, authenticated;

notify pgrst, 'reload schema';
