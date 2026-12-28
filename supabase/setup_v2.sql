-- Turbo Games: setup part 2 (accounts, likes, saves, views, submissions, earnings).
-- Run ONCE in Supabase > SQL Editor > New query, AFTER setup.sql. Safe to run again.
-- Nothing to edit in this file (the admin email is already inside is_admin() from setup.sql).

-- 1) Extra columns on games -------------------------------------------------------
alter table public.games add column if not exists views bigint not null default 0;
alter table public.games add column if not exists likes bigint not null default 0;

-- 2) Helper: email of the logged-in user ----------------------------------------------
create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;
grant execute on function public.my_email() to anon, authenticated;

-- 3) Tables ---------------------------------------------------------------------------
create table if not exists public.game_owners (
  game_id     text primary key references public.games(id) on delete cascade,
  owner_email text not null check (length(owner_email) between 5 and 200)
);
create table if not exists public.game_daily_views (
  game_id text not null references public.games(id) on delete cascade,
  day     date not null default current_date,
  views   bigint not null default 0,
  primary key (game_id, day)
);
create table if not exists public.game_likes (
  game_id    text not null references public.games(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create table if not exists public.game_saves (
  game_id    text not null references public.games(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (game_id, user_id)
);
create table if not exists public.submissions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  user_email  text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  game_name   text not null check (length(game_name) between 1 and 100),
  category    text not null default 'Other',
  whatsapp    text not null check (length(whatsapp) between 6 and 30),
  description text not null default '' check (length(description) <= 1000),
  link        text not null default '' check (link = '' or link ~* '^https://'),
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note  text not null default '',
  game_id     text references public.games(id) on delete set null,
  created_at  timestamptz not null default now()
);
create table if not exists public.credits (
  id         uuid primary key default gen_random_uuid(),
  user_email text not null,
  game_id    text references public.games(id) on delete set null,
  kind       text not null default 'credit' check (kind in ('credit','payout')),
  amount     numeric(12,2) not null check (amount > 0),
  note       text not null default '',
  created_at timestamptz not null default now()
);

-- 4) Functions / triggers ---------------------------------------------------------------
create or replace function public.record_view(p_game text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.games where id = p_game and published) then return; end if;
  update public.games set views = views + 1 where id = p_game;
  insert into public.game_daily_views (game_id, day, views) values (p_game, current_date, 1)
  on conflict (game_id, day) do update set views = public.game_daily_views.views + 1;
end $$;
grant execute on function public.record_view(text) to anon, authenticated;

create or replace function public.bump_likes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then update public.games set likes = likes + 1 where id = new.game_id;
  elsif tg_op = 'DELETE' then update public.games set likes = greatest(likes - 1, 0) where id = old.game_id; end if;
  return null;
end $$;
drop trigger if exists game_likes_count on public.game_likes;
create trigger game_likes_count after insert or delete on public.game_likes
  for each row execute function public.bump_likes();

create or replace function public.limit_submissions() returns trigger
language plpgsql as $$
begin
  if (select count(*) from public.submissions where user_id = new.user_id and status = 'pending') >= 5 then
    raise exception 'You already have 5 pending requests. Please wait for a reply.';
  end if;
  return new;
end $$;
drop trigger if exists submissions_limit on public.submissions;
create trigger submissions_limit before insert on public.submissions
  for each row execute function public.limit_submissions();

-- 5) Row Level Security -----------------------------------------------------------------
alter table public.game_owners      enable row level security;
alter table public.game_daily_views enable row level security;
alter table public.game_likes       enable row level security;
alter table public.game_saves       enable row level security;
alter table public.submissions      enable row level security;
alter table public.credits          enable row level security;

drop policy if exists "owners read"  on public.game_owners;
drop policy if exists "owners admin" on public.game_owners;
create policy "owners read"  on public.game_owners for select using (public.is_admin() or lower(owner_email) = public.my_email());
create policy "owners admin" on public.game_owners for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "daily read" on public.game_daily_views;
create policy "daily read" on public.game_daily_views for select using (
  public.is_admin() or exists (select 1 from public.game_owners o
    where o.game_id = game_daily_views.game_id and lower(o.owner_email) = public.my_email()));

drop policy if exists "likes select" on public.game_likes;
drop policy if exists "likes insert" on public.game_likes;
drop policy if exists "likes delete" on public.game_likes;
create policy "likes select" on public.game_likes for select using (user_id = auth.uid());
create policy "likes insert" on public.game_likes for insert with check (user_id = auth.uid());
create policy "likes delete" on public.game_likes for delete using (user_id = auth.uid());

drop policy if exists "saves select" on public.game_saves;
drop policy if exists "saves insert" on public.game_saves;
drop policy if exists "saves delete" on public.game_saves;
create policy "saves select" on public.game_saves for select using (user_id = auth.uid());
create policy "saves insert" on public.game_saves for insert with check (user_id = auth.uid());
create policy "saves delete" on public.game_saves for delete using (user_id = auth.uid());

drop policy if exists "sub select" on public.submissions;
drop policy if exists "sub insert" on public.submissions;
drop policy if exists "sub update" on public.submissions;
drop policy if exists "sub delete" on public.submissions;
create policy "sub select" on public.submissions for select using (user_id = auth.uid() or public.is_admin());
create policy "sub insert" on public.submissions for insert with check (user_id = auth.uid() and user_email = public.my_email());
create policy "sub update" on public.submissions for update using (public.is_admin()) with check (public.is_admin());
create policy "sub delete" on public.submissions for delete using (public.is_admin() or (user_id = auth.uid() and status = 'pending'));

drop policy if exists "credits read"  on public.credits;
drop policy if exists "credits admin" on public.credits;
create policy "credits read"  on public.credits for select using (public.is_admin() or lower(user_email) = public.my_email());
create policy "credits admin" on public.credits for all using (public.is_admin()) with check (public.is_admin());

-- 6) Permissions for the Data API (RLS above still decides who can do what) --------------
grant select on public.game_owners, public.game_daily_views to authenticated;
grant insert, update, delete on public.game_owners to authenticated;
grant select, insert, delete on public.game_likes, public.game_saves to authenticated;
grant select, insert, update, delete on public.submissions, public.credits to authenticated;
