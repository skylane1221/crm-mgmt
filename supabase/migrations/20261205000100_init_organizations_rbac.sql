-- Migration 0001: Extensions, Identity Profiles, Organizations, Branches & RBAC
-- Reversible notes: Drop tables in reverse dependency order if rolling back pre-production.

create extension if not exists pgcrypto;

-- Shared trigger helper for UTC updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- User profiles linked 1:1 with Supabase Auth users
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null,
  phone text,
  avatar_url text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Automatically provision profile row on auth.users insert
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    coalesce(new.email, '')
  )
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Tenant organizations (businesses)
create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text not null,
  gstin text,
  business_type text not null default 'Cafe & Bakery'
    check (business_type in ('Cafe & Bakery', 'Multi-Outlet Restaurant', 'QSR & Cloud Kitchen')),
  currency_code text not null default 'INR',
  timezone text not null default 'Asia/Kolkata',
  negative_stock_allowed boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz
);

create index if not exists idx_businesses_created_by on public.businesses (created_by);

create trigger trg_businesses_updated_at
  before update on public.businesses
  for each row execute function public.set_updated_at();

-- Business outlets / branches
create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  code text not null,
  city text not null default '',
  state text not null default '',
  address text,
  is_primary boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz,
  constraint uq_branches_business_code unique (business_id, code)
);

create index if not exists idx_branches_business_id on public.branches (business_id);

create trigger trg_branches_updated_at
  before update on public.branches
  for each row execute function public.set_updated_at();

-- RBAC Roles & Permissions
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique
    check (code in ('owner', 'admin', 'branch_manager', 'cashier', 'kitchen_staff', 'inventory_manager')),
  name text not null,
  description text not null default '',
  is_system boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.permissions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  resource text not null,
  action text not null,
  description text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  primary key (role_id, permission_id)
);

-- Business-level memberships
create table if not exists public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete restrict,
  status text not null default 'active'
    check (status in ('invited', 'active', 'suspended')),
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_business_memberships_biz_user unique (business_id, user_id)
);

create index if not exists idx_business_memberships_user_id on public.business_memberships (user_id);
create index if not exists idx_business_memberships_business_id on public.business_memberships (business_id);

create trigger trg_business_memberships_updated_at
  before update on public.business_memberships
  for each row execute function public.set_updated_at();

-- Branch-level memberships & per-branch role overrides
create table if not exists public.branch_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete restrict,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_branch_memberships_branch_user unique (branch_id, user_id)
);

create index if not exists idx_branch_memberships_user_id on public.branch_memberships (user_id);
create index if not exists idx_branch_memberships_business_branch on public.branch_memberships (business_id, branch_id);

create trigger trg_branch_memberships_updated_at
  before update on public.branch_memberships
  for each row execute function public.set_updated_at();

-- Seed canonical roles
insert into public.roles (code, name, description, is_system) values
  ('owner', 'Business Owner', 'Full tenant ownership, billing, RBAC, and all-branch operations.', true),
  ('admin', 'Administrator', 'Full operational and configuration access across assigned business.', true),
  ('branch_manager', 'Branch Manager', 'Branch operations, menu availability, refunds, inventory, and staff coordination.', true),
  ('cashier', 'Cashier / POS', 'POS order capture, customer lookup, and receipt handling.', true),
  ('kitchen_staff', 'Kitchen Staff', 'KDS queue viewing and kitchen preparation status transitions.', true),
  ('inventory_manager', 'Inventory Manager', 'Ingredient management, stock movements, recipes, suppliers, and POs.', true)
on conflict (code) do nothing;

-- Seed canonical permissions
insert into public.permissions (code, resource, action, description) values
  ('business.manage', 'business', 'manage', 'Update business settings and branches'),
  ('members.manage', 'members', 'manage', 'Invite users and assign branch roles'),
  ('menu.read', 'menu', 'read', 'View products, categories, and modifiers'),
  ('menu.write', 'menu', 'write', 'Create or update menu items and prices'),
  ('pos.operate', 'pos', 'operate', 'Create orders at POS terminal'),
  ('orders.read', 'orders', 'read', 'View orders and order history'),
  ('orders.cancel', 'orders', 'cancel', 'Cancel orders'),
  ('orders.refund', 'orders', 'refund', 'Issue payment refunds'),
  ('kds.read', 'kds', 'read', 'View kitchen display tickets'),
  ('kds.update', 'kds', 'update', 'Update kitchen ticket preparation status'),
  ('inventory.read', 'inventory', 'read', 'View ingredients and stock levels'),
  ('inventory.adjust', 'inventory', 'adjust', 'Create stock adjustments and waste entries'),
  ('procurement.manage', 'procurement', 'manage', 'Manage suppliers, purchase orders, and GRNs'),
  ('analytics.read', 'analytics', 'read', 'View sales and profitability analytics'),
  ('customers.manage', 'customers', 'manage', 'View and update CRM customers and loyalty')
