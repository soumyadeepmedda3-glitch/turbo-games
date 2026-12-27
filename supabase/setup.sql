-- Turbo Games: Supabase setup. Run ONCE in Supabase > SQL Editor > New query.
-- BEFORE RUNNING: replace YOUR_ADMIN_EMAIL (one place, inside is_admin below) with your admin login email.

-- 1) Tables -----------------------------------------------------------------
create table if not exists public.games (
  id          text primary key check (id ~ '^[a-z0-9-]{1,60}$'),
  title       text not null,
  category    text not null default 'Other',
  description text not null default '',
  image       text not null default '' check (image = '' or image ~* '^https://'),
  kind        text not null check (kind in ('zip','external')),
  entry       text not null default 'index.html',
  url         text check (url is null or url ~* '^https://'),
  published   boolean not null default false,
  featured    boolean not null default false,
  created_at  timestamptz not null default now()
);
create table if not exists public.settings (
  key   text primary key,
  value text not null default ''
);

-- 2) Admin check (only the one admin email) -----------------------------------
create or replace function public.is_admin() returns boolean
language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = lower('YOUR_ADMIN_EMAIL')
$$;
grant execute on function public.is_admin() to anon, authenticated;

-- 3) Row Level Security -------------------------------------------------------
alter table public.games    enable row level security;
alter table public.settings enable row level security;

drop policy if exists "games read"   on public.games;
drop policy if exists "games write"  on public.games;
drop policy if exists "settings read"  on public.settings;
drop policy if exists "settings write" on public.settings;

create policy "games read"  on public.games for select using (published = true or public.is_admin());
create policy "games write" on public.games for all    using (public.is_admin()) with check (public.is_admin());
create policy "settings read"  on public.settings for select using (true);
create policy "settings write" on public.settings for all using (public.is_admin()) with check (public.is_admin());

-- 4) Storage bucket for game files + thumbnails (public read, admin write) -----
insert into storage.buckets (id, name, public, file_size_limit)
values ('games', 'games', true, 52428800)            -- 50 MB = free-plan maximum per file
on conflict (id) do update set public = true, file_size_limit = 52428800;

drop policy if exists "games files read"   on storage.objects;
drop policy if exists "games files insert" on storage.objects;
drop policy if exists "games files update" on storage.objects;
drop policy if exists "games files delete" on storage.objects;

create policy "games files read"   on storage.objects for select using (bucket_id = 'games');
create policy "games files insert" on storage.objects for insert to authenticated with check (bucket_id = 'games' and public.is_admin());
create policy "games files update" on storage.objects for update to authenticated using (bucket_id = 'games' and public.is_admin());
create policy "games files delete" on storage.objects for delete to authenticated using (bucket_id = 'games' and public.is_admin());

-- 5) Table permissions for the Data API (RLS above still decides who can do what) ---
grant usage on schema public to anon, authenticated;
grant select on public.games, public.settings to anon, authenticated;
grant insert, update, delete on public.games, public.settings to authenticated;
