-- Migration 0009: Phase 5 Transactional POS, Cancellation, Settlement & Refund RPCs
-- Enforces server-side pricing, GST calculation, discounts, idempotency, sequential numbering,
-- and strict RBAC authorization inside ACID PostgreSQL transactions.

-- Authoritative helper to cancel an order with explicit permission and state checks
create or replace function public.cancel_order_authorized(
  p_order_id uuid,
  p_reason text default 'Cancelled by staff'
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean_reason is null then
    v_clean_reason := 'Cancelled by authorized staff';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if not public.user_has_permission(v_order.business_id, v_order.branch_id, 'orders.cancel') then
    raise exception 'Permission denied: missing orders.cancel for branch';
  end if;

  if v_order.kitchen_status = 'Cancelled' or v_order.order_status = 'cancelled' then
    return v_order;
  end if;

  if v_order.kitchen_status = 'Completed' or v_order.order_status = 'fulfilled' then
    raise exception 'Completed orders cannot be cancelled; issue a refund instead';
  end if;

  -- Record audit trail across kitchen, fulfillment, and order domains without altering payment settlement
  insert into public.order_status_history (
    business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
  ) values
    (v_order.business_id, v_order.branch_id, v_order.id, 'kitchen', v_order.kitchen_status, 'Cancelled', v_uid, v_clean_reason),
    (v_order.business_id, v_order.branch_id, v_order.id, 'fulfillment', v_order.fulfillment_status, 'cancelled', v_uid, v_clean_reason),
    (v_order.business_id, v_order.branch_id, v_order.id, 'order', v_order.order_status, 'cancelled', v_uid, v_clean_reason);

  update public.orders
  set kitchen_status = 'Cancelled',
      fulfillment_status = 'cancelled',
      order_status = 'cancelled'
  where id = v_order.id
  returning * into v_order;

  select coalesce(full_name, 'Authorized Staff') into v_actor_name
  from public.profiles
  where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_uid,
    coalesce(v_actor_name, 'Authorized Staff'),
    'order',
    format('Order %s cancelled', v_order.order_number),
    v_clean_reason
  );

  return v_order;
end;
$$;

-- Transactional POS Order Creation RPC
-- Never trusts client prices, taxes, or totals. Supports safe idempotency retries.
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

  -- Verify branch belongs to business and is active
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

  -- Serialize concurrent identical idempotency retries within this branch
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

  -- First pass: validate catalog items, branch availability, variants & modifiers server-side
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

    -- Respect per-branch availability override if present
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

  -- Compute authoritative discount and prorated per-item GST taxes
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

  -- Generate strictly monotonic per-branch order number atomically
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
    business_id,
    branch_id,
    order_number,
    idempotency_key,
    order_type,
    channel_label,
    table_or_ref,
    customer_name,
    order_status,
    kitchen_status,
    payment_status,
    fulfillment_status,
    subtotal,
    tax_amount,
    discount_amount,
    total_amount,
    created_by
  ) values (
    p_business_id,
    p_branch_id,
    v_order_number,
    v_clean_idem,
    p_order_type,
    v_clean_channel,
    v_clean_table,
    v_clean_customer,
    'confirmed',
    'New',
    v_order_payment_status,
    'pending',
    v_subtotal,
    v_tax_amount,
    v_discount_amount,
    v_total_amount,
    v_uid
  )
  returning * into v_created_order;

  -- Insert order_items and order_item_modifiers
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
      business_id,
      branch_id,
      order_id,
      product_id,
      product_name,
      sku,
      station_name,
      quantity,
      unit_price,
      variant_id,
      variant_name,
      variant_delta,
      tax_rate,
      tax_amount,
      line_total,
      special_instructions,
      item_kitchen_status
    ) values (
      p_business_id,
      p_branch_id,
      v_created_order.id,
      (v_staged->>'product_id')::uuid,
      v_staged->>'product_name',
      v_staged->>'sku',
      v_staged->>'station_name',
      (v_staged->>'quantity')::integer,
      (v_staged->>'base_price')::numeric,
      nullif(v_staged->>'variant_id', '')::uuid,
      nullif(v_staged->>'variant_name', ''),
      (v_staged->>'variant_delta')::numeric,
      (v_staged->>'tax_rate')::numeric,
      v_item_tax,
      v_item_total,
      nullif(v_staged->>'special_instructions', ''),
      'New'
    )
    returning id into v_created_order_item_id;

    for v_mod_entry in select * from jsonb_array_elements(v_staged->'modifiers')
    loop
      insert into public.order_item_modifiers (
        business_id,
        order_item_id,
        modifier_id,
        name,
        price
      ) values (
        p_business_id,
        v_created_order_item_id,
        (v_mod_entry->>'modifier_id')::uuid,
        v_mod_entry->>'name',
        (v_mod_entry->>'price')::numeric
      );
    end loop;
  end loop;

  -- Record initial lifecycle history across all 4 independent domains
  insert into public.order_status_history (
    business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
  ) values
    (p_business_id, p_branch_id, v_created_order.id, 'order', null, 'confirmed', v_uid, 'POS order created'),
    (p_business_id, p_branch_id, v_created_order.id, 'kitchen', null, 'New', v_uid, 'Queued for kitchen preparation'),
    (p_business_id, p_branch_id, v_created_order.id, 'fulfillment', null, 'pending', v_uid, 'Awaiting kitchen prep'),
    (p_business_id, p_branch_id, v_created_order.id, 'payment', null, v_order_payment_status, v_uid, format('Method: %s', upper(p_payment_method)));

  -- Record payment and initial transaction
  insert into public.payments (
    business_id,
    branch_id,
    order_id,
    amount,
    currency,
    method,
    status,
    provider,
    idempotency_key,
    created_by
  ) values (
    p_business_id,
    p_branch_id,
    v_created_order.id,
    v_total_amount,
    'INR',
    p_payment_method,
    v_payment_record_status,
    case when p_payment_method = 'demo' then 'demo' else 'internal' end,
    v_clean_idem,
    v_uid
  )
  returning id into v_created_payment_id;

  insert into public.payment_transactions (
    business_id,
    payment_id,
    transaction_type,
    amount,
    status,
    metadata
  ) values (
    p_business_id,
    v_created_payment_id,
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
  from public.profiles
  where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id,
    p_branch_id,
    v_uid,
    coalesce(v_actor_name, 'POS Cashier'),
    'order',
    format('Order %s placed (%s)', v_order_number, upper(p_payment_method)),
    format('%s · %s unit(s) · INR %s', v_clean_channel, v_total_units, v_total_amount)
  );

  return v_created_order;
