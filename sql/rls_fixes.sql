-- SiteLine — RLS policy fixes
-- Run AFTER sql/schema.sql (and before/after the others — order-independent).
--
-- Why this file exists: schema.sql enables RLS on several tables but the client
-- writes to them without matching INSERT policies, and site_members has no
-- SELECT policy at all — which makes the subqueries in every other policy
-- (select site_id from site_members ...) return zero rows, so the whole app
-- looks empty. The naive fix (a site_members policy that references sites)
-- causes infinite recursion because sites' policy references site_members.
--
-- Fix: SECURITY DEFINER helper functions (they bypass RLS internally, breaking
-- the recursion), plus the missing INSERT/UPDATE policies.
-- NOTE: not yet executed against a live DB — review before running.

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
-- profiles  (FIX infinite recursion, error 42P17)
-- The original policy in schema.sql queries `profiles` inside a `profiles`
-- policy, which recurses. Replace it with the SECURITY DEFINER helper.
-- =========================
drop policy if exists "view company profiles" on profiles;
create policy "view company profiles" on profiles
  for select using ( company_id = public.my_company() );

-- =========================
-- site_members  (CRITICAL — unblocks every other policy)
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
-- Admins can SEE every site in their company (the schema.sql SELECT policy only
-- shows sites you're a site_members row for, which hides freshly-created sites).
create policy "admin view company sites" on sites
  for select using ( public.is_admin() and company_id = public.my_company() );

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
-- storage.objects  (uploads to the 'site-files' bucket)
-- "Public" bucket only grants public READ; uploading is an INSERT into
-- storage.objects and needs its own policy or every upload is rejected.
-- =========================
create policy "site-files upload" on storage.objects
  for insert to authenticated with check ( bucket_id = 'site-files' );
create policy "site-files read" on storage.objects
  for select to authenticated using ( bucket_id = 'site-files' );
create policy "site-files update" on storage.objects
  for update to authenticated using ( bucket_id = 'site-files' );

-- =========================
-- companies  (was missing RLS entirely)
-- =========================
alter table companies enable row level security;
create policy "view own company" on companies
  for select using ( id = public.my_company() );
-- (Company creation stays a service-role / SQL-editor bootstrap step.)
