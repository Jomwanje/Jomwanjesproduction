create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 5 and 160),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120),
  excerpt text not null check (char_length(btrim(excerpt)) between 20 and 400),
  body text not null check (char_length(btrim(body)) between 100 and 30000),
  source_url text not null default ''
    check (char_length(source_url) <= 2048 and (source_url = '' or source_url ~* '^https://')),
  category text not null default 'Business tips'
    check (char_length(btrim(category)) between 2 and 50),
  image_paths text[] not null default '{}'
    check (cardinality(image_paths) <= 8),
  published boolean not null default false,
  published_at timestamptz,
  check (not published or published_at is not null),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists blog_posts_published_at_idx
  on public.blog_posts (published_at desc)
  where published = true;

create or replace function public.update_blog_post_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists update_blog_post_updated_at on public.blog_posts;
create trigger update_blog_post_updated_at
  before update on public.blog_posts
  for each row execute function public.update_blog_post_updated_at();

alter table public.blog_posts enable row level security;
revoke all on table public.blog_posts from public, anon, authenticated;
grant select on table public.blog_posts to anon, authenticated;
grant insert, update, delete on table public.blog_posts to authenticated;

drop policy if exists "Anyone can read published blog posts" on public.blog_posts;
create policy "Anyone can read published blog posts"
  on public.blog_posts for select
  to anon, authenticated
  using (published or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com');

drop policy if exists "Site owner can create blog posts" on public.blog_posts;
create policy "Site owner can create blog posts"
  on public.blog_posts for insert
  to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com');

drop policy if exists "Site owner can update blog posts" on public.blog_posts;
create policy "Site owner can update blog posts"
  on public.blog_posts for update
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com');

drop policy if exists "Site owner can delete blog posts" on public.blog_posts;
create policy "Site owner can delete blog posts"
  on public.blog_posts for delete
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'blog-post-images',
  'blog-post-images',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can view blog post photos" on storage.objects;
create policy "Anyone can view blog post photos"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'blog-post-images');

drop policy if exists "Site owner can upload blog post photos" on storage.objects;
create policy "Site owner can upload blog post photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'blog-post-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
  );

drop policy if exists "Site owner can delete blog post photos" on storage.objects;
create policy "Site owner can delete blog post photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'blog-post-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
  );
