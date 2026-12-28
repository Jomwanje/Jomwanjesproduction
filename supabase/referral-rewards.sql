create table if not exists public.client_referral_earnings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  referred_user_id uuid not null unique references auth.users (id) on delete cascade,
  amount numeric(12, 2) not null default 500 check (amount = 500),
  created_at timestamptz not null default now(),
  check (user_id <> referred_user_id)
);

create table if not exists public.client_referral_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0),
  request_type text not null check (request_type in ('payout', 'service_credit')),
  payout_phone text,
  conversation_id uuid references public.client_conversations (id),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'applied', 'rejected')),
  payment_reference text,
  processed_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  check (
    (request_type = 'payout'
      and payout_phone is not null
      and conversation_id is null)
    or
    (request_type = 'service_credit'
      and payout_phone is null
      and conversation_id is not null)
  ),
  check (payment_reference is null or char_length(payment_reference) between 1 and 200)
);

create index if not exists client_referral_earnings_user_idx
  on public.client_referral_earnings (user_id, created_at desc);
create index if not exists client_referral_requests_user_idx
  on public.client_referral_requests (user_id, created_at desc);
create index if not exists client_referral_requests_pending_idx
  on public.client_referral_requests (created_at)
  where status = 'pending';

alter table public.client_referral_earnings enable row level security;
alter table public.client_referral_requests enable row level security;

revoke all on public.client_referral_earnings, public.client_referral_requests
  from public, anon, authenticated;
grant select on public.client_referral_earnings, public.client_referral_requests
  to authenticated;

drop policy if exists "Clients read their own referral earnings"
  on public.client_referral_earnings;
create policy "Clients read their own referral earnings"
  on public.client_referral_earnings for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Clients and company read referral reward requests"
  on public.client_referral_requests;
create policy "Clients and company read referral reward requests"
  on public.client_referral_requests for select to authenticated
  using (
    user_id = auth.uid()
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
  );

drop policy if exists "Referrers read their referred client profiles"
  on public.client_profiles;
create policy "Referrers read their referred client profiles"
  on public.client_profiles for select to authenticated
  using (referred_by = auth.uid());

alter table public.client_payments
  drop constraint if exists client_payments_method_check;
alter table public.client_payments
  add constraint client_payments_method_check
  check (method in ('mpesa_paybill', 'mpesa_phone', 'bank_transfer', 'referral_credit'));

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
  reserved_referral_total numeric(12, 2);
begin
  if tg_op = 'INSERT' then
    if new.method = 'referral_credit'
      and new.status = 'verified'
      and lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com' then
      select client_id, quoted_amount, quoted_currency
        into project_client, project_amount, project_currency
        from public.client_conversations
        where id = new.conversation_id
        for update;

      if not found or project_client <> new.client_id
        or project_amount is null or project_currency <> 'KES'
        or new.currency <> 'KES' then
        raise exception 'Referral credit must be applied to the client''s quoted KSh order.';
      end if;

      select coalesce(sum(amount), 0)
        into reserved_total
        from public.client_payments
        where conversation_id = new.conversation_id
          and status in ('pending', 'verified');

      if reserved_total + new.amount > project_amount then
        raise exception 'Referral credit exceeds the remaining quoted balance.';
      end if;
      return new;
    end if;

    if auth.uid() is null
      or new.client_id <> auth.uid()
      or lower(coalesce(auth.jwt() ->> 'email', '')) = 'info@jomwanjes.com'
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

    select coalesce(sum(amount), 0)
      into reserved_referral_total
      from public.client_referral_requests
      where conversation_id = new.conversation_id
        and request_type = 'service_credit'
        and status = 'pending';

    if reserved_total + reserved_referral_total + new.amount > project_amount then
      raise exception 'Payment exceeds the remaining quoted balance.';
    end if;
    return new;
  end if;

  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'info@jomwanjes.com'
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

    select coalesce(sum(amount), 0)
      into reserved_referral_total
      from public.client_referral_requests
      where conversation_id = new.conversation_id
        and request_type = 'service_credit'
        and status = 'pending';

    if project_amount is null
      or reserved_total + reserved_referral_total + new.amount > project_amount then
      raise exception 'Verified payments cannot exceed the quoted project amount.';
    end if;
  end if;

  return new;
