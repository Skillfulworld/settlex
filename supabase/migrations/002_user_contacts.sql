-- SettleX: per-wallet contacts, readable only by the server (service role).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists user_contacts (
  id               uuid primary key default gen_random_uuid(),
  owner_wallet     text not null check (owner_wallet ~ '^0x[a-f0-9]{40}$'),
  client_id        text not null check (char_length(client_id) between 1 and 64),
  name             text not null check (char_length(name) between 1 and 80),
  initials         text check (initials is null or char_length(initials) <= 8),
  color            text check (color is null or char_length(color) <= 40),
  notes            text check (notes is null or char_length(notes) <= 500),
  default_provider text check (default_provider is null or char_length(default_provider) <= 40),
  wallets          jsonb not null default '[]'::jsonb,
  -- edit time from the device that made the change (newest edit wins when merging)
  updated_at       timestamptz not null default now(),
  -- set when the contact is deleted; wallets and notes are wiped at that point
  deleted_at       timestamptz,
  created_at       timestamptz not null default now(),
  unique (owner_wallet, client_id)
);

create index if not exists user_contacts_owner_idx on user_contacts (owner_wallet);

-- Lock the table down: no policies means the public (anon) key and signed-in
-- app users can read nothing. Only the server's service-role key can access it,
-- and the server only ever serves a wallet its own contacts.
alter table user_contacts enable row level security;
revoke all on user_contacts from anon, authenticated;

-- Make the API see the new table right away
notify pgrst, 'reload schema';
