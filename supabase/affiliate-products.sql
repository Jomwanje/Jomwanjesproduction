create table if not exists public.affiliate_products (
  id uuid primary key default gen_random_uuid(),
  title text not null constraint affiliate_products_title_check
    check (char_length(btrim(title)) between 2 and 1000),
  description text not null default '' check (char_length(description) <= 1000),
  category text not null check (char_length(btrim(category)) between 2 and 40),
  price_label text not null default '' check (char_length(price_label) <= 80),
  jumia_url text not null constraint affiliate_products_jumia_url_check
    check (jumia_url ~* '^https://(([a-z0-9-]+\.)*jumia\.co\.ke|(www\.)?jmia\.io)(/|$)'),
  image_paths text[] not null check (cardinality(image_paths) between 1 and 8),
  created_at timestamptz not null default now()
);

alter table public.affiliate_products
  drop constraint if exists affiliate_products_title_check;
alter table public.affiliate_products
  add constraint affiliate_products_title_check
  check (char_length(btrim(title)) between 2 and 1000);

alter table public.affiliate_products
  drop constraint if exists affiliate_products_jumia_url_check;
alter table public.affiliate_products
  add constraint affiliate_products_jumia_url_check
  check (jumia_url ~* '^https://(([a-z0-9-]+\.)*jumia\.co\.ke|(www\.)?jmia\.io)(/|$)');

alter table public.affiliate_products enable row level security;
revoke all on table public.affiliate_products from public, anon, authenticated;
grant select on table public.affiliate_products to anon, authenticated;
grant insert, delete on table public.affiliate_products to authenticated;

drop policy if exists "Anyone can read Jumia affiliate products" on public.affiliate_products;
create policy "Anyone can read Jumia affiliate products"
  on public.affiliate_products for select
  to anon, authenticated
  using (true);

drop policy if exists "Site owner can post Jumia affiliate products" on public.affiliate_products;
create policy "Site owner can post Jumia affiliate products"
  on public.affiliate_products for insert
  to authenticated
  with check (lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com');

drop policy if exists "Site owner can delete Jumia affiliate products" on public.affiliate_products;
create policy "Site owner can delete Jumia affiliate products"
  on public.affiliate_products for delete
  to authenticated
  using (lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'shop-product-images',
  'shop-product-images',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can view Jumia product photos" on storage.objects;
create policy "Anyone can view Jumia product photos"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'shop-product-images');

drop policy if exists "Site owner can upload Jumia product photos" on storage.objects;
create policy "Site owner can upload Jumia product photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'shop-product-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com'
  );

drop policy if exists "Site owner can delete Jumia product photos" on storage.objects;
create policy "Site owner can delete Jumia product photos"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'shop-product-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com'
  );
