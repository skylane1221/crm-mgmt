-- Migration 0011: Phase 7 Transactional Stock Ledger, Recipes (BOM) & POS Recipe Depletion
-- 1. Adds unit conversion helper (kg<->g, L<->ml) and atomic apply_stock_movement ledger helper.
-- 2. Adds create_branch_ingredient and adjust_branch_stock RPCs enforcing negative_stock_allowed.
-- 3. Adds upsert_product_recipe & delete_product_recipe RPCs with unit compatibility verification.
-- 4. Updates create_pos_order to deduct recipe ingredients atomically on confirmed POS orders.

create or replace function public.convert_stock_unit(
  p_qty numeric,
  p_from_unit text,
  p_to_unit text
)
returns numeric
language plpgsql
immutable
as $$
begin
  if p_from_unit = p_to_unit then
    return coalesce(p_qty, 0);
  end if;

  if p_from_unit = 'g' and p_to_unit = 'kg' then
    return coalesce(p_qty, 0) / 1000.0;
  elsif p_from_unit = 'kg' and p_to_unit = 'g' then
    return coalesce(p_qty, 0) * 1000.0;
  elsif p_from_unit = 'ml' and p_to_unit = 'L' then
    return coalesce(p_qty, 0) / 1000.0;
  elsif p_from_unit = 'L' and p_to_unit = 'ml' then
    return coalesce(p_qty, 0) * 1000.0;
  end if;

  raise exception 'Incompatible stock units: cannot convert % to %', p_from_unit, p_to_unit;
end;
$$;

