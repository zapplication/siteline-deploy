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
-- RLS (Row Level Security) — basic policies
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
