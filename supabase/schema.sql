create extension if not exists citext with schema extensions;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username extensions.citext not null unique,
  created_at timestamptz not null default now(),
  constraint username_format check (username::text ~ '^[A-Za-z][A-Za-z0-9_]{2,19}$')
);

alter table public.profiles enable row level security;

grant select on public.profiles to anon, authenticated;
grant insert on public.profiles to authenticated;

create policy "Profiles are publicly readable"
on public.profiles for select
using (true);

create policy "Users can claim their own username"
on public.profiles for insert
to authenticated
with check ((select auth.uid()) = id);
