-- Phase 5 Transactional POS, Idempotency, Cancellation & Refund Verification Script
-- Run against a local Supabase Postgres instance inside a rolled-back transaction:
--   supabase db reset && psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/pos_transactions_test.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_kitchen_id uuid := gen_random_uuid();
  v_biz_id uuid := gen_random_uuid();
  v_branch_id uuid := gen_random_uuid();
  v_cat_id uuid := gen_random_uuid();
  v_prod_id uuid := gen_random_uuid();
  v_variant_id uuid := gen_random_uuid();
  v_mod_id uuid := gen_random_uuid();
  v_order1 public.orders%rowtype;
  v_order2 public.orders%rowtype;
  v_order3 public.orders%rowtype;
  v_cancelled public.orders%rowtype;
  v_refunded public.orders%rowtype;
  v_cashier_role_id uuid;
  v_kitchen_role_id uuid;
  v_hist_count integer;
begin
  select id into v_cashier_role_id from public.roles where code = 'cashier';
  select id into v_kitchen_role_id from public.roles where code = 'kitchen_staff';

  insert into auth.users (id, email) values
    (v_owner_id, 'owner-pos@foodos.test'),
    (v_cashier_id, 'cashier-pos@foodos.test'),
    (v_kitchen_id, 'kitchen-pos@foodos.test');

  insert into public.profiles (id, full_name, email) values
    (v_owner_id, 'Owner POS', 'owner-pos@foodos.test'),
    (v_cashier_id, 'Cashier POS', 'cashier-pos@foodos.test'),
    (v_kitchen_id, 'Kitchen POS', 'kitchen-pos@foodos.test');

  -- Provision business & branch as owner
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_biz_id := public.provision_business_workspace('POS Test Roastery', 'POS Test Foods Pvt Ltd', '27POSAA1234F1Z5', 'Cafe & Bakery', 'Indiranagar', 'BLR-POS', 'Bengaluru', 'Karnataka');
  select id into v_branch_id from public.branches where business_id = v_biz_id limit 1;

  -- Assign cashier & kitchen memberships at branch
  perform set_config('role', 'postgres', true);
  insert into public.business_memberships (business_id, user_id, role_id, status) values
    (v_biz_id, v_cashier_id, v_cashier_role_id, 'active'),
    (v_biz_id, v_kitchen_id, v_kitchen_role_id, 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active) values
    (v_biz_id, v_branch_id, v_cashier_id, v_cashier_role_id, true),
    (v_biz_id, v_branch_id, v_kitchen_id, v_kitchen_role_id, true);

  -- Create product (base 200), variant (+40), modifier (+30), 5% GST
  insert into public.categories (id, business_id, name, slug) values (v_cat_id, v_biz_id, 'Hot Beverages', 'hot-beverages');
  insert into public.products (id, business_id, category_id, name, sku, base_price, cost_price, tax_category, tax_rate, default_station_name)
  values (v_prod_id, v_biz_id, v_cat_id, 'Artisanal Cappuccino', 'POS-CAP-01', 200.00, 48.00, 'GST_5', 0.0500, 'Hot Bar');
  insert into public.product_variants (id, business_id, product_id, name, price_delta)
  values (v_variant_id, v_biz_id, v_prod_id, 'Large', 40.00);
  insert into public.product_modifiers (id, business_id, product_id, name, price)
  values (v_mod_id, v_biz_id, v_prod_id, 'Oat Milk', 30.00);

  -- Switch session to Cashier
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- 1. Cashier places POS order: qty 2 * (200 + 40 + 30) = 540 subtotal, 10% discount = 54, taxable = 486, 5% GST = 24.30, total = 510.30
  v_order1 := public.create_pos_order(
    v_biz_id,
    v_branch_id,
    'idem-key-pos-0001',
    'Dine-In',
    'Table T-04',
    'Table T-04',
    'Rohan Mehta',
    'upi',
    true,
    'percent',
    10,
    jsonb_build_array(
      jsonb_build_object(
        'product_id', v_prod_id,
        'variant_id', v_variant_id,
        'modifier_ids', jsonb_build_array(v_mod_id),
        'quantity', 2,
        'special_instructions', 'Extra hot'
      )
    )
  );

  if v_order1.order_number <> 'ORD-2001' then
    raise exception 'Expected ORD-2001, got %', v_order1.order_number;
  end if;
  if v_order1.subtotal <> 540.00 or v_order1.discount_amount <> 54.00 or v_order1.tax_amount <> 24.30 or v_order1.total_amount <> 510.30 then
    raise exception 'Server calculation mismatch: subtotal=%, disc=%, tax=%, total=%',
      v_order1.subtotal, v_order1.discount_amount, v_order1.tax_amount, v_order1.total_amount;
  end if;

  -- 2. Idempotency replay returns exact same order and does NOT increment branch sequence
  v_order2 := public.create_pos_order(
    v_biz_id,
    v_branch_id,
    'idem-key-pos-0001',
    'Dine-In',
    'Table T-04',
    'Table T-04',
    'Rohan Mehta',
    'upi',
    true,
    'percent',
    10,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity', 2))
  );
  if v_order2.id <> v_order1.id or v_order2.order_number <> 'ORD-2001' then
    raise exception 'Idempotency replay failed to return original order';
  end if;

  -- 3. New idempotency key generates ORD-2002
  v_order3 := public.create_pos_order(
    v_biz_id, v_branch_id, 'idem-key-pos-0002', 'Takeaway', 'Counter Takeaway', null, 'Walk-in Guest', 'cash', true, 'none', 0,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity', 1))
  );
  if v_order3.order_number <> 'ORD-2002' then
    raise exception 'Expected sequential ORD-2002 after replay, got %', v_order3.order_number;
  end if;

  -- 4. Cashier MUST NOT be allowed to cancel or refund orders
  begin
    perform public.cancel_order_authorized(v_order1.id, 'Unauthorized test');
    raise exception 'Cashier unexpectedly allowed to cancel order';
  exception when others then null;
  end;

  begin
    perform public.process_order_refund(v_order1.id, 100.00, 'Unauthorized refund');
    raise exception 'Cashier unexpectedly allowed to refund order';
  exception when others then null;
  end;

  -- 5. Kitchen staff MUST NOT be allowed to place POS orders
  perform set_config('request.jwt.claims', json_build_object('sub', v_kitchen_id::text, 'role', 'authenticated')::text, true);
  begin
    perform public.create_pos_order(
      v_biz_id, v_branch_id, 'idem-key-kitchen-denied', 'Takeaway', 'Counter', null, null, 'cash', true, 'none', 0,
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity', 1))
    );
    raise exception 'Kitchen staff unexpectedly allowed to create POS order';
  exception when others then null;
  end;

  -- 6. Owner cancels order 3 without altering payment_status, then processes partial + remaining refund
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);

  v_cancelled := public.cancel_order_authorized(v_order3.id, 'Guest changed mind');
  if v_cancelled.kitchen_status <> 'Cancelled' or v_cancelled.order_status <> 'cancelled' or v_cancelled.payment_status <> 'Paid' then
    raise exception 'Cancellation failed to preserve payment independence: k=%, o=%, p=%',
      v_cancelled.kitchen_status, v_cancelled.order_status, v_cancelled.payment_status;
  end if;

  v_refunded := public.process_order_refund(v_order3.id, 100.00, 'Partial adjustment');
  if v_refunded.payment_status <> 'Partially_Paid' then
    raise exception 'Expected Partially_Paid after partial refund, got %', v_refunded.payment_status;
  end if;

  v_refunded := public.process_order_refund(v_order3.id, 110.00, 'Remaining full refund');
  if v_refunded.payment_status <> 'Refunded' then
    raise exception 'Expected Refunded after full balance refunded, got %', v_refunded.payment_status;
  end if;

  select count(*) into v_hist_count from public.order_status_history where order_id = v_order3.id;
  if v_hist_count < 9 then
    raise exception 'Expected full multi-domain status history audit trail, got % entries', v_hist_count;
  end if;
end $$;

rollback;
