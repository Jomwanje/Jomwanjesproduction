create table if not exists public.client_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  referral_code text not null unique,
  referred_by uuid references public.client_profiles (user_id),
  created_at timestamptz not null default now(),
  check (referred_by is null or referred_by <> user_id)
);

create table if not exists public.client_conversations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users (id) on delete cascade,
  subject text not null check (char_length(btrim(subject)) between 3 and 120),
  status text not null default 'new'
    check (status in ('new', 'quoted', 'in_progress', 'completed', 'cancelled')),
  quoted_amount numeric(12, 2) check (quoted_amount is null or quoted_amount > 0),
  quoted_currency text check (quoted_currency is null or quoted_currency in ('KES', 'USD')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((quoted_amount is null) = (quoted_currency is null))
);

create table if not exists public.client_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.client_conversations (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 6000),
  attachment_path text,
  file_name text,
  file_size bigint,
  content_type text,
  created_at timestamptz not null default now(),
  check (
    (attachment_path is null and file_name is null and file_size is null and content_type is null)
    or (
      attachment_path is not null
      and file_name is not null
      and char_length(file_name) between 1 and 255
      and file_size is not null
      and file_size between 1 and 1073741824
      and content_type is not null
      and char_length(content_type) <= 255
    )
  ),
  check (char_length(btrim(body)) > 0 or attachment_path is not null)
);

create table if not exists public.client_payments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.client_conversations (id) on delete cascade,
  client_id uuid not null references auth.users (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null check (currency in ('KES', 'USD')),
  method text not null check (method in ('mpesa_paybill', 'mpesa_phone', 'bank_transfer')),
  transaction_reference text not null check (char_length(btrim(transaction_reference)) between 1 and 200),
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  submitted_at timestamptz not null default now()
);

create table if not exists public.client_referral_points (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  referred_user_id uuid not null unique references auth.users (id) on delete cascade,
  points integer not null default 1 check (points = 1),
  created_at timestamptz not null default now(),
  check (user_id <> referred_user_id)
);