end;
$$;

-- Settle pending payment on an existing order
create or replace function public.settle_order_payment(
  p_order_id uuid,
  p_payment_method text default 'cash',
  p_provider_ref text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_payment_id uuid;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_payment_method not in ('cash', 'upi', 'card', 'aggregator', 'demo') then
    raise exception 'Invalid payment_method: %', p_payment_method;
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if not (
    public.user_has_permission(v_order.business_id, v_order.branch_id, 'pos.operate')
    or public.user_has_permission(v_order.business_id, v_order.branch_id, 'orders.refund')
  ) then
    raise exception 'Permission denied: cannot settle order payment';
  end if;

  if v_order.payment_status = 'Paid' then
    return v_order;
  end if;

  if v_order.payment_status = 'Refunded' then
    raise exception 'Refunded orders cannot be marked Paid';
  end if;

  select id into v_payment_id
  from public.payments
  where order_id = v_order.id
  order by created_at desc
  limit 1;

  if v_payment_id is null then
    insert into public.payments (
      business_id, branch_id, order_id, amount, currency, method, status, provider, provider_ref, created_by
    ) values (
      v_order.business_id,
      v_order.branch_id,
      v_order.id,
      v_order.total_amount,
      'INR',
      p_payment_method,
      'captured',
      case when p_payment_method = 'demo' then 'demo' else 'internal' end,
      nullif(trim(coalesce(p_provider_ref, '')), ''),
      v_uid
    )
    returning id into v_payment_id;
  else
    update public.payments
    set method = p_payment_method,
        status = 'captured',
        provider_ref = coalesce(nullif(trim(coalesce(p_provider_ref, '')), ''), provider_ref)
    where id = v_payment_id;
  end if;

  insert into public.payment_transactions (
    business_id, payment_id, transaction_type, amount, status, provider_tx_id
  ) values (
    v_order.business_id,
    v_payment_id,
    'capture',
    v_order.total_amount,
    'succeeded',
    nullif(trim(coalesce(p_provider_ref, '')), '')
  );

  insert into public.order_status_history (
    business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_order.id,
    'payment',
    v_order.payment_status,
    'Paid',
    v_uid,
    format('Settled via %s', upper(p_payment_method))
  );

  update public.orders
  set payment_status = 'Paid'
  where id = v_order.id
  returning * into v_order;

  select coalesce(full_name, 'POS Cashier') into v_actor_name
  from public.profiles
  where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_uid,
    coalesce(v_actor_name, 'POS Cashier'),
    'order',
    format('Payment settled for %s', v_order.order_number),
    format('Method: %s · INR %s', upper(p_payment_method), v_order.total_amount)
  );

  return v_order;