end;
$$;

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
  if new.status <> 'verified' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'verified' then
    return new;
  end if;

  select quoted_amount into project_amount
    from public.client_conversations
    where id = new.conversation_id;

  select coalesce(sum(amount), 0) into verified_total
    from public.client_payments
    where conversation_id = new.conversation_id
      and status = 'verified';

  if project_amount is not null and verified_total >= project_amount then
    select referred_by into referrer_id
      from public.client_profiles
      where user_id = new.client_id;

    if referrer_id is not null then
      insert into public.client_referral_earnings (user_id, referred_user_id, amount)
      values (referrer_id, new.client_id, 500)
      on conflict (referred_user_id) do nothing;

      insert into public.client_referral_points (user_id, referred_user_id, points)
      values (referrer_id, new.client_id, 1)
      on conflict (referred_user_id) do nothing;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists award_client_referral_point on public.client_payments;
drop trigger if exists award_referral_point_after_insert on public.client_payments;
drop trigger if exists award_client_referral_point_after_insert on public.client_payments;
create trigger award_client_referral_point_after_insert
  after insert on public.client_payments
  for each row execute function public.award_referral_point_after_deposit();
create trigger award_client_referral_point
  after update of status on public.client_payments
  for each row execute function public.award_referral_point_after_deposit();

insert into public.client_referral_earnings (user_id, referred_user_id, amount)
select
  profiles.referred_by,
  profiles.user_id,
  500
from public.client_profiles as profiles
where profiles.referred_by is not null
  and exists (
    select 1
    from public.client_conversations as conversations
    where conversations.client_id = profiles.user_id
      and conversations.quoted_amount is not null
      and (
        select coalesce(sum(payments.amount), 0)
        from public.client_payments as payments
        where payments.conversation_id = conversations.id
          and payments.status = 'verified'
      ) >= conversations.quoted_amount
  )
on conflict (referred_user_id) do nothing;

insert into public.client_referral_points (user_id, referred_user_id, points)
select user_id, referred_user_id, 1
from public.client_referral_earnings
on conflict (referred_user_id) do nothing;

