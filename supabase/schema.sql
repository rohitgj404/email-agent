-- Job Mail Agent schema. Run this once in the Supabase SQL Editor.

create table if not exists public.accounts (
  id integer primary key check (id = 1),
  email text not null,
  refresh_token text not null,
  access_token text not null,
  access_token_expires_at timestamptz not null,
  scan_cursor_ms bigint,
  last_scan_at timestamptz,
  last_scan_found integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.updates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  gmail_message_id text not null unique,
  gmail_thread_id text,
  update_type text not null check (update_type in ('applied', 'interview', 'assessment', 'offer', 'rejected', 'follow_up')),
  role text,
  location text,
  summary text not null,
  next_steps text,
  subject text,
  from_name text,
  from_email text,
  received_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists updates_company_id_idx on public.updates (company_id);
create index if not exists updates_received_at_idx on public.updates (received_at desc);

create table if not exists public.processed_emails (
  gmail_message_id text primary key,
  outcome text not null,
  processed_at timestamptz not null default now()
);

-- Row level security is on and there are no policies.
-- Only the server-side service_role key can read or write these tables.
-- The public anon key gets no access.
alter table public.accounts enable row level security;
alter table public.companies enable row level security;
alter table public.updates enable row level security;
alter table public.processed_emails enable row level security;

-- The server-side service_role key needs table privileges to read and write.
grant usage on schema public to service_role;
grant all on table public.accounts, public.companies, public.updates, public.processed_emails to service_role;

-- ---------------------------------------------------------------------------
-- Schedule a scan every 30 minutes with Supabase Cron (free plan).
--
-- 1. In the Supabase Dashboard, open Database -> Extensions and enable
--    "pg_cron" and "pg_net".
-- 2. After you deploy to Vercel, replace YOUR-APP and YOUR_CRON_SECRET below.
-- 3. Run the two statements (remove the leading "--").
--
-- select cron.schedule('scan-job-emails', '*/30 * * * *', $$
--   select net.http_get(
--     url := 'https://YOUR-APP.vercel.app/api/cron/scan',
--     headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET'),
--     timeout_milliseconds := 55000
--   );
-- $$);
--
-- To check the job:   select * from cron.job;
-- To remove the job:  select cron.unschedule('scan-job-emails');
-- ---------------------------------------------------------------------------
