-- Allow a Team Rewards inviter to view and participate in their invitees' project conversations.
drop policy if exists "Clients and company read conversations" on public.client_conversations;
drop policy if exists "Clients, company and inviters read conversations" on public.client_conversations;
create policy "Clients and company read conversations"
  on public.client_conversations for select to authenticated
  using (
    client_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
  );

drop function if exists public.get_team_member_conversations();
create or replace function public.get_team_member_conversations()
returns table (
  id uuid,
  client_id uuid,
  subject text,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.client_id, c.subject, c.created_at, c.updated_at
  from public.client_conversations c
  join public.client_profiles p on p.user_id = c.client_id
  where p.referred_by = auth.uid()
  order by c.updated_at desc;
$$;

revoke all on function public.get_team_member_conversations() from public, anon;
grant execute on function public.get_team_member_conversations() to authenticated;

drop policy if exists "Clients and company read conversation messages" on public.client_messages;
drop policy if exists "Clients, company and inviters read conversation messages" on public.client_messages;
create policy "Clients, company and inviters read conversation messages"
  on public.client_messages for select to authenticated
  using (
    exists (
      select 1
      from public.client_conversations c
      where c.id = client_messages.conversation_id
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
          or exists (
            select 1
            from public.client_profiles profile
            where profile.user_id = c.client_id
              and profile.referred_by = auth.uid()
          )
        )
    )
  );

drop policy if exists "Conversation participants send messages" on public.client_messages;
create policy "Conversation participants send messages"
  on public.client_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and exists (
      select 1
      from public.client_conversations c
      where c.id = client_messages.conversation_id
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
          or exists (
            select 1
            from public.client_profiles profile
            where profile.user_id = c.client_id
              and profile.referred_by = auth.uid()
          )
        )
    )
    and (
      attachment_path is null
      or (
        attachment_path like auth.uid()::text || '/%'
        and file_name is not null
        and file_size is not null
        and file_size > 0
        and file_size <= 1073741824
        and content_type is not null
      )
    )
  );

drop policy if exists "Conversation participants upload private files" on storage.objects;
create policy "Conversation participants upload private files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-files'
    and split_part(name, '/', 1) = auth.uid()::text
    and exists (
      select 1
      from public.client_conversations c
      where c.id::text = split_part(name, '/', 2)
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
          or exists (
            select 1
            from public.client_profiles profile
            where profile.user_id = c.client_id
              and profile.referred_by = auth.uid()
          )
        )
    )
  );

drop policy if exists "Conversation participants read private files" on storage.objects;
create policy "Conversation participants read private files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'client-files'
    and exists (
      select 1
      from public.client_conversations c
      where c.id::text = split_part(name, '/', 2)
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
          or exists (
            select 1
            from public.client_profiles profile
            where profile.user_id = c.client_id
              and profile.referred_by = auth.uid()
          )
        )
    )
  );
