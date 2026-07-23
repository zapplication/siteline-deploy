-- SiteLine — combined setup script (run top to bottom in Supabase SQL Editor)
-- Generated from: schema.sql, rls_fixes.sql, auth_trigger.sql, push_subscriptions.sql, tasks.sql

-- ============================================================
-- FILE: schema.sql
-- ============================================================
-- SiteLine MVP Schema (Supabase / Postgres)
-- Phase 1: 1:1 chat, site-based shared feeds, file sharing, call recording + AI minutes
-- Phase 2: multi-person group chat (separate from site feeds)

-- =========================
-- COMPANIES
-- =========================
create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

-- =========================
-- USERS (extends Supabase auth.users)
-- =========================
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references companies(id) on delete cascade,
  full_name text not null,
  phone text,
  role text not null default 'crew', -- 'admin' | 'crew'
  created_at timestamptz default now()
);

-- =========================
-- SITES (job-site spaces)
-- =========================
create table sites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete cascade,
  name text not null,
  address text,
  status text not null default 'active', -- 'active' | 'archived'
  created_at timestamptz default now()
);

-- =========================
-- SITE MEMBERS (who is assigned to which site)
-- =========================
create table site_members (
  site_id uuid references sites(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  added_at timestamptz default now(),
  primary key (site_id, user_id)
);

-- =========================
-- MESSAGES
-- Shared site feed: site_id set, recipient_id null
-- 1:1 DM: site_id null, recipient_id set
-- =========================
create table messages (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id) on delete cascade,
  sender_id uuid references profiles(id) on delete cascade,
  recipient_id uuid references profiles(id) on delete cascade,
  content text,
  type text not null default 'text', -- 'text' | 'file' | 'voice_note' | 'system'
  created_at timestamptz default now(),

  constraint message_target check (
    (site_id is not null and recipient_id is null)
    or (site_id is null and recipient_id is not null)
  )
);

create index idx_messages_site on messages(site_id, created_at);
create index idx_messages_dm on messages(sender_id, recipient_id, created_at);

-- =========================
-- FILES (attachments to messages)
-- =========================
create table files (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references messages(id) on delete cascade,
  storage_path text not null, -- Supabase Storage path
  file_type text, -- 'image' | 'pdf' | 'audio' | 'other'
  file_name text,
  uploaded_by uuid references profiles(id),
  created_at timestamptz default now()
);

-- =========================
-- CALLS
-- Site call: site_id set, dm participants null
-- 1:1 call: site_id null, participants[2]
-- =========================
create table calls (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id) on delete cascade,
  participants uuid[] not null, -- array of profile ids
  started_at timestamptz default now(),
  ended_at timestamptz,
  recording_url text,
  transcript text,
  minutes jsonb, -- structured output: { summary, decisions, action_items }
  minutes_generated_at timestamptz
);

create index idx_calls_site on calls(site_id, started_at);

-- =========================
-- MESSAGE MENTIONS (@mentions / urgent flags)
-- =========================
create table message_mentions (
  message_id uuid references messages(id) on delete cascade,
  mentioned_user_id uuid references profiles(id) on delete cascade,
  is_urgent boolean default false,
  created_at timestamptz default now(),
  primary key (message_id, mentioned_user_id)
);

create index idx_mentions_user on message_mentions(mentioned_user_id, created_at);

-- =========================
-- MESSAGE READS (read receipts / "seen by")
-- =========================
create table message_reads (
  message_id uuid references messages(id) on delete cascade,
  user_id uuid references profiles(id) on delete cascade,
  read_at timestamptz default now(),
  primary key (message_id, user_id)
);

-- =========================
-- DAILY LOGS (voice note -> structured site update via AI, reuses SiteCheck pipeline)
-- =========================
create table daily_logs (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id) on delete cascade,
  created_by uuid references profiles(id),
  voice_note_path text, -- Supabase Storage path to raw audio
  transcript text,
  summary jsonb, -- structured output: { progress, issues, photos_ref[], next_steps }
  log_date date not null default current_date,
  created_at timestamptz default now()
);

create index idx_daily_logs_site on daily_logs(site_id, log_date);

-- =========================
-- TRANSLATIONS (optional per-message translation cache)
-- =========================
create table message_translations (
  message_id uuid references messages(id) on delete cascade,
  language_code text not null, -- e.g. 'zu', 'xh', 'af', 'en'
  translated_content text not null,
  created_at timestamptz default now(),
  primary key (message_id, language_code)
);

