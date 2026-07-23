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
