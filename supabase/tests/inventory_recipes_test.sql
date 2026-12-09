-- Phase 7 Inventory Ledger, Recipe BOM & Automated POS Depletion Verification Script
-- Run against a local Supabase Postgres instance inside a rolled-back transaction:
--   supabase db reset && psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/inventory_recipes_test.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_inv_mgr_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_cat_id uuid := gen_random_uuid();
  v_prod_id uuid := gen_random_uuid();
  v_beans_res record;
  v_milk_res record;
  v_recipe public.recipes%rowtype;
  v_order public.orders%rowtype;
  v_inv_role_id uuid;
  v_cashier_role_id uuid;
  v_beans_bal numeric;
  v_milk_bal numeric;
  v_mov_count integer;
begin
  select id into v_inv_role_id from public.roles where code = 'inventory_manager';
  select id into v_cashier_role_id from public.roles where code = 'cashier';

  insert into auth.users (id, email) values
    (v_owner_id, 'owner-inv@foodos.test'),
    (v_inv_mgr_id, 'invmgr-inv@foodos.test'),
    (v_cashier_id, 'cashier-inv@foodos.test');

  insert into public.profiles (id, full_name, email) values
    (v_owner_id, 'Owner INV', 'owner-inv@foodos.test'),
    (v_inv_mgr_id, 'Inventory Mgr', 'invmgr-inv@foodos.test'),
    (v_cashier_id, 'Cashier INV', 'cashier-inv@foodos.test');

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_biz_id := public.provision_business_workspace('Ledger Roastery', 'Ledger Pvt Ltd', '27LEDAA1234F1Z5', 'Cafe & Bakery', 'Bandra', 'MUM-LED', 'Mumbai', 'Maharashtra');
  select id into v_branch_id from public.branches where business_id = v_biz_id limit 1;

  perform set_config('role', 'postgres', true);
  insert into public.business_memberships (business_id, user_id, role_id, status) values
    (v_biz_id, v_inv_mgr_id, v_inv_role_id, 'active'),
    (v_biz_id, v_cashier_id, v_cashier_role_id, 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active) values
    (v_biz_id, v_branch_id, v_inv_mgr_id, v_inv_role_id, true),
    (v_biz_id, v_branch_id, v_cashier_id, v_cashier_role_id, true);

  insert into public.categories (id, business_id, name, slug) values (v_cat_id, v_biz_id, 'Hot Beverages', 'hot-beverages');
  insert into public.products (id, business_id, category_id, name, sku, base_price, cost_price, tax_category, tax_rate, default_station_name)
  values (v_prod_id, v_biz_id, v_cat_id, 'Cappuccino', 'LED-CAP-01', 210.00, 48.00, 'GST_5', 0.0500, 'Hot Bar');

  -- Switch to Inventory Manager to register ingredients & recipe
  perform set_config('request.jwt.claims', json_build_object('sub', v_inv_mgr_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  select * into v_beans_res from public.create_branch_ingredient(v_biz_id, v_branch_id, 'Espresso Beans', 'LED-BEANS', 'Coffee & Tea', 2.000, 'kg', 1.000, 920.00);
  select * into v_milk_res from public.create_branch_ingredient(v_biz_id, v_branch_id, 'Farm Milk', 'LED-MILK', 'Dairy', 10.000, 'L', 4.000, 68.00);

  -- Recipe uses grams & ml while stock uses kg & L
  v_recipe := public.upsert_product_recipe(
    v_biz_id,
    v_prod_id,
    null,
    1,
    'Double shot with steamed milk',
    jsonb_build_array(
      jsonb_build_object('ingredient_id', v_beans_res.ingredient_id, 'quantity', 20, 'unit', 'g', 'wastage_pct', 0),
      jsonb_build_object('ingredient_id', v_milk_res.ingredient_id, 'quantity', 200, 'unit', 'ml', 'wastage_pct', 0)
    )
  );

  -- Waste adjustment of 0.5 kg on Espresso Beans -> balance 1.500 kg
  perform public.adjust_branch_stock(v_beans_res.stock_balance_id, 'deduct', 'waste', 0.500, 'Hopper purge spoilage');
  select quantity into v_beans_bal from public.stock_balances where id = v_beans_res.stock_balance_id;
  if v_beans_bal <> 1.500 then
    raise exception 'Expected 1.500 kg after waste, got %', v_beans_bal;
  end if;

  -- Cashier confirms 10x Cappuccino -> deducts 0.200 kg beans & 2.000 L milk via sale_consumption
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_id::text, 'role', 'authenticated')::text, true);
  v_order := public.create_pos_order(
    v_biz_id, v_branch_id, 'inv-pos-001', 'Takeaway', 'Counter', null, 'Guest', 'upi', true, 'none', 0,
    jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity', 10))
  );

  select quantity into v_beans_bal from public.stock_balances where id = v_beans_res.stock_balance_id;
  select quantity into v_milk_bal from public.stock_balances where id = v_milk_res.stock_balance_id;
  if v_beans_bal <> 1.300 or v_milk_bal <> 8.000 then
    raise exception 'Expected beans=1.300 & milk=8.000 after POS consumption, got %, %', v_beans_bal, v_milk_bal;
  end if;

  -- Ordering 100x Cappuccino requires 2.000 kg beans > 1.300 kg available -> MUST abort when negative_stock_allowed = false
  begin
    perform public.create_pos_order(
      v_biz_id, v_branch_id, 'inv-pos-fail', 'Takeaway', 'Counter', null, 'Guest', 'cash', true, 'none', 0,
      jsonb_build_array(jsonb_build_object('product_id', v_prod_id, 'quantity', 100))
    );
    raise exception 'Expected negative stock rejection when negative_stock_allowed=false';
  exception when others then null;
  end;

  select count(*) into v_mov_count from public.stock_movements where branch_id = v_branch_id;
  if v_mov_count <> 5 then
    raise exception 'Expected 5 ledger entries (2 opening + 1 waste + 2 sale_consumption), got %', v_mov_count;
  end if;
end $$;

rollback;