-- =========================
-- RLS (Row Level Security) â€” basic policies
-- =========================
alter table profiles enable row level security;
alter table sites enable row level security;
alter table site_members enable row level security;
alter table messages enable row level security;
alter table files enable row level security;
alter table calls enable row level security;

-- Users can see other profiles in their company
create policy "view company profiles" on profiles
  for select using (
    company_id = (select company_id from profiles where id = auth.uid())
  );

-- Users can see sites they're a member of
create policy "view assigned sites" on sites
  for select using (
    id in (select site_id from site_members where user_id = auth.uid())
  );

-- Site feed messages: visible to site members
create policy "view site messages" on messages
  for select using (
    site_id in (select site_id from site_members where user_id = auth.uid())
    or sender_id = auth.uid()
    or recipient_id = auth.uid()
  );

create policy "send messages" on messages
  for insert with check (
    sender_id = auth.uid()
    and (
      site_id is null
      or site_id in (select site_id from site_members where user_id = auth.uid())
    )
  );

-- Files inherit message visibility via join (handled in app layer / view)

-- Calls: visible to participants or site members
create policy "view calls" on calls
  for select using (
    auth.uid() = any(participants)
    or site_id in (select site_id from site_members where user_id = auth.uid())
  );

-- Daily logs: visible to site members
alter table daily_logs enable row level security;
create policy "view daily logs" on daily_logs
  for select using (
    site_id in (select site_id from site_members where user_id = auth.uid())
  );

-- Mentions: visible to the mentioned user or message sender
alter table message_mentions enable row level security;
create policy "view mentions" on message_mentions
  for select using (
    mentioned_user_id = auth.uid()
    or message_id in (select id from messages where sender_id = auth.uid())
  );

-- Read receipts: visible to anyone who can see the message
alter table message_reads enable row level security;
create policy "view read receipts" on message_reads
  for select using (
    message_id in (
      select id from messages
      where site_id in (select site_id from site_members where user_id = auth.uid())
        or sender_id = auth.uid() or recipient_id = auth.uid()
    )
  );

-- Translations: visible to anyone who can see the message
alter table message_translations enable row level security;
create policy "view translations" on message_translations
  for select using (
    message_id in (
      select id from messages
      where site_id in (select site_id from site_members where user_id = auth.uid())
        or sender_id = auth.uid() or recipient_id = auth.uid()
    )
  );


-- ============================================================
-- FILE: rls_fixes.sql
-- ============================================================
-- SiteLine â€” RLS policy fixes
-- Run AFTER sql/schema.sql (and before/after the others â€” order-independent).
--
-- Why this file exists: schema.sql enables RLS on several tables but the client
-- writes to them without matching INSERT policies, and site_members has no
-- SELECT policy at all â€” which makes the subqueries in every other policy
-- (select site_id from site_members ...) return zero rows, so the whole app
-- looks empty. The naive fix (a site_members policy that references sites)
-- causes infinite recursion because sites' policy references site_members.
--
-- Fix: SECURITY DEFINER helper functions (they bypass RLS internally, breaking
-- the recursion), plus the missing INSERT/UPDATE policies.
-- NOTE: not yet executed against a live DB â€” review before running.

-- =========================
-- Helper functions (bypass RLS internally -> no recursion)
-- =========================
create or replace function public.my_company()
  returns uuid language sql stable security definer set search_path = public as $$
  select company_id from profiles where id = auth.uid()
$$;

create or replace function public.is_admin()
  returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin')
$$;

create or replace function public.is_site_member(_site uuid)
  returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from site_members where site_id = _site and user_id = auth.uid()
  )
$$;

-- =========================
-- site_members  (CRITICAL â€” unblocks every other policy)
-- =========================
-- Any member of a site can see that site's membership list.
create policy "view site memberships" on site_members
  for select using ( public.is_site_member(site_id) );

-- Admins manage crew assignments.
create policy "admin insert members" on site_members
  for insert with check ( public.is_admin() );
create policy "admin delete members" on site_members
  for delete using ( public.is_admin() );

-- =========================
-- sites  (admin create / archive)
-- =========================
create policy "admin insert sites" on sites
  for insert with check ( public.is_admin() and company_id = public.my_company() );
