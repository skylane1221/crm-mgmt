-- Migration 0012: Phase 8 Procurement (Suppliers/PO/GRN), CRM & Loyalty, Server-Backed Analytics
-- Reuses existing tables from 0004 & 0005, adds supplier_items catalog pricing,
-- enforces permission checks (procurement.manage, customers.manage, analytics.read),
-- and integrates GRN receiving directly with the immutable stock_movements ledger.

-- 1. Supplier-Item catalog relationships & contracted rates
create table if not exists public.supplier_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  contracted_unit_cost numeric(12,2) not null default 0 check (contracted_unit_cost >= 0),
  lead_time_days integer not null default 2 check (lead_time_days >= 0),
  supplier_sku text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_supplier_items_supplier_ingredient unique (supplier_id, ingredient_id)
);

create index if not exists idx_supplier_items_business_supplier
  on public.supplier_items (business_id, supplier_id);

alter table public.supplier_items enable row level security;

create policy "supplier_items_select_business_member"
  on public.supplier_items for select
  using (public.is_business_member(business_id));

-- 2. Sequential PO / GRN numbering per business
create table if not exists public.business_procurement_sequences (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  last_po_seq bigint not null default 5000,
  last_grn_seq bigint not null default 4400,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.business_procurement_sequences enable row level security;

-- 3. Supplier Upsert RPC (procurement.manage)
create or replace function public.upsert_supplier_authorized(
  p_business_id uuid,
  p_supplier_id uuid default null,
  p_name text default '',
  p_contact_name text default null,
  p_phone text default null,
  p_email text default null,
  p_gstin text default null,
  p_status text default 'active',
  p_items jsonb default '[]'::jsonb
)
returns public.suppliers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_has_perm boolean;
  v_clean_name text := trim(coalesce(p_name, ''));
  v_supplier public.suppliers%rowtype;
  v_item jsonb;
  v_ing public.ingredients%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean_name = '' then
    raise exception 'Supplier name is required';
  end if;

  if p_status not in ('active', 'inactive') then
    raise exception 'Invalid supplier status: %', p_status;
  end if;

  select exists (
    select 1 from public.branches b
    where b.business_id = p_business_id
      and public.user_has_permission(p_business_id, b.id, 'procurement.manage')
  ) into v_has_perm;

  if not v_has_perm then
    raise exception 'Permission denied: missing procurement.manage';
  end if;

  if p_supplier_id is null then
    insert into public.suppliers (
      business_id, name, contact_name, phone, email, gstin, status
    ) values (
      p_business_id,
      v_clean_name,
      nullif(trim(coalesce(p_contact_name, '')), ''),
      nullif(trim(coalesce(p_phone, '')), ''),
      nullif(trim(coalesce(p_email, '')), ''),
      nullif(upper(trim(coalesce(p_gstin, ''))), ''),
      p_status
    )
    returning * into v_supplier;
  else
    update public.suppliers
    set name = v_clean_name,
        contact_name = nullif(trim(coalesce(p_contact_name, '')), ''),
        phone = nullif(trim(coalesce(p_phone, '')), ''),
        email = nullif(trim(coalesce(p_email, '')), ''),
        gstin = nullif(upper(trim(coalesce(p_gstin, ''))), ''),
        status = p_status
    where id = p_supplier_id
      and business_id = p_business_id
      and deleted_at is null
    returning * into v_supplier;

    if not found then
      raise exception 'Supplier not found for business';
    end if;
  end if;

  if jsonb_typeof(p_items) = 'array' then
    delete from public.supplier_items where supplier_id = v_supplier.id;
    for v_item in select * from jsonb_array_elements(p_items)
    loop
      select * into v_ing
      from public.ingredients
      where id = (v_item->>'ingredient_id')::uuid
        and business_id = p_business_id
        and deleted_at is null;

      if not found then
        raise exception 'Ingredient % not found for business', (v_item->>'ingredient_id');
      end if;

      insert into public.supplier_items (
        business_id, supplier_id, ingredient_id, contracted_unit_cost, lead_time_days, supplier_sku
      ) values (
        p_business_id,
        v_supplier.id,
        v_ing.id,
        round(greatest(0, coalesce((v_item->>'contracted_unit_cost')::numeric, 0)), 2),
        greatest(0, coalesce((v_item->>'lead_time_days')::integer, 2)),
        nullif(trim(coalesce(v_item->>'supplier_sku', '')), '')
      )
      on conflict (supplier_id, ingredient_id)
      do update set
        contracted_unit_cost = excluded.contracted_unit_cost,
        lead_time_days = excluded.lead_time_days,
        supplier_sku = excluded.supplier_sku;
    end loop;
  end if;

  return v_supplier;
end;
$$;

-- 4. Create Purchase Order RPC (procurement.manage)
create or replace function public.create_purchase_order(
  p_business_id uuid,
  p_branch_id uuid,
  p_supplier_id uuid,
  p_expected_date date default null,
  p_tax_amount numeric default 0,
  p_items jsonb default '[]'::jsonb
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_supplier public.suppliers%rowtype;
  v_next_seq bigint;
  v_po_number text;
  v_item jsonb;
  v_ing public.ingredients%rowtype;
  v_qty numeric(14,3);
  v_cost numeric(12,2);
  v_line_total numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_tax numeric(12,2) := round(greatest(0, coalesce(p_tax_amount, 0))::numeric, 2);
  v_total numeric(12,2);
  v_po public.purchase_orders%rowtype;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.user_has_permission(p_business_id, p_branch_id, 'procurement.manage') then
    raise exception 'Permission denied: missing procurement.manage for branch';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Purchase order must contain at least one item';
  end if;

  select * into v_supplier
  from public.suppliers
  where id = p_supplier_id
    and business_id = p_business_id
    and deleted_at is null;

  if not found then
    raise exception 'Supplier not found for business';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := round((v_item->>'ordered_qty')::numeric, 3);
    v_cost := round((v_item->>'unit_cost')::numeric, 2);
    if coalesce(v_qty, 0) <= 0 or coalesce(v_cost, 0) < 0 then
      raise exception 'Invalid ordered quantity or unit cost';
    end if;
    v_subtotal := round((v_subtotal + (v_qty * v_cost))::numeric, 2);
  end loop;

  v_total := round((v_subtotal + v_tax)::numeric, 2);

  insert into public.business_procurement_sequences (business_id, last_po_seq)
  values (p_business_id, 5001)
  on conflict (business_id)
  do update set
    last_po_seq = public.business_procurement_sequences.last_po_seq + 1,
    updated_at = timezone('utc', now())
  returning last_po_seq into v_next_seq;

  v_po_number := 'PO-' || v_next_seq::text;

  insert into public.purchase_orders (
    business_id, branch_id, supplier_id, po_number, status, expected_date, subtotal, tax_amount, total_amount, created_by
  ) values (
    p_business_id, p_branch_id, p_supplier_id, v_po_number, 'submitted', p_expected_date, v_subtotal, v_tax, v_total, v_uid
  )
  returning * into v_po;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_ing
    from public.ingredients
    where id = (v_item->>'ingredient_id')::uuid
      and business_id = p_business_id
      and deleted_at is null;

    if not found then
      raise exception 'Ingredient % not found', (v_item->>'ingredient_id');
    end if;

    v_qty := round((v_item->>'ordered_qty')::numeric, 3);
    v_cost := round((v_item->>'unit_cost')::numeric, 2);
    v_line_total := round((v_qty * v_cost)::numeric, 2);

    insert into public.purchase_order_items (
      business_id, purchase_order_id, ingredient_id, ordered_qty, received_qty, unit, unit_cost, line_total
    ) values (
      p_business_id, v_po.id, v_ing.id, v_qty, 0, v_ing.unit, v_cost, v_line_total
    );
  end loop;

  select coalesce(full_name, 'Procurement Staff') into v_actor_name
  from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id, p_branch_id, v_uid, coalesce(v_actor_name, 'Procurement Staff'), 'inventory',
    format('PO %s issued to %s', v_po_number, v_supplier.name),
    format('INR %s · %s line item(s)', v_total, jsonb_array_length(p_items))
  );

  return v_po;
end;
$$;

-- 5. Receive Goods Received Note (GRN) RPC: receives PO lines & posts purchase_received movements
create or replace function public.receive_purchase_order_grn(
  p_purchase_order_id uuid,
  p_supplier_invoice_ref text default null,
  p_notes text default null,
  p_receipts jsonb default '[]'::jsonb
)
returns public.goods_received_notes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_po public.purchase_orders%rowtype;
  v_po_item public.purchase_order_items%rowtype;
  v_rec jsonb;
  v_recv_qty numeric(14,3);
  v_next_grn_seq bigint;
  v_grn_number text;
  v_grn public.goods_received_notes%rowtype;
  v_remaining_open boolean;
  v_any_received boolean := false;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_po
  from public.purchase_orders
  where id = p_purchase_order_id
  for update;

  if not found then
    raise exception 'Purchase order not found';
  end if;

  if not public.user_has_permission(v_po.business_id, v_po.branch_id, 'procurement.manage') then
    raise exception 'Permission denied: missing procurement.manage';
  end if;

  if v_po.status in ('received', 'cancelled') then
    raise exception 'Cannot receive goods for a % purchase order', v_po.status;
  end if;

  if p_receipts is null or jsonb_typeof(p_receipts) <> 'array' or jsonb_array_length(p_receipts) = 0 then
    raise exception 'Specify at least one received quantity line';
  end if;

  insert into public.business_procurement_sequences (business_id, last_grn_seq)
  values (v_po.business_id, 4401)
  on conflict (business_id)
  do update set
    last_grn_seq = public.business_procurement_sequences.last_grn_seq + 1,
    updated_at = timezone('utc', now())
  returning last_grn_seq into v_next_grn_seq;

  v_grn_number := 'GRN-' || v_next_grn_seq::text;

  insert into public.goods_received_notes (
    business_id, branch_id, purchase_order_id, grn_number, supplier_invoice_ref, received_by, notes
  ) values (
    v_po.business_id,
    v_po.branch_id,
    v_po.id,
    v_grn_number,
    nullif(trim(coalesce(p_supplier_invoice_ref, '')), ''),
    v_uid,
    nullif(trim(coalesce(p_notes, '')), '')
  )
  returning * into v_grn;

  for v_rec in select * from jsonb_array_elements(p_receipts)
  loop
    v_recv_qty := round(coalesce((v_rec->>'received_qty')::numeric, 0), 3);
    if v_recv_qty <= 0 then
      continue;
    end if;

    select * into v_po_item
    from public.purchase_order_items
    where id = (v_rec->>'po_item_id')::uuid
      and purchase_order_id = v_po.id
    for update;

    if not found then
      raise exception 'PO line item not found on order %', v_po.po_number;
    end if;

    if (v_po_item.received_qty + v_recv_qty) > v_po_item.ordered_qty then
      raise exception 'Received quantity exceeds ordered quantity on PO line %', v_po_item.id;
    end if;

    v_any_received := true;

    update public.purchase_order_items
    set received_qty = round((received_qty + v_recv_qty)::numeric, 3)
    where id = v_po_item.id;

    perform public.apply_stock_movement(
      v_po.business_id,
      v_po.branch_id,
      v_po_item.ingredient_id,
      'purchase_received',
      v_recv_qty,
      'grn',
      v_grn.id,
      format('%s · PO %s%s', v_grn_number, v_po.po_number, coalesce(' · Inv ' || nullif(trim(p_supplier_invoice_ref), ''), '')),
      v_uid
    );

    -- Update latest branch unit_cost smoothly on GRN receipt
    update public.stock_balances
    set unit_cost = v_po_item.unit_cost
    where business_id = v_po.business_id
      and branch_id = v_po.branch_id
      and ingredient_id = v_po_item.ingredient_id;
  end loop;

  if not v_any_received then
    raise exception 'At least one positive received quantity is required';
  end if;

  select exists (
    select 1 from public.purchase_order_items
    where purchase_order_id = v_po.id
      and received_qty < ordered_qty
  ) into v_remaining_open;

  update public.purchase_orders
  set status = case when v_remaining_open then 'partially_received' else 'received' end
  where id = v_po.id;

  select coalesce(full_name, 'Receiving Staff') into v_actor_name
  from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_po.business_id,
    v_po.branch_id,
    v_uid,
    coalesce(v_actor_name, 'Receiving Staff'),
    'inventory',
    format('GRN %s posted for %s', v_grn_number, v_po.po_number),
    coalesce(nullif(trim(coalesce(p_supplier_invoice_ref, '')), ''), 'Stock balances updated')
  );

  return v_grn;
