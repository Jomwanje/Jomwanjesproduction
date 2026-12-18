create table if not exists public.song_reviews (
  id uuid primary key default gen_random_uuid(),
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(btrim(comment)) between 3 and 1000),
  is_artist boolean not null default false,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists song_reviews_approved_video_idx
  on public.song_reviews (video_id, created_at desc)
  where approved = true;

create table if not exists public.song_review_reactions (
  review_id uuid not null references public.song_reviews (id) on delete cascade,
  visitor_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (review_id, visitor_id)
);

alter table public.song_reviews enable row level security;
alter table public.song_review_reactions enable row level security;

grant select, insert on public.song_reviews to anon, authenticated;
grant select, insert on public.song_review_reactions to anon, authenticated;

drop policy if exists "Anyone can read approved song reviews" on public.song_reviews;
create policy "Anyone can read approved song reviews"
  on public.song_reviews for select
  to anon, authenticated
  using (approved = true);

drop policy if exists "Anyone can submit pending song reviews" on public.song_reviews;
create policy "Anyone can submit pending song reviews"
  on public.song_reviews for insert
  to anon, authenticated
  with check (approved = false);

drop policy if exists "Anyone can read reactions on approved reviews" on public.song_review_reactions;
create policy "Anyone can read reactions on approved reviews"
  on public.song_review_reactions for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.song_reviews
      where song_reviews.id = song_review_reactions.review_id
        and song_reviews.approved = true
    )
  );

drop policy if exists "Anyone can react to approved reviews" on public.song_review_reactions;
create policy "Anyone can react to approved reviews"
  on public.song_review_reactions for insert
  to anon, authenticated
  with check (
    exists (
      select 1
      from public.song_reviews
      where song_reviews.id = song_review_reactions.review_id
        and song_reviews.approved = true
    )
  );
