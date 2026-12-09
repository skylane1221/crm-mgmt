-- Migration 0004: Inventory Ledger, Branch Stock Balances, Recipes (BOM), Suppliers & Purchase Orders

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  sku text not null,
  category text not null
    check (category in ('Dairy', 'Coffee & Tea', 'Bakery & Grains', 'Produce & Herbs', 'Cheese & Sauces', 'Packaging')),
  unit text not null check (unit in ('kg', 'g', 'L', 'ml', 'pcs', 'packs')),
  default_unit_cost numeric(12,2) not null default 0 check (default_unit_cost >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  constraint uq_ingredients_business_sku unique (business_id, sku)
);

create index if not exists idx_ingredients_business_id on public.ingredients (business_id);

create trigger trg_ingredients_updated_at
  before update on public.ingredients
  for each row execute function public.set_updated_at();

create table if not exists public.stock_balances (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  quantity numeric(14,3) not null default 0,
  reorder_threshold numeric(14,3) not null default 0 check (reorder_threshold >= 0),
  unit_cost numeric(12,2) not null default 0 check (unit_cost >= 0),
  last_restocked_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_stock_balances_branch_ingredient unique (branch_id, ingredient_id)
);

create index if not exists idx_stock_balances_business_branch
  on public.stock_balances (business_id, branch_id);

create trigger trg_stock_balances_updated_at
  before update on public.stock_balances
  for each row execute function public.set_updated_at();

-- Immutable inventory ledger (append-only in normal operation)
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  movement_type text not null
    check (movement_type in (
      'purchase_received',
      'sale_consumption',
      'manual_adjustment',
      'waste',
      'transfer',
      'return',
      'stock_correction'
    )),
  quantity_delta numeric(14,3) not null,
  unit text not null check (unit in ('kg', 'g', 'L', 'ml', 'pcs', 'packs')),
  balance_after numeric(14,3) not null,
  reference_type text,
  reference_id uuid,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_stock_movements_branch_ingredient_time
  on public.stock_movements (business_id, branch_id, ingredient_id, created_at desc);

create table if not exists public.stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  movement_id uuid not null references public.stock_movements(id) on delete restrict,
  adjustment_mode text not null check (adjustment_mode in ('add', 'deduct', 'set')),
  previous_qty numeric(14,3) not null,
  new_qty numeric(14,3) not null,
  reason text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_stock_adjustments_business_branch
  on public.stock_adjustments (business_id, branch_id, created_at desc);

-- Recipes / Bill of Materials
create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  yield_qty numeric(10,3) not null default 1 check (yield_qty > 0),
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists uq_recipes_product_base
  on public.recipes (product_id)
  where variant_id is null;

create unique index if not exists uq_recipes_product_variant
  on public.recipes (product_id, variant_id)
  where variant_id is not null;

create index if not exists idx_recipes_business_id on public.recipes (business_id);

create trigger trg_recipes_updated_at
  before update on public.recipes
  for each row execute function public.set_updated_at();

create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity numeric(12,3) not null check (quantity > 0),
  unit text not null check (unit in ('kg', 'g', 'L', 'ml', 'pcs', 'packs')),
  wastage_pct numeric(5,2) not null default 0 check (wastage_pct >= 0 and wastage_pct <= 100),
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_recipe_items_recipe_ingredient unique (recipe_id, ingredient_id)
);

create index if not exists idx_recipe_items_recipe_id on public.recipe_items (recipe_id);

-- Suppliers & Procurement
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  contact_name text,
  phone text,
  email text,
  gstin text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists idx_suppliers_business_id on public.suppliers (business_id);

create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  po_number text not null,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'partially_received', 'received', 'cancelled')),
  expected_date date,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_purchase_orders_business_po_number unique (business_id, po_number)
);

create index if not exists idx_purchase_orders_business_branch
  on public.purchase_orders (business_id, branch_id, created_at desc);

create trigger trg_purchase_orders_updated_at
  before update on public.purchase_orders
  for each row execute function public.set_updated_at();

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  ordered_qty numeric(14,3) not null check (ordered_qty > 0),
  received_qty numeric(14,3) not null default 0 check (received_qty >= 0),
  unit text not null check (unit in ('kg', 'g', 'L', 'ml', 'pcs', 'packs')),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  line_total numeric(12,2) not null check (line_total >= 0)
);

create index if not exists idx_purchase_order_items_po_id on public.purchase_order_items (purchase_order_id);

create table if not exists public.goods_received_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete restrict,
  grn_number text not null,
  supplier_invoice_ref text,
  received_by uuid references public.profiles(id) on delete set null,
  notes text,
  received_at timestamptz not null default timezone('utc', now()),
  constraint uq_grn_business_number unique (business_id, grn_number)
);

create index if not exists idx_grn_business_branch on public.goods_received_notes (business_id, branch_id);