end;
$$;

create or replace function public.cancel_purchase_order(p_purchase_order_id uuid)
returns public.purchase_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_po public.purchase_orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_po from public.purchase_orders where id = p_purchase_order_id for update;
  if not found then
    raise exception 'Purchase order not found';
  end if;

  if not public.user_has_permission(v_po.business_id, v_po.branch_id, 'procurement.manage') then
    raise exception 'Permission denied: missing procurement.manage';
  end if;

  if v_po.status in ('partially_received', 'received') then
    raise exception 'Cannot cancel a purchase order that has received goods';
  end if;

  update public.purchase_orders set status = 'cancelled' where id = v_po.id returning * into v_po;
  return v_po;
end;
$$;

-- 6. CRM Customer Upsert, Loyalty Adjustments & Privacy Anonymization (customers.manage)
create or replace function public.upsert_customer_authorized(
  p_business_id uuid,
  p_customer_id uuid default null,
  p_full_name text default '',
  p_phone text default null,
  p_email text default null,
  p_segment text default 'regular',
  p_marketing_opt_in boolean default false,
  p_notes text default null
)
returns public.customers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_has_perm boolean;
  v_clean_name text := trim(coalesce(p_full_name, ''));
  v_existing public.customers%rowtype;
  v_customer public.customers%rowtype;
  v_role_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean_name = '' then
    raise exception 'Customer name is required';
  end if;

  if p_segment not in ('vip', 'regular', 'new', 'at_risk') then
    raise exception 'Invalid customer segment: %', p_segment;
  end if;

  select exists (
    select 1 from public.branches b
    where b.business_id = p_business_id
      and public.user_has_permission(p_business_id, b.id, 'customers.manage')
  ) into v_has_perm;

  if not v_has_perm then
    raise exception 'Permission denied: missing customers.manage';
  end if;

  if p_customer_id is null then
    insert into public.customers (
      business_id, full_name, phone, email, segment, marketing_opt_in, consent_updated_at, notes
    ) values (
      p_business_id,
      v_clean_name,
      nullif(trim(coalesce(p_phone, '')), ''),
      nullif(lower(trim(coalesce(p_email, ''))), ''),
      p_segment,
      coalesce(p_marketing_opt_in, false),
      timezone('utc', now()),
      nullif(trim(coalesce(p_notes, '')), '')
    )
    returning * into v_customer;

    insert into public.loyalty_accounts (business_id, customer_id, points_balance, tier)
    values (p_business_id, v_customer.id, 0, 'bronze')
    on conflict (business_id, customer_id) do nothing;
  else
    select * into v_existing
    from public.customers
    where id = p_customer_id
      and business_id = p_business_id
      and deleted_at is null
    for update;

    if not found then
      raise exception 'Customer not found';
    end if;

    update public.customers
    set full_name = v_clean_name,
        phone = nullif(trim(coalesce(p_phone, '')), ''),
        email = nullif(lower(trim(coalesce(p_email, ''))), ''),
        segment = p_segment,
        marketing_opt_in = coalesce(p_marketing_opt_in, false),
        consent_updated_at = case
          when v_existing.marketing_opt_in <> coalesce(p_marketing_opt_in, false)
            then timezone('utc', now())
          else v_existing.consent_updated_at
        end,
        notes = nullif(trim(coalesce(p_notes, '')), '')
    where id = v_existing.id
    returning * into v_customer;
  end if;

  v_role_id := null;
  return v_customer;
