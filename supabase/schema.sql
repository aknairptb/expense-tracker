-- Chilav Book schema.
-- The Next.js API connects with DATABASE_URL and scopes every query by the
-- Supabase Auth user id verified server-side.

create table if not exists public.expenses (
  id varchar(255) primary key,
  amount decimal(10, 2) not null check (amount > 0),
  category varchar(255) not null,
  date varchar(255) not null,
  description text,
  payment varchar(255),
  recurring integer default 0,
  created_at varchar(255) not null,
  user_id varchar(255) not null default 'default'
);

alter table public.expenses
  add column if not exists user_id varchar(255) not null default 'default';

create table if not exists public.settings (
  user_id varchar(255) not null,
  key varchar(255) not null,
  value varchar(255) not null,
  primary key (user_id, key)
);

create index if not exists expenses_user_date_idx
  on public.expenses (user_id, date desc, created_at desc);

-- Split expenses: equal or custom-amount splits with named participants.
-- paid_by is 'me' or a participant name; participants excludes me. shares is
-- null for equal splits, else custom amounts aligned as
-- [myShare, ...participantShares] summing to total_amount. expense_id
-- optionally links to the expense row that recorded my share (plain value,
-- no FK).
create table if not exists public.splits (
  id bigserial primary key,
  user_id varchar(255) not null,
  title varchar(255) not null,
  total_amount decimal(12, 2) not null check (total_amount > 0),
  paid_by varchar(255) not null,
  participants jsonb not null default '[]'::jsonb,
  shares jsonb,
  date varchar(255) not null,
  expense_id varchar(255),
  created_at timestamptz not null default now()
);

alter table public.splits
  add column if not exists shares jsonb;

create index if not exists splits_user_date_idx
  on public.splits (user_id, date desc, created_at desc);

-- Settlements: 'received' = person paid me, 'paid' = I paid person.
create table if not exists public.settlements (
  id bigserial primary key,
  user_id varchar(255) not null,
  person varchar(255) not null,
  amount decimal(12, 2) not null check (amount > 0),
  direction varchar(16) not null check (direction in ('received', 'paid')),
  date varchar(255) not null,
  created_at timestamptz not null default now()
);

create index if not exists settlements_user_date_idx
  on public.settlements (user_id, date desc, created_at desc);

-- Optional hardening if these tables are exposed through Supabase PostgREST:
-- enable RLS and add no anon/authenticated policies. The server-side Postgres
-- connection used by this app is responsible for per-user filtering.
-- alter table public.expenses enable row level security;
-- alter table public.settings enable row level security;
-- alter table public.splits enable row level security;
-- alter table public.settlements enable row level security;
