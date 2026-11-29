-- ===========================================================================
-- EXELYN AI — Row Level Security for Supabase Postgres
-- Run this AFTER `prisma db push` / `prisma migrate deploy`.
-- Prisma connects as the database owner and bypasses RLS; these policies
-- protect direct access through the Supabase anon/authenticated keys.
-- ===========================================================================

-- ---------------------------------------------------------------- users
alter table public.app_users enable row level security;

drop policy if exists users_select_own on public.app_users;
create policy users_select_own on public.app_users
  for select using (auth.uid() = id);

drop policy if exists users_update_own on public.app_users;
create policy users_update_own on public.app_users
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- ------------------------------------------------------- user_settings
-- Settings (including quota and encrypted BYOK keys) are read/written only by
-- the server through Prisma. RLS enabled with no policies = deny all.
alter table public.user_settings enable row level security;
drop policy if exists user_settings_select_own on public.user_settings;
drop policy if exists user_settings_update_own on public.user_settings;

-- ---------------------------------------------------------- user_usage
alter table public.user_usage enable row level security;

drop policy if exists user_usage_select_own on public.user_usage;
create policy user_usage_select_own on public.user_usage
  for select using (auth.uid() = user_id);

-- ------------------------------------- user_credentials / service_tokens
-- Encrypted provider tokens and service tokens must never be readable from
-- the browser. RLS enabled with no policies = deny all for anon/authenticated.
alter table public.user_credentials enable row level security;
alter table public.service_tokens enable row level security;
alter table public.realtime_events enable row level security;

-- ------------------------------------------------------------- projects
alter table public.projects enable row level security;

drop policy if exists projects_owner_all on public.projects;
create policy projects_owner_all on public.projects
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- -------------------------------------------------- project child tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'messages',
    'sessions',
    'project_service_connections',
    'env_vars',
    'commits',
    'tool_usages',
    'user_requests',
    'project_files'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('drop policy if exists %I on public.%I', tbl || '_owner_all', tbl);
    execute format(
      'create policy %I on public.%I for all using (exists (select 1 from public.projects p where p.id = %I.project_id and p.user_id = auth.uid())) with check (exists (select 1 from public.projects p where p.id = %I.project_id and p.user_id = auth.uid()))',
      tbl || '_owner_all', tbl, tbl, tbl
    );
  end loop;
end $$;

-- ------------------------------------------------------- signup trigger
-- Keeps public.app_users in sync with auth.users even when the OAuth callback
-- is interrupted, and seeds the per-user settings/usage rows. Safe to rerun.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- created_at/updated_at have no DB default (@updatedAt is client-side only)
  insert into public.app_users (id, email, github_login, display_name, avatar_url, created_at, updated_at)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'user_name', new.raw_user_meta_data ->> 'preferred_username'),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url',
    now(),
    now()
  )
  on conflict (id) do update
    set email = coalesce(excluded.email, public.app_users.email),
        github_login = coalesce(excluded.github_login, public.app_users.github_login),
        display_name = coalesce(excluded.display_name, public.app_users.display_name),
        avatar_url = coalesce(excluded.avatar_url, public.app_users.avatar_url),
        updated_at = now();

  insert into public.user_settings (id, user_id, created_at, updated_at)
  values (gen_random_uuid()::text, new.id, now(), now())
  on conflict (user_id) do nothing;

  insert into public.user_usage (id, user_id, created_at, updated_at)
  values (gen_random_uuid()::text, new.id, now(), now())
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update on auth.users
  for each row execute function public.handle_new_user();

-- --------------------------------------------------- auth.users linkage
-- app_users mirrors auth.users. Without this FK, deleting a Supabase auth user
-- leaves an orphan profile (and its settings/usage) behind.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'app_users_id_fkey' and conrelid = 'public.app_users'::regclass
  ) then
    alter table public.app_users
      add constraint app_users_id_fkey
      foreign key (id) references auth.users (id) on delete cascade;
  end if;
end $$;

-- ------------------------------------------------------- llm_usage_events
-- Per-request usage ledger. Server-only: RLS with no policies denies
-- anon/authenticated, so the anon key cannot read other accounts' usage
-- through PostgREST. Prisma connects as the owner and is unaffected.
alter table public.llm_usage_events enable row level security;
revoke all on table public.llm_usage_events from anon, authenticated;

-- Prisma's migration bookkeeping is not application data either.
alter table public._prisma_migrations enable row level security;
revoke all on table public._prisma_migrations from anon, authenticated;
