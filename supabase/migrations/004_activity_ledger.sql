-- SettleX verified activity ledger.
-- Safe to run more than once.
-- Every line is short on purpose so
-- copying it never breaks a statement.

create table if not exists activity_ledger (
  tx_hash text primary key,
  chain_id integer not null default 5042,
  wallet text not null,
  kind text not null,
  route text,
  token_in text,
  amount_in numeric,
  token_out text,
  amount_out numeric,
  volume_usd numeric,
  fee_token text,
  fee_amount numeric,
  counterparty text,
  tagged boolean not null default false,
  source text not null default 'app',
  block_number bigint not null,
  block_time timestamptz not null,
  verified_at timestamptz not null
    default now(),
  constraint ledger_hash_ok
    check (tx_hash ~ '^0x[a-f0-9]{64}$'),
  constraint ledger_wallet_ok
    check (wallet ~ '^0x[a-f0-9]{40}$'),
  constraint ledger_kind_ok
    check (kind in ('send', 'swap',
      'bridge', 'checkin', 'task')),
  constraint ledger_source_ok
    check (source in ('app',
      'backfill'))
);

create index if not exists
  activity_ledger_time_idx
  on activity_ledger (block_time desc);

create index if not exists
  activity_ledger_wallet_idx
  on activity_ledger (wallet);

create index if not exists
  activity_ledger_kind_idx
  on activity_ledger (kind);

alter table activity_ledger
  enable row level security;

revoke all on activity_ledger
  from anon, authenticated;

notify pgrst, 'reload schema';
