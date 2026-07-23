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