create table if not exists public.client_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null check (jsonb_typeof(subscription) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists client_conversations_client_updated_idx
  on public.client_conversations (client_id, updated_at desc);
create index if not exists client_messages_conversation_created_idx
  on public.client_messages (conversation_id, created_at);
create index if not exists client_payments_conversation_status_idx
  on public.client_payments (conversation_id, status);
create index if not exists client_referral_points_user_idx
  on public.client_referral_points (user_id, created_at desc);
create index if not exists client_push_subscriptions_user_idx
  on public.client_push_subscriptions (user_id);

create or replace function public.touch_client_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.client_conversations
    set updated_at = now()
    where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists touch_conversation_after_message on public.client_messages;
create trigger touch_conversation_after_message
  after insert on public.client_messages
  for each row execute function public.touch_client_conversation();
drop trigger if exists touch_conversation_after_payment on public.client_payments;
create trigger touch_conversation_after_payment
  after insert on public.client_payments
  for each row execute function public.touch_client_conversation();
drop trigger if exists touch_conversation_after_payment_status on public.client_payments;
create trigger touch_conversation_after_payment_status
  after update of status on public.client_payments
  for each row execute function public.touch_client_conversation();

create or replace function public.create_client_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  referrer_id uuid;
  profile_name text;
begin
  if nullif(new.raw_user_meta_data ->> 'referral_code', '') is not null then
    select user_id into referrer_id
      from public.client_profiles
      where referral_code = upper(btrim(new.raw_user_meta_data ->> 'referral_code'))
        and user_id <> new.id;
  end if;

  profile_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Client'
  );
  if char_length(btrim(profile_name)) < 2 then
    profile_name := 'Client';
  end if;

  insert into public.client_profiles (user_id, display_name, referral_code, referred_by)
  values (
    new.id,
    left(profile_name, 80),
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
    referrer_id
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_client_profile on auth.users;
create trigger on_auth_user_created_client_profile
  after insert on auth.users
  for each row execute function public.create_client_profile();

insert into public.client_profiles (user_id, display_name, referral_code)
select
  users.id,
  case
    when char_length(btrim(names.profile_name)) < 2 then 'Client'
    else left(names.profile_name, 80)
  end,
  upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
from auth.users as users
cross join lateral (
  select coalesce(
    nullif(btrim(users.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(users.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(users.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(users.email, ''), '@', 1), ''),
    'Client'
  ) as profile_name
) as names
where not exists (
  select 1 from public.client_profiles profiles where profiles.user_id = users.id
)
on conflict (user_id) do nothing;

create or replace function public.claim_client_referral(code text)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  referrer_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in before applying a referral code.';
  end if;

  select user_id into referrer_id
    from public.client_profiles
    where referral_code = upper(btrim(code))
      and user_id <> auth.uid();

  if referrer_id is null then
    return false;
  end if;

  update public.client_profiles
    set referred_by = referrer_id
    where user_id = auth.uid()
      and referred_by is null;

  return found;
end;
$$;

create or replace function public.require_verified_deposit_for_work()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  reserved_total numeric(12, 2);
  currency_mismatch boolean;
begin
  if new.quoted_amount is not null then
    select coalesce(sum(amount), 0), coalesce(bool_or(currency <> new.quoted_currency), false)
      into reserved_total, currency_mismatch
      from public.client_payments
      where conversation_id = new.id
        and status in ('pending', 'verified');
    if currency_mismatch then
      raise exception 'A project quote currency cannot change after a payment has been submitted.';
    end if;
    if reserved_total > new.quoted_amount then
      raise exception 'A project quote cannot be lower than its pending and verified payments.';
    end if;
  end if;

  if new.status in ('in_progress', 'completed') then
    if new.quoted_amount is null then
      raise exception 'Set a project quote before starting work.';
    end if;

    select coalesce(sum(amount), 0)
      into reserved_total
      from public.client_payments
      where conversation_id = new.id
        and status = 'verified';

    if reserved_total < new.quoted_amount * 0.5 then
      raise exception 'At least 50%% of the quoted amount must be verified before work starts.';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists enforce_verified_deposit_before_work on public.client_conversations;
create trigger enforce_verified_deposit_before_work
  before update on public.client_conversations
  for each row execute function public.require_verified_deposit_for_work();

create or replace function public.guard_client_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  project_client uuid;
  project_amount numeric(12, 2);
  project_currency text;
  reserved_total numeric(12, 2);
begin
  if tg_op = 'INSERT' then
    if auth.uid() is null
      or new.client_id <> auth.uid()
      or lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
      or new.status <> 'pending' then
      raise exception 'Only the project client can submit a pending payment.';
    end if;

    select client_id, quoted_amount, quoted_currency
      into project_client, project_amount, project_currency
      from public.client_conversations
      where id = new.conversation_id
      for update;

    if not found or project_client <> auth.uid() or project_amount is null then
      raise exception 'A project quote is required before submitting payment.';
    end if;
    if new.currency <> project_currency then
      raise exception 'Payment currency must match the project quote.';
    end if;
    if new.currency = 'USD' and new.method <> 'bank_transfer' then
      raise exception 'M-Pesa payments are accepted only for KES project quotes.';
    end if;

    select coalesce(sum(amount), 0)
      into reserved_total
      from public.client_payments
      where conversation_id = new.conversation_id
        and status in ('pending', 'verified');

    if reserved_total + new.amount > project_amount then
      raise exception 'Payment exceeds the remaining quoted balance.';
    end if;
    return new;
  end if;

  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'jomwanjegachui@gmail.com'
    or old.status <> 'pending'
    or new.status not in ('verified', 'rejected') then
    raise exception 'Only the company can verify or reject a pending payment.';
  end if;

  if new.status = 'verified' then
    select quoted_amount into project_amount
      from public.client_conversations
      where id = new.conversation_id
      for update;

    select coalesce(sum(amount), 0)
      into reserved_total
      from public.client_payments
      where conversation_id = new.conversation_id
        and status = 'verified'
        and id <> new.id;

    if project_amount is null or reserved_total + new.amount > project_amount then
      raise exception 'Verified payments cannot exceed the quoted project amount.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_client_payment_insert on public.client_payments;
create trigger guard_client_payment_insert
  before insert on public.client_payments
  for each row execute function public.guard_client_payment();
drop trigger if exists guard_client_payment_update on public.client_payments;
create trigger guard_client_payment_update
  before update of status on public.client_payments
  for each row execute function public.guard_client_payment();

create or replace function public.award_referral_point_after_deposit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  referrer_id uuid;
  project_amount numeric(12, 2);
  verified_total numeric(12, 2);
begin
  if new.status <> 'verified' or old.status = 'verified' then
    return new;
  end if;

  select quoted_amount into project_amount
    from public.client_conversations
    where id = new.conversation_id;

  select coalesce(sum(amount), 0) into verified_total
    from public.client_payments
    where conversation_id = new.conversation_id
      and status = 'verified';

  if project_amount is not null and verified_total >= project_amount * 0.5 then
    select referred_by into referrer_id
      from public.client_profiles
      where user_id = new.client_id;

    if referrer_id is not null then
      insert into public.client_referral_points (user_id, referred_user_id, points)
      values (referrer_id, new.client_id, 1)
      on conflict (referred_user_id) do nothing;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists award_client_referral_point on public.client_payments;
create trigger award_client_referral_point
  after update of status on public.client_payments
  for each row execute function public.award_referral_point_after_deposit();

alter table public.client_profiles enable row level security;
alter table public.client_conversations enable row level security;
alter table public.client_messages enable row level security;
alter table public.client_payments enable row level security;
alter table public.client_referral_points enable row level security;
alter table public.client_push_subscriptions enable row level security;

revoke all on public.client_profiles, public.client_conversations, public.client_messages,
  public.client_payments, public.client_referral_points, public.client_push_subscriptions
  from public, anon, authenticated;
grant select, update (display_name) on public.client_profiles to authenticated;
grant select, insert (client_id, subject), update (status, quoted_amount, quoted_currency)
  on public.client_conversations to authenticated;
grant select, insert (conversation_id, sender_id, body, attachment_path, file_name, file_size, content_type)
  on public.client_messages to authenticated;
grant select, insert (conversation_id, client_id, amount, currency, method, transaction_reference),
  update (status) on public.client_payments to authenticated;
grant select on public.client_referral_points to authenticated;
grant select, insert (user_id, endpoint, subscription), delete
  on public.client_push_subscriptions to authenticated;
revoke all on function public.claim_client_referral(text) from public, anon;
grant execute on function public.claim_client_referral(text) to authenticated;

drop policy if exists "Clients read their own profile" on public.client_profiles;
create policy "Clients read their own profile"
  on public.client_profiles for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Company reads client profile names" on public.client_profiles;
create policy "Company reads client profile names"
  on public.client_profiles for select to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com');
drop policy if exists "Clients update their display name" on public.client_profiles;
create policy "Clients update their display name"
  on public.client_profiles for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Clients and company read conversations" on public.client_conversations;
create policy "Clients and company read conversations"
  on public.client_conversations for select to authenticated
  using (
    client_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
  );
drop policy if exists "Clients create their own conversations" on public.client_conversations;
create policy "Clients create their own conversations"
  on public.client_conversations for insert to authenticated
  with check (
    client_id = auth.uid()
    and status = 'new'
    and quoted_amount is null
    and quoted_currency is null
  );
drop policy if exists "Company updates conversations" on public.client_conversations;
create policy "Company updates conversations"
  on public.client_conversations for update to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com');

drop policy if exists "Clients and company read conversation messages" on public.client_messages;
create policy "Clients and company read conversation messages"
  on public.client_messages for select to authenticated
  using (
    exists (
      select 1 from public.client_conversations c
      where c.id = conversation_id
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
        )
    )
  );
drop policy if exists "Conversation participants send messages" on public.client_messages;
create policy "Conversation participants send messages"
  on public.client_messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and (
      exists (
        select 1 from public.client_conversations c
        where c.id = conversation_id and c.client_id = auth.uid()
      )
      or (
        lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
        and exists (
          select 1 from public.client_conversations c
          where c.id = conversation_id
        )
      )
    )
    and (
      attachment_path is null
      or (
        split_part(attachment_path, '/', 1) = auth.uid()::text
        and split_part(attachment_path, '/', 2) = conversation_id::text
      )
    )
  );

drop policy if exists "Clients and company read project payments" on public.client_payments;
create policy "Clients and company read project payments"
  on public.client_payments for select to authenticated
  using (
    client_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
  );
drop policy if exists "Clients submit their own project payments" on public.client_payments;
create policy "Clients submit their own project payments"
  on public.client_payments for insert to authenticated
  with check (client_id = auth.uid() and status = 'pending');
drop policy if exists "Company verifies project payments" on public.client_payments;
create policy "Company verifies project payments"
  on public.client_payments for update to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com');

drop policy if exists "Clients read their referral points" on public.client_referral_points;
create policy "Clients read their referral points"
  on public.client_referral_points for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Clients manage their push subscriptions" on public.client_push_subscriptions;
create policy "Clients manage their push subscriptions"
  on public.client_push_subscriptions for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Clients register push subscriptions" on public.client_push_subscriptions;
create policy "Clients register push subscriptions"
  on public.client_push_subscriptions for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "Clients remove their push subscriptions" on public.client_push_subscriptions;
create policy "Clients remove their push subscriptions"
  on public.client_push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit)
values ('client-files', 'client-files', false, 1073741824)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit;

drop policy if exists "Conversation participants upload private files" on storage.objects;
create policy "Conversation participants upload private files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'client-files'
    and split_part(name, '/', 1) = auth.uid()::text
    and exists (
      select 1 from public.client_conversations c
      where c.id::text = split_part(name, '/', 2)
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
        )
    )
  );
drop policy if exists "Conversation participants read private files" on storage.objects;
create policy "Conversation participants read private files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'client-files'
    and exists (
      select 1 from public.client_conversations c
      where c.id::text = split_part(name, '/', 2)
        and (
          c.client_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = 'jomwanjegachui@gmail.com'
        )
    )
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'client_conversations'
  ) then
    alter publication supabase_realtime add table public.client_conversations;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'client_messages'
  ) then
    alter publication supabase_realtime add table public.client_messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public'
      and tablename = 'client_payments'
  ) then
    alter publication supabase_realtime add table public.client_payments;
  end if;
end;
$$;