end;
$$;

create or replace function public.adjust_loyalty_points_authorized(
  p_customer_id uuid,
  p_points_delta integer,
  p_reason text default 'Manual adjustment',
  p_order_id uuid default null
)
returns public.loyalty_accounts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers%rowtype;
  v_has_perm boolean;
  v_acct public.loyalty_accounts%rowtype;
  v_next_pts integer;
  v_next_tier text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if coalesce(p_points_delta, 0) = 0 then
    raise exception 'Loyalty points delta must be non-zero';
  end if;

  select * into v_customer
  from public.customers
  where id = p_customer_id and deleted_at is null;

  if not found then
    raise exception 'Customer not found';
  end if;

  select exists (
    select 1 from public.branches b
    where b.business_id = v_customer.business_id
      and public.user_has_permission(v_customer.business_id, b.id, 'customers.manage')
  ) into v_has_perm;

  if not v_has_perm then
    raise exception 'Permission denied: missing customers.manage';
  end if;

  insert into public.loyalty_accounts (business_id, customer_id, points_balance, tier)
  values (v_customer.business_id, v_customer.id, 0, 'bronze')
  on conflict (business_id, customer_id) do nothing;

  select * into v_acct
  from public.loyalty_accounts
  where business_id = v_customer.business_id
    and customer_id = v_customer.id
  for update;

  v_next_pts := v_acct.points_balance + p_points_delta;
  if v_next_pts < 0 then
    raise exception 'Insufficient loyalty points (current balance: %)', v_acct.points_balance;
  end if;

  v_next_tier := case
    when v_next_pts >= 1500 then 'gold'
    when v_next_pts >= 500 then 'silver'
    else 'bronze'
  end;

  update public.loyalty_accounts
  set points_balance = v_next_pts,
      tier = v_next_tier
  where id = v_acct.id
  returning * into v_acct;

  insert into public.loyalty_transactions (
    business_id, loyalty_account_id, order_id, points_delta, reason
  ) values (
    v_customer.business_id,
    v_acct.id,
    p_order_id,
    p_points_delta,
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Loyalty adjustment')
  );

  return v_acct;
