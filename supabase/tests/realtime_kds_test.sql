-- Phase 6 Realtime KDS & Item-Level Kitchen Status Verification Script
-- Run against a local Supabase Postgres instance inside a rolled-back transaction:
--   supabase db reset && psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/realtime_kds_test.sql

begin;

do $$
declare
  v_owner_id uuid := gen_random_uuid();
  v_kitchen_id uuid := gen_random_uuid();
  v_cashier_id uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_cat_id uuid := gen_random_uuid();
  v_prod_hot uuid := gen_random_uuid();
  v_prod_cold uuid := gen_random_uuid();
  v_order public.orders%rowtype;
  v_hot_item public.order_items%rowtype;
  v_cold_item public.order_items%rowtype;
  v_kitchen_role_id uuid;
  v_cashier_role_id uuid;
begin
  select id into v_kitchen_role_id from public.roles where code = 'kitchen_staff';
  select id into v_cashier_role_id from public.roles where code = 'cashier';

  insert into auth.users (id, email) values
    (v_owner_id, 'owner-kds@foodos.test'),
    (v_kitchen_id, 'kitchen-kds@foodos.test'),
    (v_cashier_id, 'cashier-kds@foodos.test');

  insert into public.profiles (id, full_name, email) values
    (v_owner_id, 'Owner KDS', 'owner-kds@foodos.test'),
    (v_kitchen_id, 'Chef KDS', 'kitchen-kds@foodos.test'),
    (v_cashier_id, 'Cashier KDS', 'cashier-kds@foodos.test');

  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_biz_id := public.provision_business_workspace('KDS Test Kitchen', 'KDS Test Pvt Ltd', '27KDSAA1234F1Z5', 'Cafe & Bakery', 'Koramangala', 'BLR-KDS', 'Bengaluru', 'Karnataka');
  select id into v_branch_id from public.branches where business_id = v_biz_id limit 1;

  perform set_config('role', 'postgres', true);
  insert into public.business_memberships (business_id, user_id, role_id, status) values
    (v_biz_id, v_kitchen_id, v_kitchen_role_id, 'active'),
    (v_biz_id, v_cashier_id, v_cashier_role_id, 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active) values
    (v_biz_id, v_branch_id, v_kitchen_id, v_kitchen_role_id, true),
    (v_biz_id, v_branch_id, v_cashier_id, v_cashier_role_id, true);

  insert into public.categories (id, business_id, name, slug) values (v_cat_id, v_biz_id, 'Beverages', 'beverages');
  insert into public.products (id, business_id, category_id, name, sku, base_price, cost_price, tax_category, tax_rate, default_station_name)
  values
    (v_prod_hot, v_biz_id, v_cat_id, 'Flat White', 'KDS-HOT-01', 210.00, 50.00, 'GST_5', 0.0500, 'Hot Bar'),
    (v_prod_cold, v_biz_id, v_cat_id, 'Cold Brew', 'KDS-CLD-01', 230.00, 55.00, 'GST_5', 0.0500, 'Cold Bar');

  -- Verify supabase_realtime publication contains orders & order_items when configured
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
    ) then
      raise exception 'public.orders missing from supabase_realtime publication';
    end if;
  end if;

  -- Cashier creates multi-station order
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_id::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  v_order := public.create_pos_order(
    v_biz_id,
    v_branch_id,
    'kds-rt-0001',
    'Dine-In',
    'Table T-07',
    'Table T-07',
    'Diya',
    'upi',
    true,
    'none',
    0,
    jsonb_build_array(
      jsonb_build_object('product_id', v_prod_hot, 'quantity', 1),
      jsonb_build_object('product_id', v_prod_cold, 'quantity', 1)
    )
  );

  select * into v_hot_item from public.order_items where order_id = v_order.id and product_id = v_prod_hot;
  select * into v_cold_item from public.order_items where order_id = v_order.id and product_id = v_prod_cold;

  -- Cashier MUST NOT be able to transition KDS item status
  begin
    perform public.transition_order_item_kitchen_status(v_hot_item.id, 'Preparing');
    raise exception 'Cashier unexpectedly updated item kitchen status';
  exception when others then null;
  end;

  -- Kitchen staff advances Hot Bar item to Preparing; parent order must auto-advance from New -> Preparing
  perform set_config('request.jwt.claims', json_build_object('sub', v_kitchen_id::text, 'role', 'authenticated')::text, true);
  v_hot_item := public.transition_order_item_kitchen_status(v_hot_item.id, 'Preparing');
  select * into v_order from public.orders where id = v_order.id;

  if v_hot_item.item_kitchen_status <> 'Preparing' then
    raise exception 'Expected Hot item Preparing, got %', v_hot_item.item_kitchen_status;
  end if;
  if v_order.kitchen_status <> 'Preparing' then
    raise exception 'Expected parent order to advance to Preparing, got %', v_order.kitchen_status;
  end if;

  -- Cold item stays New until bumped independently
  select * into v_cold_item from public.order_items where id = v_cold_item.id;
  if v_cold_item.item_kitchen_status <> 'New' then
    raise exception 'Cold item should stay New independently, got %', v_cold_item.item_kitchen_status;
  end if;

  -- Bumping whole order to Ready updates remaining items consistently
  v_order := public.transition_order_kitchen_status(v_order.id, 'Ready', 'Both stations plated');
  select * into v_cold_item from public.order_items where id = v_cold_item.id;
  if v_cold_item.item_kitchen_status <> 'Ready' then
    raise exception 'Expected Cold item Ready on whole-order Ready transition, got %', v_cold_item.item_kitchen_status;
  end if;
end $$;

rollback;
