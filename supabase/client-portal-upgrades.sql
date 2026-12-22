begin;

alter table public.client_payments
  add column if not exists receipt_path text,
  add column if not exists receipt_file_name text,
  add column if not exists receipt_file_size bigint,
  add column if not exists receipt_content_type text;

alter table public.client_payments
  drop constraint if exists client_payments_transaction_reference_check;
alter table public.client_payments
  add constraint client_payments_transaction_reference_check
  check (char_length(btrim(transaction_reference)) between 1 and 3000);

alter table public.client_payments
  drop constraint if exists client_payments_receipt_metadata_check;
alter table public.client_payments
  add constraint client_payments_receipt_metadata_check
  check (
    (receipt_path is null and receipt_file_name is null
      and receipt_file_size is null and receipt_content_type is null)
    or (
      receipt_path is not null
      and receipt_file_name is not null
      and char_length(receipt_file_name) between 1 and 255
      and receipt_file_size is not null
      and receipt_file_size between 1 and 1073741824
      and receipt_content_type is not null
      and char_length(receipt_content_type) <= 255
      and split_part(receipt_path, '/', 1) = client_id::text
      and split_part(receipt_path, '/', 2) = conversation_id::text
    )
  );

grant insert (receipt_path, receipt_file_name, receipt_file_size, receipt_content_type)
  on public.client_payments to authenticated;

create or replace function public.register_client_push_subscription(
  _endpoint text,
  _subscription jsonb
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  subscriber_id uuid := auth.uid();
begin
  if subscriber_id is null then
    raise exception 'Sign in before enabling reply notifications.';
  end if;
  if _endpoint is null or char_length(_endpoint) > 2048
    or left(_endpoint, 8) <> 'https://' then
    raise exception 'The browser returned an invalid notification endpoint.';
  end if;
  if jsonb_typeof(_subscription) is distinct from 'object' then
    raise exception 'The browser returned an invalid notification subscription.';
  end if;
  if _subscription ->> 'endpoint' is distinct from _endpoint then
    raise exception 'The notification endpoint does not match the browser subscription.';
  end if;

  insert into public.client_push_subscriptions (user_id, endpoint, subscription)
  values (subscriber_id, _endpoint, _subscription)
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        subscription = excluded.subscription,
        created_at = now();
end;
$$;

revoke all on function public.register_client_push_subscription(text, jsonb)
  from public, anon;
grant execute on function public.register_client_push_subscription(text, jsonb)
  to authenticated;

commit;