end;
$$;

create or replace function public.anonymize_customer_pii_authorized(
  p_customer_id uuid,
  p_reason text default 'Privacy retention request'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_customer public.customers%rowtype;
  v_has_perm boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found then
    raise exception 'Customer not found';
  end if;

  select exists (
    select 1 from public.branches b
    where b.business_id = v_customer.business_id
      and public.user_has_permission(v_customer.business_id, b.id, 'customers.manage')
  ) into v_has_perm;

  if not v_has_perm then
    raise exception 'Permission denied: missing customers.manage';
  end if;

  update public.customers
  set full_name = 'Anonymized Guest',
      phone = null,
      email = null,
      notes = null,
      marketing_opt_in = false,
      consent_updated_at = timezone('utc', now()),
      deleted_at = timezone('utc', now())
  where id = v_customer.id;

  insert into public.activity_logs (
    business_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_customer.business_id,
    v_uid,
    coalesce((select full_name from public.profiles where id = v_uid), 'Manager'),
    'system',
    'Customer PII anonymized',
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Retention / erasure policy executed')
  );

  return v_customer.id;
end;
$$;

-- 7. Server-Backed Reporting & Analytics RPC (no hardcoded fixtures)
create or replace function public.get_business_analytics_report(
  p_business_id uuid,
  p_branch_ids uuid[],
  p_start_at timestamptz,
  p_end_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bid uuid;
  v_summary jsonb;
  v_by_branch jsonb;
  v_by_channel jsonb;
  v_by_product jsonb;
  v_by_category jsonb;
  v_daily_trend jsonb;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_branch_ids is null or array_length(p_branch_ids, 1) is null then
    return jsonb_build_object(
      'summary', jsonb_build_object(
        'gross_sales', 0, 'net_sales', 0, 'taxes', 0, 'discounts', 0, 'refunds', 0,
        'total_orders', 0, 'cancelled_orders', 0, 'avg_order_value', 0,
        'cogs_estimate', 0, 'gross_profit', 0, 'food_cost_pct', 0,
        'inventory_valuation', 0, 'stock_wastage_value', 0
      ),
      'by_branch', '[]'::jsonb,
      'by_channel', '[]'::jsonb,
      'by_product', '[]'::jsonb,
      'by_category', '[]'::jsonb,
      'daily_trend', '[]'::jsonb
    );
  end if;

  foreach v_bid in array p_branch_ids
  loop
    if not public.user_has_permission(p_business_id, v_bid, 'analytics.read') then
      raise exception 'Permission denied: missing analytics.read for branch %', v_bid;
    end if;
  end loop;

  with valid_orders as (
    select *
    from public.orders o
    where o.business_id = p_business_id
      and o.branch_id = any(p_branch_ids)
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
      and o.kitchen_status <> 'Cancelled'
      and coalesce(o.order_status, 'confirmed') <> 'cancelled'
  ),
  cancelled_orders as (
    select count(*)::integer as cnt
    from public.orders o
    where o.business_id = p_business_id
      and o.branch_id = any(p_branch_ids)
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
      and (o.kitchen_status = 'Cancelled' or o.order_status = 'cancelled')
  ),
  refund_sum as (
    select coalesce(sum(r.amount), 0)::numeric(12,2) as total_refunds
    from public.refunds r
    where r.business_id = p_business_id
      and r.branch_id = any(p_branch_ids)
      and r.status = 'processed'
      and r.created_at >= p_start_at
      and r.created_at <= p_end_at
  ),
  item_cogs as (
    select
      coalesce(sum(oi.quantity * coalesce(p.cost_price, 0)), 0)::numeric(12,2) as total_cogs
    from public.order_items oi
    join valid_orders vo on vo.id = oi.order_id
    left join public.products p on p.id = oi.product_id
  ),
  inv_val as (
    select coalesce(sum(sb.quantity * sb.unit_cost), 0)::numeric(12,2) as valuation
    from public.stock_balances sb
    where sb.business_id = p_business_id
      and sb.branch_id = any(p_branch_ids)
  ),
  waste_val as (
    select coalesce(sum(abs(sm.quantity_delta) * coalesce(sb.unit_cost, i.default_unit_cost, 0)), 0)::numeric(12,2) as total_waste
    from public.stock_movements sm
    join public.ingredients i on i.id = sm.ingredient_id
    left join public.stock_balances sb
      on sb.branch_id = sm.branch_id and sb.ingredient_id = sm.ingredient_id
    where sm.business_id = p_business_id
      and sm.branch_id = any(p_branch_ids)
      and sm.movement_type = 'waste'
      and sm.created_at >= p_start_at
      and sm.created_at <= p_end_at
  ),
  agg as (
    select
      coalesce(sum(total_amount), 0)::numeric(12,2) as gross_sales,
      coalesce(sum(greatest(0, subtotal - discount_amount)), 0)::numeric(12,2) as net_sales,
      coalesce(sum(tax_amount), 0)::numeric(12,2) as taxes,
      coalesce(sum(discount_amount), 0)::numeric(12,2) as discounts,
      count(*)::integer as total_orders
    from valid_orders
  )
  select jsonb_build_object(
    'gross_sales', a.gross_sales,
    'net_sales', a.net_sales,
    'taxes', a.taxes,
    'discounts', a.discounts,
    'refunds', rs.total_refunds,
    'total_orders', a.total_orders,
    'cancelled_orders', co.cnt,
    'avg_order_value', case when a.total_orders > 0 then round(a.gross_sales / a.total_orders, 2) else 0 end,
    'cogs_estimate', ic.total_cogs,
    'gross_profit', round(greatest(0, a.net_sales - rs.total_refunds - ic.total_cogs), 2),
    'food_cost_pct', case when a.net_sales > 0 then round((ic.total_cogs / a.net_sales) * 100, 1) else 0 end,
    'inventory_valuation', iv.valuation,
    'stock_wastage_value', wv.total_waste
  ) into v_summary
  from agg a, cancelled_orders co, refund_sum rs, item_cogs ic, inv_val iv, waste_val wv;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_by_branch
  from (
    select
      b.id as branch_id,
      b.name as branch_name,
      b.code as branch_code,
      count(o.id) filter (where o.kitchen_status <> 'Cancelled')::integer as orders_count,
      coalesce(sum(o.total_amount) filter (where o.kitchen_status <> 'Cancelled'), 0)::numeric(12,2) as gross_sales,
      coalesce(sum(o.subtotal - o.discount_amount) filter (where o.kitchen_status <> 'Cancelled'), 0)::numeric(12,2) as net_sales
    from public.branches b
    left join public.orders o
      on o.branch_id = b.id
      and o.business_id = p_business_id
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
    where b.id = any(p_branch_ids)
    group by b.id, b.name, b.code
    order by gross_sales desc
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_by_channel
  from (
    select
      o.order_type,
      count(*)::integer as orders_count,
      coalesce(sum(o.total_amount), 0)::numeric(12,2) as gross_sales
    from public.orders o
    where o.business_id = p_business_id
      and o.branch_id = any(p_branch_ids)
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
      and o.kitchen_status <> 'Cancelled'
    group by o.order_type
    order by gross_sales desc
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_by_product
  from (
    select
      oi.product_id,
      max(oi.product_name) as product_name,
      max(oi.sku) as sku,
      coalesce(max(c.name), 'Uncategorized') as category_name,
      sum(oi.quantity)::integer as units_sold,
      coalesce(sum(oi.line_total), 0)::numeric(12,2) as revenue,
      coalesce(sum(oi.quantity * coalesce(p.cost_price, 0)), 0)::numeric(12,2) as cogs
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    left join public.products p on p.id = oi.product_id
    left join public.categories c on c.id = p.category_id
    where o.business_id = p_business_id
      and o.branch_id = any(p_branch_ids)
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
      and o.kitchen_status <> 'Cancelled'
    group by oi.product_id
    order by revenue desc
    limit 20
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_by_category
  from (
    select
      coalesce(c.name, 'Uncategorized') as category_name,
      sum(oi.quantity)::integer as units_sold,
      coalesce(sum(oi.line_total), 0)::numeric(12,2) as revenue
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    left join public.products p on p.id = oi.product_id
    left join public.categories c on c.id = p.category_id
    where o.business_id = p_business_id
      and o.branch_id = any(p_branch_ids)
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
      and o.kitchen_status <> 'Cancelled'
    group by coalesce(c.name, 'Uncategorized')
    order by revenue desc
  ) t;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_daily_trend
  from (
    select
      to_char(date_trunc('day', o.created_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') as date,
      coalesce(sum(o.total_amount), 0)::numeric(12,2) as gross_sales,
      coalesce(sum(o.subtotal - o.discount_amount), 0)::numeric(12,2) as net_sales,
      count(*)::integer as orders_count
    from public.orders o
    where o.business_id = p_business_id
      and o.branch_id = any(p_branch_ids)
      and o.created_at >= p_start_at
      and o.created_at <= p_end_at
      and o.kitchen_status <> 'Cancelled'
    group by 1
    order by 1 asc
  ) t;

  return jsonb_build_object(
    'summary', v_summary,
    'by_branch', v_by_branch,
    'by_channel', v_by_channel,
    'by_product', v_by_product,
    'by_category', v_by_category,
    'daily_trend', v_daily_trend
  );
end;
$$;

revoke all on function public.upsert_supplier_authorized(uuid, uuid, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.upsert_supplier_authorized(uuid, uuid, text, text, text, text, text, text, jsonb) to authenticated;

revoke all on function public.create_purchase_order(uuid, uuid, uuid, date, numeric, jsonb) from public;
grant execute on function public.create_purchase_order(uuid, uuid, uuid, date, numeric, jsonb) to authenticated;

revoke all on function public.receive_purchase_order_grn(uuid, text, text, jsonb) from public;
grant execute on function public.receive_purchase_order_grn(uuid, text, text, jsonb) to authenticated;

revoke all on function public.cancel_purchase_order(uuid) from public;
grant execute on function public.cancel_purchase_order(uuid) to authenticated;

revoke all on function public.upsert_customer_authorized(uuid, uuid, text, text, text, text, boolean, text) from public;
grant execute on function public.upsert_customer_authorized(uuid, uuid, text, text, text, text, boolean, text) to authenticated;

revoke all on function public.adjust_loyalty_points_authorized(uuid, integer, text, uuid) from public;
grant execute on function public.adjust_loyalty_points_authorized(uuid, integer, text, uuid) to authenticated;

revoke all on function public.anonymize_customer_pii_authorized(uuid, text) from public;
grant execute on function public.anonymize_customer_pii_authorized(uuid, text) to authenticated;

revoke all on function public.get_business_analytics_report(uuid, uuid[], timestamptz, timestamptz) from public;
grant execute on function public.get_business_analytics_report(uuid, uuid[], timestamptz, timestamptz) to authenticated;
