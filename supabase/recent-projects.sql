create table if not exists public.song_projects (
  video_id text primary key check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(btrim(title)) between 1 and 300),
  artist text not null check (char_length(btrim(artist)) between 1 and 150),
  artist_url text,
  created_at timestamptz not null default now()
);

alter table public.song_projects enable row level security;

revoke all on table public.song_projects from public, anon, authenticated;
grant select on table public.song_projects to anon, authenticated;
grant insert on table public.song_projects to authenticated;
grant update on table public.song_projects to authenticated;

drop policy if exists "Anyone can read recent song projects" on public.song_projects;
create policy "Anyone can read recent song projects"
  on public.song_projects for select
  to anon, authenticated
  using (true);

drop policy if exists "Site owner can post recent song projects" on public.song_projects;
create policy "Site owner can post recent song projects"
  on public.song_projects for insert
  to authenticated
  with check (lower(auth.jwt() ->> 'email') = 'info@jomwanjes.com');

drop policy if exists "Site owner can edit recent song projects" on public.song_projects;
create policy "Site owner can edit recent song projects"
  on public.song_projects for update
  to authenticated
  using (lower(auth.jwt() ->> 'email') = 'info@jomwanjes.com')
  with check (lower(auth.jwt() ->> 'email') = 'info@jomwanjes.com');

