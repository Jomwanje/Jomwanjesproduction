revoke update on public.song_reviews from public, anon, authenticated;
grant update (approved) on public.song_reviews to authenticated;
revoke delete on public.song_reviews from public, anon, authenticated;
grant delete on public.song_reviews to authenticated;

drop policy if exists "Site owner can read all song reviews" on public.song_reviews;
create policy "Site owner can read all song reviews"
  on public.song_reviews for select
  to authenticated
  using (lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com');

drop policy if exists "Site owner can approve pending song reviews" on public.song_reviews;
create policy "Site owner can approve pending song reviews"
  on public.song_reviews for update
  to authenticated
  using (
    lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com'
    and approved = false
  )
  with check (
    lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com'
    and approved = true
  );

drop policy if exists "Site owner can delete song reviews" on public.song_reviews;
create policy "Site owner can delete song reviews"
  on public.song_reviews for delete
  to authenticated
  using (lower(auth.jwt() ->> 'email') = 'jomwanjegachui@gmail.com');
