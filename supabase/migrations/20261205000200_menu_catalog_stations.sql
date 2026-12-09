-- Migration 0002: Kitchen Stations, Categories, Menu Products, Variants, Modifiers & Branch Availability

create table if not exists public.kitchen_stations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  name text not null,
  code text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_kitchen_stations_branch_name unique (branch_id, name),
  constraint uq_kitchen_stations_branch_code unique (branch_id, code)
);

create index if not exists idx_kitchen_stations_business_branch
  on public.kitchen_stations (business_id, branch_id);

create trigger trg_kitchen_stations_updated_at
  before update on public.kitchen_stations
  for each row execute function public.set_updated_at();

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  slug text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  constraint uq_categories_business_slug unique (business_id, slug)
);

create index if not exists idx_categories_business_id on public.categories (business_id);

create trigger trg_categories_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete restrict,
  name text not null,
  description text not null default '',
  sku text not null,
  base_price numeric(12,2) not null check (base_price >= 0),
  cost_price numeric(12,2) not null default 0 check (cost_price >= 0),
  tax_category text not null default 'GST_5'
    check (tax_category in ('GST_5', 'GST_12', 'GST_18', 'EXEMPT')),
  tax_rate numeric(5,4) not null default 0.0500 check (tax_rate >= 0 and tax_rate <= 1),
  default_station_name text not null default 'Hot Bar',
  image_path text,
  image_preset text not null default 'coffee'
    check (image_preset in ('coffee', 'cold-drink', 'sandwich', 'pizza', 'bakery', 'bowl')),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  constraint uq_products_business_sku unique (business_id, sku)
);

create index if not exists idx_products_business_id on public.products (business_id);
create index if not exists idx_products_category_id on public.products (category_id);

create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  name text not null,
  price_delta numeric(12,2) not null default 0,
  sku_suffix text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_product_variants_product_id on public.product_variants (product_id);
create index if not exists idx_product_variants_business_id on public.product_variants (business_id);

create trigger trg_product_variants_updated_at
  before update on public.product_variants
  for each row execute function public.set_updated_at();

create table if not exists public.modifier_groups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  min_select integer not null default 0 check (min_select >= 0),
  max_select integer check (max_select is null or max_select >= min_select),
  is_required boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_modifier_groups_business_id on public.modifier_groups (business_id);

create trigger trg_modifier_groups_updated_at
  before update on public.modifier_groups
  for each row execute function public.set_updated_at();

create table if not exists public.product_modifiers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  modifier_group_id uuid references public.modifier_groups(id) on delete set null,
  name text not null,
  price numeric(12,2) not null default 0 check (price >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_product_modifiers_product_id on public.product_modifiers (product_id);
create index if not exists idx_product_modifiers_business_id on public.product_modifiers (business_id);

create trigger trg_product_modifiers_updated_at
  before update on public.product_modifiers
  for each row execute function public.set_updated_at();

-- Per-branch availability overrides (allows 86-ing an item at one branch without affecting others)
create table if not exists public.product_availability (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  is_available boolean not null default true,
  stock_out_reason text,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_product_availability_branch_product unique (branch_id, product_id)
);

create index if not exists idx_product_availability_business_branch
  on public.product_availability (business_id, branch_id);

create trigger trg_product_availability_updated_at
  before update on public.product_availability
  for each row execute function public.set_updated_at();
