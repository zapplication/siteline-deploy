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
