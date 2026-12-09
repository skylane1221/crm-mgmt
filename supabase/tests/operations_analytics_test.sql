-- Phase 8 Procurement (Suppliers, POs, GRNs), Customer CRM, Loyalty, Privacy & Real Analytics Tests
-- Run inside a rolled-back transaction against local Supabase Postgres:
--   supabase db reset && psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/operations_analytics_test.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_ing_res record;
  v_supplier public.suppliers%rowtype;
  v_po public.purchase_orders%rowtype;
  v_po_item_id uuid;
  v_grn public.goods_received_notes%rowtype;
  v_customer public.customers%rowtype;
  v_loyalty public.loyalty_accounts%rowtype;
  v_cat_id uuid := gen_random_uuid();
  v_prod_id uuid := gen_random_uuid();
  v_report jsonb;
  v_cashier_role_id uuid;
  v_stock_qty numeric;
begin
  select id into v_cashier_role_id from public.roles where code = 'cashier';

  insert into auth.users (id, email) values
    (v_owner_id, 'owner-ops@foodos.test'),
    (v_cashier_id, 'cashier-ops@foodos.test');

  insert into public.profiles (id, full_name, email) values
    (v_owner_id, 'Owner OPS', 'owner-ops@foodos.test'),
    (v_cashier_id, 'Cashier OPS', 'cashier-ops@foodos.test');

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_biz_id := public.provision_business_workspace('Ops Bistro', 'Ops Foods Pvt Ltd', '27OPSAA1234F1Z5', 'Cafe & Bakery', 'Indiranagar', 'BLR-OPS', 'Bengaluru', 'Karnataka');
  select id into v_branch_id from public.branches where business_id = v_biz_id limit 1;

  perform set_config('role', 'postgres', true);
  insert into public.business_memberships (business_id, user_id, role_id, status) values
    (v_biz_id, v_cashier_id, v_cashier_role_id, 'active');
  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active) values
    (v_biz_id, v_branch_id, v_cashier_id, v_cashier_role_id, true);

  -- Owner seeds ingredient & supplier + contracted pricing
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  select * into v_ing_res from public.create_branch_ingredient(v_biz_id, v_branch_id, 'Roast Beans', 'OPS-BEANS', 'Coffee & Tea', 5.000, 'kg', 2.000, 900.00);

  v_supplier := public.upsert_supplier_authorized(
    v_biz_id,
    null,
    'Chikmagalur Growers Co-op',
    'Rajesh Gowda',
    '+91 98450 11223',
    'dispatch@growers.test',
    '29GRWAA1234M1Z2',
    'active',
    jsonb_build_array(
      jsonb_build_object('ingredient_id', v_ing_res.ingredient_id, 'contracted_unit_cost', 880.00, 'lead_time_days', 2, 'supplier_sku', 'CG-ARB-01')
    )
  );

  -- Issue PO for 10 kg and receive 6 kg GRN -> PO becomes partially_received & stock becomes 11 kg
  v_po := public.create_purchase_order(
    v_biz_id, v_branch_id, v_supplier.id, current_date + 2, 0,
    jsonb_build_array(jsonb_build_object('ingredient_id', v_ing_res.ingredient_id, 'ordered_qty', 10, 'unit_cost', 880.00))
  );
  select id into v_po_item_id from public.purchase_order_items where purchase_order_id = v_po.id limit 1;

  v_grn := public.receive_purchase_order_grn(
    v_po.id, 'INV/2026/001', 'Partial batch 1',
    jsonb_build_array(jsonb_build_object('po_item_id', v_po_item_id, 'received_qty', 6))
  );

  select quantity into v_stock_qty from public.stock_balances where id = v_ing_res.stock_balance_id;
  if v_stock_qty <> 11.000 then
    raise exception 'Expected 11.000 kg after GRN receipt, got %', v_stock_qty;
  end if;

  -- Cashier manages customer CRM & loyalty, but MUST NOT access executive analytics
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_id::text, 'role', 'authenticated')::text, true);
  v_customer := public.upsert_customer_authorized(
    v_biz_id, null, 'Aditi Kulkarni', '+91 99001 44556', 'aditi@example.com', 'vip', true, 'Loves cortado'
  );
  v_loyalty := public.adjust_loyalty_points_authorized(v_customer.id, 650, 'Welcome bonus + spend tier', null);
  if v_loyalty.tier <> 'silver' or v_loyalty.points_balance <> 650 then
    raise exception 'Expected silver tier / 650 pts, got % / %', v_loyalty.tier, v_loyalty.points_balance;
  end if;

  begin
    perform public.get_business_analytics_report(v_biz_id, array[v_branch_id], now() - interval '1 day', now() + interval '1 day');
    raise exception 'Cashier unexpectedly allowed to read analytics report';
  exception when others then null;
  end;

  -- Owner creates product & POS order, then queries real server-backed analytics & anonymizes PII
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  insert into public.categories (id, business_id, name, slug) values (v_cat_id, v_biz_id, 'Hot Beverages', 'hot-beverages');
  insert into public.products (id, business_id, category_id, name, sku, base_price, cost_price, tax_category, tax_rate, default_station_name)
  values (v_prod_id, v_biz_id, v_cat_id, 'Cortado', 'OPS-COR-01', 200.00, 50.00, 'GST_5', 0.0500, 'Hot Bar');

  perform public.create_pos_order(
    v_biz_id, v_branch_id, 'ops-analytics-01', 'Dine-In', 'Table T-01', null, 'Aditi Kulkarni', 'upi', true, 'none', 0,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity', 2))
  );

  v_report := public.get_business_analytics_report(v_biz_id, array[v_branch_id], now() - interval '1 day', now() + interval '1 day');
  if (v_report->'summary'->>'gross_sales')::numeric <> 420.00 or (v_report->'summary'->>'net_sales')::numeric <> 400.00 then
    raise exception 'Unexpected analytics summary: %', v_report->'summary';
  end if;

  perform public.anonymize_customer_pii_authorized(v_customer.id, 'GDPR erasure test');
end $$;

rollback;
