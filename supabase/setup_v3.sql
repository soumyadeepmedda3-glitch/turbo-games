-- Turbo Games: setup part 3 (users upload their game ZIP on the website).
-- Run ONCE in Supabase > SQL Editor > New query, AFTER setup_v2.sql. Safe to run again. Nothing to edit.

-- 1) Where the ZIP of a request is stored
alter table public.submissions add column if not exists zip_path text;

-- a user may only point a request at a file inside their own folder
drop policy if exists "sub insert" on public.submissions;
create policy "sub insert" on public.submissions for insert with check (
  user_id = auth.uid() and user_email = public.my_email()
  and (zip_path is null or zip_path like auth.uid()::text || '/%'));

-- 2) Private bucket for submitted ZIPs (50 MB = free-plan maximum per file)
insert into storage.buckets (id, name, public, file_size_limit)
values ('submissions', 'submissions', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "subs files insert" on storage.objects;
drop policy if exists "subs files read"   on storage.objects;
drop policy if exists "subs files delete" on storage.objects;

-- users: upload / read / delete only inside their own folder (folder name = their user id); admin: read + delete all
create policy "subs files insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'submissions' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "subs files read" on storage.objects for select to authenticated
  using (bucket_id = 'submissions' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "subs files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'submissions' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
