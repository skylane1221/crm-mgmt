-- Migration 0005: CRM Customers, Loyalty, Notifications, Activity Logs, SaaS Plans, Feature Flags & Webhooks

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  full_name text not null,
  phone text,
  email text,
  segment text not null default 'regular',
  marketing_opt_in boolean not null default false,
  consent_updated_at timestamptz,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create unique index if not exists uq_customers_business_phone
  on public.customers (business_id, phone)
  where phone is not null and deleted_at is null;

create index if not exists idx_customers_business_id on public.customers (business_id);

create trigger trg_customers_updated_at
  before update on public.customers
  for each row execute function public.set_updated_at();

-- Add FK from orders.customer_id now that customers table exists
alter table public.orders
  drop constraint if exists fk_orders_customer_id;

alter table public.orders
  add constraint fk_orders_customer_id
  foreign key (customer_id) references public.customers(id) on delete set null;

create table if not exists public.customer_visits (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  spend_amount numeric(12,2) not null default 0,
  visited_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_customer_visits_customer_id
  on public.customer_visits (customer_id, visited_at desc);

create table if not exists public.loyalty_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  points_balance integer not null default 0 check (points_balance >= 0),
  tier text not null default 'bronze',
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_loyalty_accounts_business_customer unique (business_id, customer_id)
);

create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  loyalty_account_id uuid not null references public.loyalty_accounts(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  points_delta integer not null,
  reason text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete cascade,
  recipient_user_id uuid references public.profiles(id) on delete cascade,
  title text not null,
  description text not null default '',
  severity text not null default 'info' check (severity in ('info', 'warning', 'danger')),
  link_to text not null default '/',
  is_read boolean not null default false,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_notifications_business_recipient
  on public.notifications (business_id, recipient_user_id, created_at desc);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid references public.branches(id) on delete set null,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_label text not null default 'System',
  category text not null check (category in ('order', 'kitchen', 'menu', 'inventory', 'auth', 'billing', 'system')),
  title text not null,
  detail text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_activity_logs_business_branch_time
  on public.activity_logs (business_id, branch_id, created_at desc);

-- SaaS Plans, Subscriptions & Entitlements
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('starter', 'professional', 'enterprise')),
  name text not null,
  monthly_price_inr numeric(12,2) not null check (monthly_price_inr >= 0),
  max_branches integer,
  max_employees integer,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

insert into public.plans (code, name, monthly_price_inr, max_branches, max_employees) values
  ('starter', 'Starter', 1999.00, 1, 10),
  ('professional', 'Professional', 4999.00, 10, 75),
  ('enterprise', 'Enterprise', 14999.00, null, null)
on conflict (code) do nothing;

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  plan_id uuid not null references public.plans(id) on delete restrict,
  status text not null default 'trialing'
    check (status in ('trialing', 'active', 'past_due', 'canceled')),
  external_provider text,
  external_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_subscriptions_business unique (business_id)
);

create trigger trg_subscriptions_updated_at
  before update on public.subscriptions
  for each row execute function public.set_updated_at();

create table if not exists public.entitlements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id) on delete cascade,
  feature_key text not null,
  is_enabled boolean not null default false,
  limit_value integer,
  constraint uq_entitlements_plan_feature unique (plan_id, feature_key)
);

-- Feature flags (product rollouts; never used as an authorization control)
create table if not exists public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses(id) on delete cascade,
  flag_key text not null,
  enabled boolean not null default false,
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists uq_feature_flags_scope_key
  on public.feature_flags (coalesce(business_id, '00000000-0000-0000-0000-000000000000'::uuid), flag_key);

-- Webhook event log for signature-verified integrations & idempotency
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_event_id text not null,
  event_type text not null,
  business_id uuid references public.businesses(id) on delete set null,
  signature_valid boolean not null default false,
  status text not null default 'received' check (status in ('received', 'processed', 'failed')),
  attempts integer not null default 0,
  payload jsonb not null default '{}'::jsonb,
  error_message text,
  received_at timestamptz not null default timezone('utc', now()),
  processed_at timestamptz,
  constraint uq_webhook_events_provider_event unique (provider, external_event_id)
);

-- Optional customizable dashboard layouts (Puck config storage, Phase 11)
create table if not exists public.dashboard_layouts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  name text not null default 'Default Layout',
  layout_schema_version integer not null default 1,
  layout_json jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_dashboard_layouts_updated_at
  before update on public.dashboard_layouts
  for each row execute function public.set_updated_at();
