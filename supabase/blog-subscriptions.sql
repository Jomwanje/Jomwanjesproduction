begin;

create table if not exists public.blog_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique
    check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  confirmation_token_hash text,
  confirmation_expires_at timestamptz,
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  last_confirmation_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.blog_email_deliveries (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.blog_posts (id) on delete cascade,
  subscriber_id uuid not null references public.blog_subscribers (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed')),
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (post_id, subscriber_id)
);

create table if not exists public.blog_unsubscribe_tokens (
  id uuid primary key default gen_random_uuid(),
  subscriber_id uuid not null references public.blog_subscribers (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists blog_subscribers_active_idx
  on public.blog_subscribers (id)
  where confirmed_at is not null and unsubscribed_at is null;
create index if not exists blog_email_deliveries_post_idx
  on public.blog_email_deliveries (post_id, subscriber_id);

alter table public.blog_subscribers enable row level security;
alter table public.blog_email_deliveries enable row level security;
alter table public.blog_unsubscribe_tokens enable row level security;

revoke all on public.blog_subscribers, public.blog_email_deliveries,
  public.blog_unsubscribe_tokens
  from public, anon, authenticated;
grant all on public.blog_subscribers, public.blog_email_deliveries,
  public.blog_unsubscribe_tokens
  to service_role;

commit;