create policy "admin update sites" on sites
  for update using ( public.is_admin() and company_id = public.my_company() );

-- =========================
-- files  (visible if you can see the parent message; uploader can insert)
-- =========================
create policy "view files" on files
  for select using ( message_id in (select id from messages) );  -- messages RLS filters this
create policy "insert files" on files
  for insert with check ( uploaded_by = auth.uid() );

-- =========================
-- message_reads  (upsert own read receipts)
-- =========================
create policy "insert own reads" on message_reads
  for insert with check ( user_id = auth.uid() );
create policy "update own reads" on message_reads
  for update using ( user_id = auth.uid() );

-- =========================
-- message_mentions  (sender of the message inserts mentions)
-- =========================
create policy "insert mentions" on message_mentions
  for insert with check (
    message_id in (select id from messages where sender_id = auth.uid())
  );

-- =========================
-- calls  (participant or site member can start/update)
-- =========================
create policy "insert calls" on calls
  for insert with check (
    auth.uid() = any(participants) or public.is_site_member(site_id)
  );
create policy "update calls" on calls
  for update using (
    auth.uid() = any(participants) or public.is_site_member(site_id)
  );

-- =========================
-- companies  (was missing RLS entirely)
-- =========================
alter table companies enable row level security;
create policy "view own company" on companies
  for select using ( id = public.my_company() );
-- (Company creation stays a service-role / SQL-editor bootstrap step.)


-- ============================================================
-- FILE: auth_trigger.sql
-- ============================================================
-- Auto-create a `profiles` row when a new auth.users row is created.
-- Reads company_id and full_name from user metadata, set during invite
-- via supabase.auth.signInWithOtp({ email, options: { data: {...} } }).
-- New users default to role 'crew'; promote to 'admin' manually in the
-- profiles table or via a future admin UI action.

create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, company_id, full_name, role)
  values (
    new.id,
    (new.raw_user_meta_data->>'company_id')::uuid,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    'crew'
  )
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Note: the FIRST user for a company (the admin) won't have a company_id
-- in metadata yet, since the company doesn't exist. Recommended bootstrap:
-- 1. Manually create a row in `companies`.
-- 2. Sign up the first admin user normally (profile created with null company_id).
-- 3. Manually update that profile: set company_id and role = 'admin'.
-- From there, that admin can invite others with company_id pre-filled.


-- ============================================================
-- FILE: push_subscriptions.sql
-- ============================================================
-- push_subscriptions: stores Web Push subscriptions per user
-- Run this in Supabase SQL editor alongside schema.sql

create table push_subscriptions (
  user_id uuid primary key references profiles(id) on delete cascade,
  subscription text not null, -- JSON stringified PushSubscription
  updated_at timestamptz default now()
);

alter table push_subscriptions enable row level security;

-- Only the owning user can read/write their own subscription
create policy "manage own subscription" on push_subscriptions
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());


-- ============================================================
-- FILE: tasks.sql
-- ============================================================
-- SiteLine Tasks Schema
-- Run this in Supabase SQL editor after schema.sql

-- =========================
-- TASKS (per site checklist)
-- =========================
create table tasks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references sites(id) on delete cascade,
  created_by uuid references profiles(id),
  assigned_to uuid references profiles(id),
  title text not null,
  status text not null default 'open', -- 'open' | 'done'
  source text default 'manual', -- 'manual' | 'minutes' (auto-created from call minutes)
  call_id uuid references calls(id) on delete set null, -- if sourced from a call
  due_date date,
  completed_at timestamptz,
  created_at timestamptz default now()
);

create index idx_tasks_site on tasks(site_id, status, created_at);
create index idx_tasks_assigned on tasks(assigned_to, status);

alter table tasks enable row level security;

-- Site members can view all tasks on their sites
create policy "view site tasks" on tasks
  for select using (
    site_id in (select site_id from site_members where user_id = auth.uid())
  );

-- Site members can create tasks on their sites
create policy "create site tasks" on tasks
  for insert with check (
    site_id in (select site_id from site_members where user_id = auth.uid())
    and created_by = auth.uid()
  );

-- Site members can update tasks on their sites (tick off, reassign)
create policy "update site tasks" on tasks
  for update using (
    site_id in (select site_id from site_members where user_id = auth.uid())
  );


