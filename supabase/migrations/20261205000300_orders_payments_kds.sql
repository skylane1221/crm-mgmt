-- Migration 0003: Orders, Order Items, Modifiers, Status History, Payments & Refunds
-- Preserves separate order_status, kitchen_status, payment_status, and fulfillment_status domains.

create table if not exists public.branch_order_sequences (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  last_seq bigint not null default 2000,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  order_number text not null,
  idempotency_key text,
  order_type text not null check (order_type in ('Dine-In', 'Takeaway', 'Delivery')),
  channel_label text not null default 'POS Counter',
  table_or_ref text,
  customer_id uuid,
  customer_name text not null default 'Walk-in Guest',
  order_status text not null default 'confirmed'
    check (order_status in ('open', 'confirmed', 'fulfilled', 'cancelled')),
  kitchen_status text not null default 'New'
    check (kitchen_status in ('New', 'Preparing', 'Ready', 'Completed', 'Cancelled')),
  payment_status text not null default 'Pending'
    check (payment_status in ('Pending', 'Paid', 'Partially_Paid', 'Refunded', 'Failed')),
  fulfillment_status text not null default 'pending'
    check (fulfillment_status in ('pending', 'in_prep', 'ready', 'served', 'cancelled')),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_orders_branch_order_number unique (branch_id, order_number)
);

create unique index if not exists uq_orders_branch_idempotency
  on public.orders (branch_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_orders_business_branch_created
  on public.orders (business_id, branch_id, created_at desc);

create index if not exists idx_orders_kds_active
  on public.orders (business_id, branch_id, kitchen_status, created_at asc)
  where kitchen_status in ('New', 'Preparing', 'Ready');

create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  product_name text not null,
  sku text not null,
  station_name text not null,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  variant_id uuid references public.product_variants(id) on delete set null,
  variant_name text,
  variant_delta numeric(12,2) not null default 0,
  tax_rate numeric(5,4) not null default 0 check (tax_rate >= 0 and tax_rate <= 1),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  special_instructions text,
  item_kitchen_status text not null default 'New'
    check (item_kitchen_status in ('New', 'Preparing', 'Ready', 'Completed', 'Cancelled')),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_order_items_order_id on public.order_items (order_id);
create index if not exists idx_order_items_business_branch on public.order_items (business_id, branch_id);

create table if not exists public.order_item_modifiers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  modifier_id uuid references public.product_modifiers(id) on delete set null,
  name text not null,
  price numeric(12,2) not null default 0 check (price >= 0),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_order_item_modifiers_order_item_id
  on public.order_item_modifiers (order_item_id);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  status_domain text not null check (status_domain in ('order', 'kitchen', 'payment', 'fulfillment')),
  from_status text,
  to_status text not null,
  changed_by uuid references public.profiles(id) on delete set null,
  reason text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_order_status_history_order_id
  on public.order_status_history (order_id, created_at desc);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null default 'INR',
  method text not null check (method in ('cash', 'upi', 'card', 'aggregator', 'demo')),
  status text not null default 'pending'
    check (status in ('pending', 'authorized', 'captured', 'failed', 'refunded')),
  provider text not null default 'internal',
  provider_ref text,
  idempotency_key text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists uq_payments_branch_idempotency
  on public.payments (branch_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_payments_order_id on public.payments (order_id);
create index if not exists idx_payments_business_branch on public.payments (business_id, branch_id);

create trigger trg_payments_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  transaction_type text not null check (transaction_type in ('authorize', 'capture', 'void', 'refund')),
  amount numeric(12,2) not null check (amount >= 0),
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  provider_tx_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_payment_transactions_payment_id
  on public.payment_transactions (payment_id, created_at desc);

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  reason text not null,
  status text not null default 'processed' check (status in ('pending', 'processed', 'failed')),
  processed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_refunds_order_id on public.refunds (order_id);
create index if not exists idx_refunds_business_branch on public.refunds (business_id, branch_id);
