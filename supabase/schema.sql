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

-- Optional hardening if these tables are exposed through Supabase PostgREST:
-- enable RLS and add no anon/authenticated policies. The server-side Postgres
-- connection used by this app is responsible for per-user filtering.
-- alter table public.expenses enable row level security;
-- alter table public.settings enable row level security;
