-- Cross-Business & Cross-Branch RLS Verification Suite
-- Run inside a rolled-back transaction against a seeded local Supabase PostgreSQL instance:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_isolation_test.sql

begin;

do $$
declare
  v_owner_a uuid := '11111111-1111-1111-1111-111111111111';
  v_cashier_a1 uuid := '22222222-2222-2222-2222-222222222222';
  v_owner_b uuid := '33333333-3333-3333-3333-333333333333';
  v_biz_a uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_biz_b uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  v_branch_a1 uuid := 'a1111111-1111-1111-1111-111111111111';
  v_branch_a2 uuid := 'a2222222-2222-2222-2222-222222222222';
  v_branch_b1 uuid := 'b1111111-1111-1111-1111-111111111111';
  v_owner_role uuid;
  v_cashier_role uuid;
  v_count integer;
begin
  select id into v_owner_role from public.roles where code = 'owner';
  select id into v_cashier_role from public.roles where code = 'cashier';

  -- Provision minimal auth users & profiles (runs as privileged test runner before switching role)
  insert into auth.users (id, email) values
    (v_owner_a, 'owner-a@test.local'),
    (v_cashier_a1, 'cashier-a1@test.local'),
    (v_owner_b, 'owner-b@test.local')
  on conflict (id) do nothing;

  insert into public.businesses (id, name, legal_name, created_by) values
    (v_biz_a, 'Tenant A Cafe', 'Tenant A Pvt Ltd', v_owner_a),
    (v_biz_b, 'Tenant B Kitchen', 'Tenant B LLP', v_owner_b);

  insert into public.branches (id, business_id, name, code, is_primary) values
    (v_branch_a1, v_biz_a, 'A Branch 1', 'A-01', true),
    (v_branch_a2, v_biz_a, 'A Branch 2', 'A-02', false),
    (v_branch_b1, v_biz_b, 'B Branch 1', 'B-01', true);

  insert into public.business_memberships (business_id, user_id, role_id, status) values
    (v_biz_a, v_owner_a, v_owner_role, 'active'),
    (v_biz_a, v_cashier_a1, v_cashier_role, 'active'),
    (v_biz_b, v_owner_b, v_owner_role, 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active) values
    (v_biz_a, v_branch_a1, v_cashier_a1, v_cashier_role, true);

  insert into public.orders (id, business_id, branch_id, order_number, order_type, subtotal, total_amount) values
    (gen_random_uuid(), v_biz_a, v_branch_a1, 'ORD-A1', 'Dine-In', 100, 105),
    (gen_random_uuid(), v_biz_a, v_branch_a2, 'ORD-A2', 'Dine-In', 200, 210),
    (gen_random_uuid(), v_biz_b, v_branch_b1, 'ORD-B1', 'Takeaway', 300, 315);

  -- 1. Verify Owner B cannot read Tenant A businesses or orders
  perform set_config('request.jwt.claim.sub', v_owner_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner_b, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into v_count from public.businesses where id = v_biz_a;
  if v_count <> 0 then
    raise exception 'RLS FAILURE: Owner B read Tenant A business';
  end if;

  select count(*) into v_count from public.orders where business_id = v_biz_a;
  if v_count <> 0 then
    raise exception 'RLS FAILURE: Owner B read Tenant A orders';
  end if;

  -- 2. Verify Cashier A1 (assigned only to branch A1) cannot read Branch A2 or Tenant B orders
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_cashier_a1::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_cashier_a1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  select count(*) into v_count from public.orders where branch_id = v_branch_a1;
  if v_count <> 1 then
    raise exception 'RLS FAILURE: Cashier A1 could not read assigned Branch A1 order';
  end if;

  select count(*) into v_count from public.orders where branch_id = v_branch_a2;
  if v_count <> 0 then
    raise exception 'RLS FAILURE: Cashier A1 leaked unassigned Branch A2 order';
  end if;

  if public.user_has_permission(v_biz_a, v_branch_a1, 'orders.cancel') then
    raise exception 'RBAC FAILURE: Cashier A1 unexpectedly granted orders.cancel';
  end if;

  execute 'reset role';
end $$;

rollback;