on conflict (code) do nothing;

-- Role -> Permission mappings
with mapping(role_code, perm_code) as (
  values
    ('owner', 'business.manage'), ('owner', 'members.manage'), ('owner', 'menu.read'), ('owner', 'menu.write'),
    ('owner', 'pos.operate'), ('owner', 'orders.read'), ('owner', 'orders.cancel'), ('owner', 'orders.refund'),
    ('owner', 'kds.read'), ('owner', 'kds.update'), ('owner', 'inventory.read'), ('owner', 'inventory.adjust'),
    ('owner', 'procurement.manage'), ('owner', 'analytics.read'), ('owner', 'customers.manage'),

    ('admin', 'business.manage'), ('admin', 'members.manage'), ('admin', 'menu.read'), ('admin', 'menu.write'),
    ('admin', 'pos.operate'), ('admin', 'orders.read'), ('admin', 'orders.cancel'), ('admin', 'orders.refund'),
    ('admin', 'kds.read'), ('admin', 'kds.update'), ('admin', 'inventory.read'), ('admin', 'inventory.adjust'),
    ('admin', 'procurement.manage'), ('admin', 'analytics.read'), ('admin', 'customers.manage'),

    ('branch_manager', 'menu.read'), ('branch_manager', 'menu.write'), ('branch_manager', 'pos.operate'),
    ('branch_manager', 'orders.read'), ('branch_manager', 'orders.cancel'), ('branch_manager', 'orders.refund'),
    ('branch_manager', 'kds.read'), ('branch_manager', 'kds.update'), ('branch_manager', 'inventory.read'),
    ('branch_manager', 'inventory.adjust'), ('branch_manager', 'procurement.manage'),
    ('branch_manager', 'analytics.read'), ('branch_manager', 'customers.manage'),

    ('cashier', 'menu.read'), ('cashier', 'pos.operate'), ('cashier', 'orders.read'), ('cashier', 'customers.manage'),

    ('kitchen_staff', 'menu.read'), ('kitchen_staff', 'kds.read'), ('kitchen_staff', 'kds.update'),

    ('inventory_manager', 'menu.read'), ('inventory_manager', 'inventory.read'),
    ('inventory_manager', 'inventory.adjust'), ('inventory_manager', 'procurement.manage')
)
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from mapping m
join public.roles r on r.code = m.role_code
join public.permissions p on p.code = m.perm_code
on conflict do nothing;

-- Security-definer authorization helpers (prevent RLS recursion)
create or replace function public.is_business_member(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = target_business_id
      and bm.user_id = auth.uid()
      and bm.status = 'active'
  );
$$;

create or replace function public.has_business_admin_role(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.business_memberships bm
    join public.roles r on r.id = bm.role_id
    where bm.business_id = target_business_id
      and bm.user_id = auth.uid()
      and bm.status = 'active'
      and r.code in ('owner', 'admin')
  );
$$;

create or replace function public.is_branch_member(target_business_id uuid, target_branch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    public.has_business_admin_role(target_business_id)
    or (
      public.is_business_member(target_business_id)
      and exists (
        select 1
        from public.branch_memberships brm
        where brm.business_id = target_business_id
          and brm.branch_id = target_branch_id
          and brm.user_id = auth.uid()
          and brm.is_active = true
      )
    )
  );
$$;

create or replace function public.user_has_permission(
  target_business_id uuid,
  target_branch_id uuid,
  required_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    exists (
      select 1
      from public.business_memberships bm
      join public.roles r on r.id = bm.role_id
      join public.role_permissions rp on rp.role_id = r.id
      join public.permissions p on p.id = rp.permission_id
      where bm.business_id = target_business_id
        and bm.user_id = auth.uid()
        and bm.status = 'active'
        and r.code in ('owner', 'admin')
        and p.code = required_permission
    )
    or exists (
      select 1
      from public.business_memberships bm
      join public.branch_memberships brm
        on brm.business_id = bm.business_id
       and brm.user_id = bm.user_id
      join public.role_permissions rp on rp.role_id = brm.role_id
      join public.permissions p on p.id = rp.permission_id
      where bm.business_id = target_business_id
        and bm.user_id = auth.uid()
        and bm.status = 'active'
        and brm.branch_id = target_branch_id
        and brm.is_active = true
        and p.code = required_permission
    )
  );
$$;