create or replace function public.request_client_referral_reward(
  _amount numeric,
  _request_type text,
  _payout_phone text default null,
  _conversation_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  requester_id uuid := auth.uid();
  available_balance numeric(12, 2);
  earned_total numeric(12, 2);
  reserved_total numeric(12, 2);
  quote_amount numeric(12, 2);
  quote_currency text;
  quote_status text;
  payment_total numeric(12, 2);
  pending_credit_total numeric(12, 2);
  request_id uuid;
  normalized_phone text;
  phone_digits text;
begin
  if requester_id is null then
    raise exception 'Sign in before requesting referral rewards.';
  end if;
  if _amount is null or _amount <= 0 or _amount <> round(_amount, 2) then
    raise exception 'Enter a valid KSh amount.';
  end if;
  if _request_type is null or _request_type not in ('payout', 'service_credit') then
    raise exception 'Choose an M-Pesa payout or order service credit.';
  end if;

  perform 1
    from public.client_profiles
    where user_id = requester_id
    for update;
  if not found then
    raise exception 'Your client profile could not be found.';
  end if;

  select coalesce(sum(amount), 0)
    into earned_total
    from public.client_referral_earnings
    where user_id = requester_id;
  select coalesce(sum(amount), 0)
    into reserved_total
    from public.client_referral_requests
    where user_id = requester_id
      and status in ('pending', 'paid', 'applied');
  available_balance := earned_total - reserved_total;
  if _amount > available_balance then
    raise exception 'The request exceeds your available referral balance.';
  end if;

  if _request_type = 'payout' then
    normalized_phone := btrim(coalesce(_payout_phone, ''));
    phone_digits := regexp_replace(normalized_phone, '[^0-9]', '', 'g');
    if length(phone_digits) not in (10, 12)
      or phone_digits !~ '^(0[17][0-9]{8}|254[17][0-9]{8})$'
      or _conversation_id is not null then
      raise exception 'Enter a valid Kenyan M-Pesa number, such as 07XXXXXXXX or +2547XXXXXXXX.';
    end if;
  else
    if _payout_phone is not null or _conversation_id is null then
      raise exception 'Select a quoted order to use referral balance as service credit.';
    end if;

    select quoted_amount, quoted_currency, status
      into quote_amount, quote_currency, quote_status
      from public.client_conversations
      where id = _conversation_id
        and client_id = requester_id
      for update;
    if not found or quote_amount is null or quote_currency <> 'KES'
      or quote_status in ('completed', 'cancelled') then
      raise exception 'Choose one of your open KSh-quoted orders.';
    end if;

    select coalesce(sum(amount), 0)
      into payment_total
      from public.client_payments
      where conversation_id = _conversation_id
        and status in ('pending', 'verified');
    select coalesce(sum(amount), 0)
      into pending_credit_total
      from public.client_referral_requests
      where conversation_id = _conversation_id
        and request_type = 'service_credit'
        and status = 'pending';
    payment_total := payment_total + pending_credit_total;
    if _amount > quote_amount - payment_total then
      raise exception 'Service credit exceeds the remaining quoted order balance.';
    end if;
  end if;

  insert into public.client_referral_requests (
    user_id, amount, request_type, payout_phone, conversation_id
  )
  values (
    requester_id,
    _amount,
    _request_type,
    case when _request_type = 'payout' then normalized_phone else null end,
    case when _request_type = 'service_credit' then _conversation_id else null end
  )
  returning id into request_id;

  return request_id;
end;
$$;

create or replace function public.process_client_referral_request(
  _request_id uuid,
  _decision text,
  _payment_reference text default null
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  company_id uuid := auth.uid();
  request_owner uuid;
  reward_request public.client_referral_requests%rowtype;
  quote_amount numeric(12, 2);
  quote_currency text;
  quote_status text;
  reserved_total numeric(12, 2);
  pending_credit_total numeric(12, 2);
begin
  if company_id is null
    or lower(coalesce(auth.jwt() ->> 'email', '')) <> 'info@jomwanjes.com' then
    raise exception 'Only the company can process referral reward requests.';
  end if;
  if _decision is null or _decision not in ('paid', 'applied', 'rejected') then
    raise exception 'Choose a valid reward request action.';
  end if;

  select user_id into request_owner
    from public.client_referral_requests
    where id = _request_id;
  if request_owner is null then
    raise exception 'Referral reward request not found.';
  end if;
  perform 1
    from public.client_profiles
    where user_id = request_owner
    for update;

  select * into reward_request
    from public.client_referral_requests
    where id = _request_id
    for update;
  if reward_request.status <> 'pending' then
    raise exception 'This referral reward request has already been processed.';
  end if;

  if _decision = 'rejected' then
    update public.client_referral_requests
      set status = 'rejected',
          processed_by = company_id,
          processed_at = now()
      where id = _request_id;
    return;
  end if;

  if _decision = 'paid' then
    if reward_request.request_type <> 'payout' then
      raise exception 'Only an M-Pesa payout request can be marked paid.';
    end if;
    if nullif(btrim(coalesce(_payment_reference, '')), '') is null
      or char_length(btrim(_payment_reference)) > 200 then
      raise exception 'Record the M-Pesa transaction reference before marking paid.';
    end if;
    update public.client_referral_requests
      set status = 'paid',
          payment_reference = btrim(_payment_reference),
          processed_by = company_id,
          processed_at = now()
      where id = _request_id;
    return;
  end if;

  if reward_request.request_type <> 'service_credit'
    or reward_request.conversation_id is null then
    raise exception 'Only an order service-credit request can be applied.';
  end if;
  select quoted_amount, quoted_currency, status
    into quote_amount, quote_currency, quote_status
    from public.client_conversations
    where id = reward_request.conversation_id
      and client_id = reward_request.user_id
    for update;
  if not found or quote_amount is null or quote_currency <> 'KES'
    or quote_status in ('completed', 'cancelled') then
    raise exception 'The selected order is no longer eligible for service credit.';
  end if;
  select coalesce(sum(amount), 0)
    into reserved_total
    from public.client_payments
    where conversation_id = reward_request.conversation_id
      and status in ('pending', 'verified');
  select coalesce(sum(amount), 0)
    into pending_credit_total
    from public.client_referral_requests
    where conversation_id = reward_request.conversation_id
      and request_type = 'service_credit'
      and status = 'pending'
      and id <> reward_request.id;
  reserved_total := reserved_total + pending_credit_total;
  if reserved_total + reward_request.amount > quote_amount then
    raise exception 'The selected order no longer has enough balance for this service credit.';
  end if;

  insert into public.client_payments (
    conversation_id, client_id, amount, currency, method,
    transaction_reference, status
  )
  values (
    reward_request.conversation_id,
    reward_request.user_id,
    reward_request.amount,
    'KES',
    'referral_credit',
    'Referral wallet credit request ' || reward_request.id::text,
    'verified'
  );

  update public.client_referral_requests
    set status = 'applied',
        processed_by = company_id,
        processed_at = now()
    where id = _request_id;
end;
$$;

revoke all on function public.request_client_referral_reward(numeric, text, text, uuid)
  from public, anon;
grant execute on function public.request_client_referral_reward(numeric, text, text, uuid)
  to authenticated;
revoke all on function public.process_client_referral_request(uuid, text, text)
  from public, anon;
grant execute on function public.process_client_referral_request(uuid, text, text)
  to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'client_referral_requests'
    ) then
    alter publication supabase_realtime add table public.client_referral_requests;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'client_referral_earnings'
    ) then
    alter publication supabase_realtime add table public.client_referral_earnings;
  end if;
end;
$$;