-- Internal transactional helper enforcing negative_stock_allowed and writing stock_movements
create or replace function public.apply_stock_movement(
  p_business_id uuid,
  p_branch_id uuid,
  p_ingredient_id uuid,
  p_movement_type text,
  p_quantity_delta numeric,
  p_reference_type text default null,
  p_reference_id uuid default null,
  p_notes text default null,
  p_actor_id uuid default auth.uid()
)
returns table (
  balance_id uuid,
  movement_id uuid,
  previous_qty numeric,
  new_qty numeric,
  unit text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allow_negative boolean := false;
  v_balance public.stock_balances%rowtype;
  v_ing public.ingredients%rowtype;
  v_prev numeric(14,3);
  v_next numeric(14,3);
  v_mov_id uuid;
begin
  if p_movement_type not in (
    'purchase_received',
    'sale_consumption',
    'manual_adjustment',
    'waste',
    'transfer',
    'return',
    'stock_correction'
  ) then
    raise exception 'Invalid movement_type: %', p_movement_type;
  end if;

  select b.negative_stock_allowed into v_allow_negative
  from public.businesses b
  where b.id = p_business_id;

  select * into v_ing
  from public.ingredients i
  where i.id = p_ingredient_id
    and i.business_id = p_business_id
    and i.deleted_at is null;

  if not found then
    raise exception 'Ingredient % not found for business', p_ingredient_id;
  end if;

  select * into v_balance
  from public.stock_balances sb
  where sb.business_id = p_business_id
    and sb.branch_id = p_branch_id
    and sb.ingredient_id = p_ingredient_id
  for update;

  if not found then
    insert into public.stock_balances (
      business_id, branch_id, ingredient_id, quantity, reorder_threshold, unit_cost
    ) values (
      p_business_id, p_branch_id, p_ingredient_id, 0, 0, v_ing.default_unit_cost
    )
    returning * into v_balance;
  end if;

  v_prev := round(v_balance.quantity::numeric, 3);
  v_next := round((v_prev + coalesce(p_quantity_delta, 0))::numeric, 3);

  if v_next < 0 and not coalesce(v_allow_negative, false) then
    raise exception 'Insufficient stock for % at branch (available: % %, required change: % %)',
      v_ing.name, v_prev, v_ing.unit, abs(p_quantity_delta), v_ing.unit;
  end if;

  update public.stock_balances
  set quantity = v_next,
      last_restocked_at = case
        when p_quantity_delta > 0 then timezone('utc', now())
        else last_restocked_at
      end
  where id = v_balance.id;

  insert into public.stock_movements (
    business_id,
    branch_id,
    ingredient_id,
    movement_type,
    quantity_delta,
    unit,
    balance_after,
    reference_type,
    reference_id,
    notes,
    created_by
  ) values (
    p_business_id,
    p_branch_id,
    p_ingredient_id,
    p_movement_type,
    round(coalesce(p_quantity_delta, 0)::numeric, 3),
    v_ing.unit,
    v_next,
    p_reference_type,
    p_reference_id,
    nullif(trim(coalesce(p_notes, '')), ''),
    p_actor_id
  )
  returning id into v_mov_id;

  return query
  select v_balance.id, v_mov_id, v_prev, v_next, v_ing.unit;
end;
$$;

-- Create tenant ingredient + branch stock balance + initial opening ledger movement atomically
create or replace function public.create_branch_ingredient(
  p_business_id uuid,
  p_branch_id uuid,
  p_name text,
  p_sku text,
  p_category text,
  p_quantity numeric,
  p_unit text,
  p_reorder_threshold numeric,
  p_unit_cost numeric
)
returns table (
  stock_balance_id uuid,
  ingredient_id uuid,
  branch_id uuid,
  name text,
  sku text,
  category text,
  quantity numeric,
  unit text,
  reorder_threshold numeric,
  unit_cost numeric,
  last_restocked_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_sku text := upper(trim(coalesce(p_sku, '')));
  v_clean_name text := trim(coalesce(p_name, ''));
  v_ing public.ingredients%rowtype;
  v_balance public.stock_balances%rowtype;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.user_has_permission(p_business_id, p_branch_id, 'inventory.adjust') then
    raise exception 'Permission denied: missing inventory.adjust for branch';
  end if;

  if v_clean_name = '' or v_clean_sku = '' then
    raise exception 'Ingredient name and SKU are required';
  end if;

  if coalesce(p_quantity, 0) < 0 or coalesce(p_reorder_threshold, 0) < 0 or coalesce(p_unit_cost, 0) < 0 then
    raise exception 'Quantity, reorder threshold, and unit cost must be non-negative';
  end if;

  insert into public.ingredients (
    business_id, name, sku, category, unit, default_unit_cost
  ) values (
    p_business_id, v_clean_name, v_clean_sku, p_category, p_unit, round(p_unit_cost::numeric, 2)
  )
  on conflict (business_id, sku)
  do update set
    name = excluded.name,
    category = excluded.category,
    default_unit_cost = excluded.default_unit_cost,
    deleted_at = null
  returning * into v_ing;

  if v_ing.unit <> p_unit then
    raise exception 'Ingredient SKU % already exists with unit %', v_clean_sku, v_ing.unit;
  end if;

  if exists (
    select 1 from public.stock_balances sb
    where sb.branch_id = p_branch_id and sb.ingredient_id = v_ing.id
  ) then
    raise exception 'Ingredient SKU % is already tracked at this branch', v_clean_sku;
  end if;

  insert into public.stock_balances (
    business_id,
    branch_id,
    ingredient_id,
    quantity,
    reorder_threshold,
    unit_cost,
    last_restocked_at
  ) values (
    p_business_id,
    p_branch_id,
    v_ing.id,
    0,
    round(p_reorder_threshold::numeric, 3),
    round(p_unit_cost::numeric, 2),
    timezone('utc', now())
  )
  returning * into v_balance;

  if p_quantity > 0 then
    perform public.apply_stock_movement(
      p_business_id,
      p_branch_id,
      v_ing.id,
      'purchase_received',
      p_quantity,
      'opening_stock',
      v_balance.id,
      'Initial branch stock registration',
      v_uid
    );
  end if;

  select * into v_balance from public.stock_balances where id = v_balance.id;

  select coalesce(full_name, 'Inventory Staff') into v_actor_name
  from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id,
    p_branch_id,
    v_uid,
    coalesce(v_actor_name, 'Inventory Staff'),
    'inventory',
    format('Ingredient added: %s', v_ing.name),
    format('Initial stock %s %s', v_balance.quantity, v_ing.unit)
  );

  return query
  select
    v_balance.id,
    v_ing.id,
    v_balance.branch_id,
    v_ing.name,
    v_ing.sku,
    v_ing.category,
    v_balance.quantity,
    v_ing.unit,
    v_balance.reorder_threshold,
    v_balance.unit_cost,
    coalesce(v_balance.last_restocked_at, v_balance.updated_at);
end;
$$;

-- Audited manual / waste / restock / correction adjustment RPC
create or replace function public.adjust_branch_stock(
  p_stock_balance_id uuid,
  p_adjustment_mode text,
  p_movement_type text default 'manual_adjustment',
  p_amount numeric default 0,
  p_reason text default 'Manual stock adjustment'
)
returns table (
  stock_balance_id uuid,
  adjustment_id uuid,
  movement_id uuid,
  ingredient_id uuid,
  branch_id uuid,
  previous_qty numeric,
  delta_qty numeric,
  new_qty numeric,
  unit text,
  reason text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_balance public.stock_balances%rowtype;
  v_ing public.ingredients%rowtype;
  v_clean_reason text := coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Manual stock adjustment');
  v_amount numeric(14,3) := round(coalesce(p_amount, 0)::numeric, 3);
  v_delta numeric(14,3);
  v_target_qty numeric(14,3);
  v_applied record;
  v_adj public.stock_adjustments%rowtype;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_adjustment_mode not in ('add', 'deduct', 'set') then
    raise exception 'Invalid adjustment_mode: %', p_adjustment_mode;
  end if;

  if v_amount < 0 then
    raise exception 'Adjustment amount must be zero or greater';
  end if;

  select * into v_balance
  from public.stock_balances sb
  where sb.id = p_stock_balance_id
  for update;

  if not found then
    raise exception 'Stock balance record not found';
  end if;

  if not public.user_has_permission(v_balance.business_id, v_balance.branch_id, 'inventory.adjust') then
    raise exception 'Permission denied: missing inventory.adjust for branch';
  end if;

  select * into v_ing
  from public.ingredients i
  where i.id = v_balance.ingredient_id;

  if p_adjustment_mode = 'add' then
    v_delta := v_amount;
  elsif p_adjustment_mode = 'deduct' then
    v_delta := -v_amount;
  else
    v_target_qty := v_amount;
    v_delta := round((v_target_qty - v_balance.quantity)::numeric, 3);
  end if;

  select * into v_applied
  from public.apply_stock_movement(
    v_balance.business_id,
    v_balance.branch_id,
    v_balance.ingredient_id,
    coalesce(nullif(trim(p_movement_type), ''), 'manual_adjustment'),
    v_delta,
    'manual_adjustment',
    v_balance.id,
    v_clean_reason,
    v_uid
  );

  insert into public.stock_adjustments (
    business_id,
    branch_id,
    ingredient_id,
    movement_id,
    adjustment_mode,
    previous_qty,
    new_qty,
    reason,
    created_by
  ) values (
    v_balance.business_id,
    v_balance.branch_id,
    v_balance.ingredient_id,
    v_applied.movement_id,
    p_adjustment_mode,
    v_applied.previous_qty,
    v_applied.new_qty,
    v_clean_reason,
    v_uid
  )
  returning * into v_adj;

  select coalesce(full_name, 'Inventory Staff') into v_actor_name
  from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_balance.business_id,
    v_balance.branch_id,
    v_uid,
    coalesce(v_actor_name, 'Inventory Staff'),
    'inventory',
    format('Stock adjusted (%s): %s', p_movement_type, v_ing.name),
    format('%s %s → %s %s (%s)', v_applied.previous_qty, v_applied.unit, v_applied.new_qty, v_applied.unit, v_clean_reason)
  );

  return query
  select
    v_balance.id,
    v_adj.id,
    v_applied.movement_id,
    v_balance.ingredient_id,
    v_balance.branch_id,
    v_applied.previous_qty,
    v_delta,
    v_applied.new_qty,
    v_applied.unit,
    v_adj.reason,
    v_adj.created_at;
end;
$$;

-- Recipe (BOM) Upsert & Delete RPCs with unit compatibility verification
create or replace function public.upsert_product_recipe(
  p_business_id uuid,
  p_product_id uuid,
  p_variant_id uuid default null,
  p_yield_qty numeric default 1,
  p_notes text default null,
  p_items jsonb default '[]'::jsonb
)
returns public.recipes
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_has_perm boolean;
  v_product public.products%rowtype;
  v_recipe public.recipes%rowtype;
  v_item jsonb;
  v_ing public.ingredients%rowtype;
  v_unit text;
  v_qty numeric;
  v_waste numeric;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select exists (
    select 1
    from public.branches b
    where b.business_id = p_business_id
      and (
        public.user_has_permission(p_business_id, b.id, 'inventory.adjust')
        or public.user_has_permission(p_business_id, b.id, 'menu.write')
      )
  ) into v_has_perm;

  if not v_has_perm then
    raise exception 'Permission denied: requires inventory.adjust or menu.write';
  end if;

  if coalesce(p_yield_qty, 0) <= 0 then
    raise exception 'Recipe yield quantity must be greater than zero';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Recipe must specify at least one ingredient';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id
    and business_id = p_business_id
    and deleted_at is null;

  if not found then
    raise exception 'Product not found for business';
  end if;

  if p_variant_id is not null and not exists (
    select 1 from public.product_variants pv
    where pv.id = p_variant_id and pv.product_id = p_product_id and pv.business_id = p_business_id
  ) then
    raise exception 'Variant does not belong to product';
  end if;

  if p_variant_id is null then
    insert into public.recipes (business_id, product_id, variant_id, yield_qty, notes)
    values (p_business_id, p_product_id, null, round(p_yield_qty::numeric, 3), nullif(trim(coalesce(p_notes, '')), ''))
    on conflict (product_id) where (variant_id is null)
    do update set
      yield_qty = excluded.yield_qty,
      notes = excluded.notes
    returning * into v_recipe;
  else
    insert into public.recipes (business_id, product_id, variant_id, yield_qty, notes)
    values (p_business_id, p_product_id, p_variant_id, round(p_yield_qty::numeric, 3), nullif(trim(coalesce(p_notes, '')), ''))
    on conflict (product_id, variant_id) where (variant_id is not null)
    do update set
      yield_qty = excluded.yield_qty,
      notes = excluded.notes
    returning * into v_recipe;
  end if;

  delete from public.recipe_items where recipe_id = v_recipe.id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_ing
    from public.ingredients
    where id = (v_item->>'ingredient_id')::uuid
      and business_id = p_business_id
      and deleted_at is null;

    if not found then
      raise exception 'Recipe ingredient % not found', (v_item->>'ingredient_id');
    end if;

    v_unit := v_item->>'unit';
    v_qty := round((v_item->>'quantity')::numeric, 3);
    v_waste := round(coalesce((v_item->>'wastage_pct')::numeric, 0), 2);

    if v_qty <= 0 then
      raise exception 'Recipe ingredient quantity must be positive';
    end if;

    -- Validate unit compatibility upfront
    perform public.convert_stock_unit(v_qty, v_unit, v_ing.unit);

    insert into public.recipe_items (
      business_id, recipe_id, ingredient_id, quantity, unit, wastage_pct
    ) values (
      p_business_id, v_recipe.id, v_ing.id, v_qty, v_unit, v_waste
    );
  end loop;

  return v_recipe;
end;
$$;

create or replace function public.delete_product_recipe(p_recipe_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_recipe public.recipes%rowtype;
  v_has_perm boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_recipe from public.recipes where id = p_recipe_id;
  if not found then
    raise exception 'Recipe not found';
  end if;

  select exists (
    select 1
    from public.branches b
    where b.business_id = v_recipe.business_id
      and (
        public.user_has_permission(v_recipe.business_id, b.id, 'inventory.adjust')
        or public.user_has_permission(v_recipe.business_id, b.id, 'menu.write')
      )
  ) into v_has_perm;

  if not v_has_perm then
    raise exception 'Permission denied: requires inventory.adjust or menu.write';
  end if;

  delete from public.recipes where id = v_recipe.id;
  return v_recipe.id;
end;
$$;

-- Upgrade create_pos_order so confirmed orders automatically deduct BOM recipe ingredients
create or replace function public.create_pos_order(
  p_business_id uuid,
  p_branch_id uuid,
  p_idempotency_key text,
  p_order_type text,
  p_channel_label text,
  p_table_or_ref text default null,
  p_customer_name text default null,
  p_payment_method text default 'cash',
  p_payment_collected boolean default true,
  p_discount_type text default 'none',
  p_discount_value numeric default 0,
  p_items jsonb default '[]'::jsonb
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_name text;
  v_clean_idem text := nullif(trim(coalesce(p_idempotency_key, '')), '');
  v_clean_channel text := coalesce(nullif(trim(coalesce(p_channel_label, '')), ''), p_order_type);
  v_clean_table text := nullif(trim(coalesce(p_table_or_ref, '')), '');
  v_clean_customer text := coalesce(nullif(trim(coalesce(p_customer_name, '')), ''), 'Walk-in Guest');
  v_existing_order public.orders%rowtype;
  v_branch_ok boolean;

  v_req_item jsonb;
  v_product public.products%rowtype;
  v_branch_available boolean;
  v_variant public.product_variants%rowtype;
  v_variant_id uuid;
  v_variant_name text;
  v_variant_delta numeric(12,2);
  v_qty integer;
  v_notes text;
  v_mod_uuid uuid;
  v_modifier public.product_modifiers%rowtype;
  v_addons_total numeric(12,2);
  v_mods_jsonb jsonb;
  v_unit_effective numeric(12,2);
  v_line_subtotal numeric(12,2);
  v_staged_items jsonb := '[]'::jsonb;
  v_staged jsonb;

  v_subtotal numeric(12,2) := 0;
  v_discount_amount numeric(12,2) := 0;
  v_taxable_ratio numeric := 1;
  v_tax_amount numeric(12,2) := 0;
  v_total_amount numeric(12,2) := 0;
  v_item_tax numeric(12,2);
  v_item_total numeric(12,2);
  v_total_units integer := 0;

  v_next_seq bigint;
  v_order_number text;
  v_order_payment_status text;
  v_payment_record_status text;
  v_created_order public.orders%rowtype;
  v_created_order_item_id uuid;
  v_created_payment_id uuid;
  v_mod_entry jsonb;

  v_recipe_id uuid;
  v_recipe_yield numeric;
  v_recipe_row record;
  v_consume_qty numeric(14,3);
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_order_type not in ('Dine-In', 'Takeaway', 'Delivery') then
    raise exception 'Invalid order_type: %', p_order_type;
  end if;

  if p_payment_method not in ('cash', 'upi', 'card', 'aggregator', 'demo') then
    raise exception 'Invalid payment_method: %', p_payment_method;
  end if;

  if p_discount_type not in ('none', 'flat', 'percent') then
    raise exception 'Invalid discount_type: %', p_discount_type;
  end if;

  if coalesce(p_discount_value, 0) < 0 then
    raise exception 'Discount value cannot be negative';
  end if;

  if p_discount_type = 'percent' and coalesce(p_discount_value, 0) > 100 then
    raise exception 'Percentage discount cannot exceed 100%%';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item';
  end if;

  select exists (
    select 1
    from public.branches b
    where b.id = p_branch_id
      and b.business_id = p_business_id
      and b.is_active = true
      and b.deleted_at is null
  ) into v_branch_ok;

  if not v_branch_ok then
    raise exception 'Invalid or inactive branch for business';
  end if;

  if not public.user_has_permission(p_business_id, p_branch_id, 'pos.operate') then
    raise exception 'Permission denied: missing pos.operate for branch';
  end if;

  if v_clean_idem is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_branch_id::text || ':' || v_clean_idem, 0));

    select * into v_existing_order
    from public.orders
    where business_id = p_business_id
      and branch_id = p_branch_id
      and idempotency_key = v_clean_idem;

    if found then
      return v_existing_order;
    end if;
  end if;

  for v_req_item in select * from jsonb_array_elements(p_items)
  loop
    if coalesce(v_req_item->>'product_id', '') = '' then
      raise exception 'Each order item requires product_id';
    end if;

    v_qty := coalesce((v_req_item->>'quantity')::integer, 0);
    if v_qty <= 0 or v_qty > 500 then
      raise exception 'Item quantity must be between 1 and 500';
    end if;

    v_notes := nullif(trim(coalesce(v_req_item->>'special_instructions', '')), '');

    select * into v_product
    from public.products
    where id = (v_req_item->>'product_id')::uuid
      and business_id = p_business_id
      and is_active = true
      and deleted_at is null;

    if not found then
      raise exception 'Product % not found or inactive for business', (v_req_item->>'product_id');
    end if;

    select pa.is_available into v_branch_available
    from public.product_availability pa
    where pa.branch_id = p_branch_id
      and pa.product_id = v_product.id;

    if found and v_branch_available = false then
      raise exception 'Product % is marked unavailable at this branch', v_product.name;
    end if;

    v_variant_id := nullif(trim(coalesce(v_req_item->>'variant_id', '')), '')::uuid;
    v_variant_name := null;
    v_variant_delta := 0;

    if v_variant_id is not null then
      select * into v_variant
      from public.product_variants pv
      where pv.id = v_variant_id
        and pv.product_id = v_product.id
        and pv.business_id = p_business_id
        and pv.is_active = true;

      if not found then
        raise exception 'Variant % is invalid for product %', v_variant_id, v_product.name;
      end if;

      v_variant_name := v_variant.name;
      v_variant_delta := v_variant.price_delta;
    end if;

    v_addons_total := 0;
    v_mods_jsonb := '[]'::jsonb;

    if v_req_item ? 'modifier_ids' and jsonb_typeof(v_req_item->'modifier_ids') = 'array' then
      for v_mod_uuid in
        select distinct value::uuid
        from jsonb_array_elements_text(v_req_item->'modifier_ids')
        where trim(value) <> ''
      loop
        select * into v_modifier
        from public.product_modifiers pm
        where pm.id = v_mod_uuid
          and pm.product_id = v_product.id
          and pm.business_id = p_business_id
          and pm.is_active = true;

        if not found then
          raise exception 'Modifier % is invalid for product %', v_mod_uuid, v_product.name;
        end if;

        v_addons_total := round((v_addons_total + v_modifier.price)::numeric, 2);
        v_mods_jsonb := v_mods_jsonb || jsonb_build_array(
          jsonb_build_object(
            'modifier_id', v_modifier.id,
            'name', v_modifier.name,
            'price', v_modifier.price
          )
        );
      end loop;
    end if;

    v_unit_effective := round((v_product.base_price + v_variant_delta + v_addons_total)::numeric, 2);
    if v_unit_effective < 0 then
      raise exception 'Effective price for product % cannot be negative', v_product.name;
    end if;

    v_line_subtotal := round((v_unit_effective * v_qty)::numeric, 2);
    v_subtotal := round((v_subtotal + v_line_subtotal)::numeric, 2);
    v_total_units := v_total_units + v_qty;

    v_staged_items := v_staged_items || jsonb_build_array(
      jsonb_build_object(
        'product_id', v_product.id,
        'product_name', v_product.name,
        'sku', v_product.sku,
        'station_name', v_product.default_station_name,
        'quantity', v_qty,
        'base_price', v_product.base_price,
        'variant_id', v_variant_id,
        'variant_name', v_variant_name,
        'variant_delta', v_variant_delta,
        'tax_rate', v_product.tax_rate,
        'line_subtotal', v_line_subtotal,
        'special_instructions', v_notes,
        'modifiers', v_mods_jsonb
      )
    );
  end loop;

  if p_discount_type = 'flat' then
    v_discount_amount := round(least(v_subtotal, coalesce(p_discount_value, 0))::numeric, 2);
  elsif p_discount_type = 'percent' then
    v_discount_amount := round((v_subtotal * least(100, coalesce(p_discount_value, 0)) / 100.0)::numeric, 2);
  else
    v_discount_amount := 0;
  end if;

  if v_subtotal > 0 then
    v_taxable_ratio := greatest(0, (v_subtotal - v_discount_amount) / v_subtotal);
  else
    v_taxable_ratio := 1;
  end if;

  for v_staged in select * from jsonb_array_elements(v_staged_items)
  loop
    v_item_tax := round(
      ((v_staged->>'line_subtotal')::numeric * v_taxable_ratio * (v_staged->>'tax_rate')::numeric),
      2
    );
    v_tax_amount := round((v_tax_amount + v_item_tax)::numeric, 2);
  end loop;

  v_total_amount := round((greatest(0, v_subtotal - v_discount_amount) + v_tax_amount)::numeric, 2);

  insert into public.branch_order_sequences (branch_id, last_seq)
  values (p_branch_id, 2001)
  on conflict (branch_id)
  do update set
    last_seq = public.branch_order_sequences.last_seq + 1,
    updated_at = timezone('utc', now())
  returning last_seq into v_next_seq;

  v_order_number := 'ORD-' || v_next_seq::text;

  if coalesce(p_payment_collected, true) then
    v_order_payment_status := 'Paid';
    v_payment_record_status := 'captured';
  else
    v_order_payment_status := 'Pending';
    v_payment_record_status := 'pending';
  end if;

  insert into public.orders (
    business_id, branch_id, order_number, idempotency_key, order_type, channel_label,
    table_or_ref, customer_name, order_status, kitchen_status, payment_status,
    fulfillment_status, subtotal, tax_amount, discount_amount, total_amount, created_by
  ) values (
    p_business_id, p_branch_id, v_order_number, v_clean_idem, p_order_type, v_clean_channel,
    v_clean_table, v_clean_customer, 'confirmed', 'New', v_order_payment_status,
    'pending', v_subtotal, v_tax_amount, v_discount_amount, v_total_amount, v_uid
  )
  returning * into v_created_order;

  for v_staged in select * from jsonb_array_elements(v_staged_items)
  loop
    v_item_tax := round(
      ((v_staged->>'line_subtotal')::numeric * v_taxable_ratio * (v_staged->>'tax_rate')::numeric),
      2
    );
    v_item_total := round(
      (((v_staged->>'line_subtotal')::numeric * v_taxable_ratio) + v_item_tax)::numeric,
      2
    );

    insert into public.order_items (
      business_id, branch_id, order_id, product_id, product_name, sku, station_name,
      quantity, unit_price, variant_id, variant_name, variant_delta, tax_rate,
      tax_amount, line_total, special_instructions, item_kitchen_status
    ) values (
      p_business_id, p_branch_id, v_created_order.id,
      (v_staged->>'product_id')::uuid, v_staged->>'product_name', v_staged->>'sku',
      v_staged->>'station_name', (v_staged->>'quantity')::integer,
      (v_staged->>'base_price')::numeric, nullif(v_staged->>'variant_id', '')::uuid,
      nullif(v_staged->>'variant_name', ''), (v_staged->>'variant_delta')::numeric,
      (v_staged->>'tax_rate')::numeric, v_item_tax, v_item_total,
      nullif(v_staged->>'special_instructions', ''), 'New'
    )
    returning id into v_created_order_item_id;

    for v_mod_entry in select * from jsonb_array_elements(v_staged->'modifiers')
    loop
      insert into public.order_item_modifiers (
        business_id, order_item_id, modifier_id, name, price
      ) values (
        p_business_id, v_created_order_item_id,
        (v_mod_entry->>'modifier_id')::uuid, v_mod_entry->>'name',
        (v_mod_entry->>'price')::numeric
      );
    end loop;

    -- Resolve recipe (variant-specific first, falling back to base product recipe) and deduct branch stock
    v_variant_id := nullif(v_staged->>'variant_id', '')::uuid;
    select r.id, r.yield_qty into v_recipe_id, v_recipe_yield
    from public.recipes r
    where r.business_id = p_business_id
      and r.product_id = (v_staged->>'product_id')::uuid
      and (
        (v_variant_id is not null and r.variant_id = v_variant_id)
        or r.variant_id is null
      )
    order by case when r.variant_id = v_variant_id then 0 else 1 end
    limit 1;

    if v_recipe_id is not null then
      for v_recipe_row in
        select
          ri.ingredient_id,
          ri.quantity,
          ri.unit as recipe_unit,
          ri.wastage_pct,
          i.unit as stock_unit
        from public.recipe_items ri
        join public.ingredients i on i.id = ri.ingredient_id
        where ri.recipe_id = v_recipe_id
      loop
        if exists (
          select 1 from public.stock_balances sb
          where sb.branch_id = p_branch_id and sb.ingredient_id = v_recipe_row.ingredient_id
        ) then
          v_consume_qty := round(
            (
              public.convert_stock_unit(
                (v_recipe_row.quantity * ((v_staged->>'quantity')::numeric / v_recipe_yield)) * (1 + v_recipe_row.wastage_pct / 100.0),
                v_recipe_row.recipe_unit,
                v_recipe_row.stock_unit
              )
            )::numeric,
            3
          );

          if v_consume_qty > 0 then
            perform public.apply_stock_movement(
              p_business_id,
              p_branch_id,
              v_recipe_row.ingredient_id,
              'sale_consumption',
              -v_consume_qty,
              'order',
              v_created_order.id,
              format('Order %s · %sx %s', v_order_number, (v_staged->>'quantity'), v_staged->>'product_name'),
              v_uid
            );
          end if;
        end if;
      end loop;
    end if;
  end loop;

  insert into public.order_status_history (
    business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
  ) values
    (p_business_id, p_branch_id, v_created_order.id, 'order', null, 'confirmed', v_uid, 'POS order created'),
    (p_business_id, p_branch_id, v_created_order.id, 'kitchen', null, 'New', v_uid, 'Queued for kitchen preparation'),
    (p_business_id, p_branch_id, v_created_order.id, 'fulfillment', null, 'pending', v_uid, 'Awaiting kitchen prep'),
    (p_business_id, p_branch_id, v_created_order.id, 'payment', null, v_order_payment_status, v_uid, format('Method: %s', upper(p_payment_method)));

  insert into public.payments (
    business_id, branch_id, order_id, amount, currency, method, status, provider, idempotency_key, created_by
  ) values (
    p_business_id, p_branch_id, v_created_order.id, v_total_amount, 'INR', p_payment_method,
    v_payment_record_status, case when p_payment_method = 'demo' then 'demo' else 'internal' end,
    v_clean_idem, v_uid
  )
  returning id into v_created_payment_id;

  insert into public.payment_transactions (
    business_id, payment_id, transaction_type, amount, status, metadata
  ) values (
    p_business_id, v_created_payment_id,
    case when coalesce(p_payment_collected, true) then 'capture' else 'authorize' end,
    v_total_amount,
    case when coalesce(p_payment_collected, true) then 'succeeded' else 'pending' end,
    jsonb_build_object(
      'method', p_payment_method,
      'discount_type', p_discount_type,
      'discount_amount', v_discount_amount
    )
  );

  select coalesce(full_name, 'POS Cashier') into v_actor_name
  from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id, p_branch_id, v_uid, coalesce(v_actor_name, 'POS Cashier'), 'order',
    format('Order %s placed (%s)', v_order_number, upper(p_payment_method)),
    format('%s · %s unit(s) · INR %s', v_clean_channel, v_total_units, v_total_amount)
  );

  return v_created_order;
end;
$$;

revoke all on function public.apply_stock_movement(uuid, uuid, uuid, text, numeric, text, uuid, text, uuid) from public;
revoke all on function public.create_branch_ingredient(uuid, uuid, text, text, text, numeric, text, numeric, numeric) from public;
grant execute on function public.create_branch_ingredient(uuid, uuid, text, text, text, numeric, text, numeric, numeric) to authenticated;

revoke all on function public.adjust_branch_stock(uuid, text, text, numeric, text) from public;
grant execute on function public.adjust_branch_stock(uuid, text, text, numeric, text) to authenticated;

revoke all on function public.upsert_product_recipe(uuid, uuid, uuid, numeric, text, jsonb) from public;
grant execute on function public.upsert_product_recipe(uuid, uuid, uuid, numeric, text, jsonb) to authenticated;

revoke all on function public.delete_product_recipe(uuid) from public;
grant execute on function public.delete_product_recipe(uuid) to authenticated;

revoke all on function public.create_pos_order(uuid, uuid, text, text, text, text, text, text, boolean, text, numeric, jsonb) from public;
grant execute on function public.create_pos_order(uuid, uuid, text, text, text, text, text, text, boolean, text, numeric, jsonb) to authenticated;