end;
$$;

-- Transactional Partial or Full Refund RPC
create or replace function public.process_order_refund(
  p_order_id uuid,
  p_amount numeric,
  p_reason text
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_clean_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_payment public.payments%rowtype;
  v_already_refunded numeric(12,2);
  v_refund_amount numeric(12,2) := round(coalesce(p_amount, 0)::numeric, 2);
  v_remaining numeric(12,2);
  v_next_payment_status text;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean_reason is null then
    raise exception 'Refund reason is required';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  if not public.user_has_permission(v_order.business_id, v_order.branch_id, 'orders.refund') then
    raise exception 'Permission denied: missing orders.refund for branch';
  end if;

  if v_order.payment_status not in ('Paid', 'Partially_Paid') then
    raise exception 'Only Paid or Partially_Paid orders can be refunded (current: %)', v_order.payment_status;
  end if;

  select coalesce(sum(r.amount), 0) into v_already_refunded
  from public.refunds r
  where r.order_id = v_order.id
    and r.status = 'processed';

  v_remaining := round((v_order.total_amount - v_already_refunded)::numeric, 2);

  if v_refund_amount <= 0 then
    raise exception 'Refund amount must be greater than zero';
  end if;

  if v_refund_amount > v_remaining then
    raise exception 'Refund amount (INR %) exceeds remaining refundable balance (INR %)', v_refund_amount, v_remaining;
  end if;

  select * into v_payment
  from public.payments
  where order_id = v_order.id
    and status = 'captured'
  order by created_at desc
  limit 1;

  if not found then
    -- Fallback payment record if historical order had payment_status = Paid without a payments row
    insert into public.payments (
      business_id, branch_id, order_id, amount, currency, method, status, provider, created_by
    ) values (
      v_order.business_id,
      v_order.branch_id,
      v_order.id,
      v_order.total_amount,
      'INR',
      'internal',
      'captured',
      'internal',
      v_uid
    )
    returning * into v_payment;
  end if;

  insert into public.refunds (
    business_id,
    branch_id,
    order_id,
    payment_id,
    amount,
    reason,
    status,
    processed_by
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_order.id,
    v_payment.id,
    v_refund_amount,
    v_clean_reason,
    'processed',
    v_uid
  );

  insert into public.payment_transactions (
    business_id,
    payment_id,
    transaction_type,
    amount,
    status,
    metadata
  ) values (
    v_order.business_id,
    v_payment.id,
    'refund',
    v_refund_amount,
    'succeeded',
    jsonb_build_object('reason', v_clean_reason)
  );

  if v_refund_amount >= v_remaining then
    v_next_payment_status := 'Refunded';
    update public.payments
    set status = 'refunded'
    where id = v_payment.id;
  else
    v_next_payment_status := 'Partially_Paid';
  end if;

  insert into public.order_status_history (
    business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_order.id,
    'payment',
    v_order.payment_status,
    v_next_payment_status,
    v_uid,
    format('Refund INR %s: %s', v_refund_amount, v_clean_reason)
  );

  update public.orders
  set payment_status = v_next_payment_status
  where id = v_order.id
  returning * into v_order;

  select coalesce(full_name, 'Authorized Manager') into v_actor_name
  from public.profiles
  where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_uid,
    coalesce(v_actor_name, 'Authorized Manager'),
    'order',
    format('Refund processed for %s', v_order.order_number),
    format('INR %s refunded · %s', v_refund_amount, v_clean_reason)
  );

  return v_order;
end;
$$;

-- Restrict RPC execution strictly to authenticated users
revoke all on function public.cancel_order_authorized(uuid, text) from public;
grant execute on function public.cancel_order_authorized(uuid, text) to authenticated;

revoke all on function public.create_pos_order(uuid, uuid, text, text, text, text, text, text, boolean, text, numeric, jsonb) from public;
grant execute on function public.create_pos_order(uuid, uuid, text, text, text, text, text, text, boolean, text, numeric, jsonb) to authenticated;

revoke all on function public.settle_order_payment(uuid, text, text) from public;
grant execute on function public.settle_order_payment(uuid, text, text) to authenticated;

revoke all on function public.process_order_refund(uuid, numeric, text) from public;
grant execute on function public.process_order_refund(uuid, numeric, text) to authenticated;
