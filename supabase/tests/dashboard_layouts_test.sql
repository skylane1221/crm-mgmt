-- Phase 11 Verification SQL Script (Custom Dashboard Layouts Validation, Isolation & Permissions)
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_cashier uuid := gen_random_uuid();
  v_outsider uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_saved public.dashboard_layouts%rowtype;
  v_blocked boolean := false;
  v_count integer;
begin
  insert into auth.users (id, email) values
    (v_owner, 'dash-owner@foodos.test'),
    (v_cashier, 'dash-cashier@foodos.test'),
    (v_outsider, 'dash-outsider@foodos.test');

  insert into public.profiles (id, email, full_name) values
    (v_owner, 'dash-owner@foodos.test', 'Dash Owner'),
    (v_cashier, 'dash-cashier@foodos.test', 'Dash Cashier'),
    (v_outsider, 'dash-outsider@foodos.test', 'Dash Outsider');

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into public.businesses (name, legal_entity_name, gstin, business_type, created_by)
  values ('Dash Kitchen', 'Dash Kitchen Pvt Ltd', '29AABCD1234K1Z1', 'Cafe & Bakery', v_owner)
  returning id into v_biz_id;

  insert into public.branches (business_id, name, code, city, state, is_primary)
  values (v_biz_id, 'Main', 'DSH-01', 'Bengaluru', 'KA', true)
  returning id into v_branch_id;

  insert into public.business_memberships (business_id, user_id, role_code, status)
  values
    (v_biz_id, v_owner, 'owner', 'active'),
    (v_biz_id, v_cashier, 'cashier', 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id)
  values (v_biz_id, v_branch_id, v_cashier);

  -- 1. Rejects unregistered widget types or XSS fragments
  begin
    perform public.save_dashboard_layout_authorized(
      v_biz_id,
      'business',
      'Bad Layout',
      '{"root":{"props":{"title":"Bad","columns":2}},"content":[{"id":"w1","type":"ArbitraryHtml","props":{"title":"<script>alert(1)</script>"}}]}'::jsonb
    );
  exception when others then
    v_blocked := true;
  end;
  assert v_blocked = true, 'Unsafe or unregistered dashboard widget must be rejected';

  -- 2. Owner saves validated shared business layout
  select * into v_saved from public.save_dashboard_layout_authorized(
    v_biz_id,
    'business',
    'Flagship Ops Board',
    '{"root":{"props":{"title":"Flagship Ops Board","columns":2}},"content":[{"id":"w-rev","type":"RevenueOverview","props":{"title":"Revenue Snapshot","span":"full"}}]}'::jsonb
  );
  assert v_saved.user_id is null and v_saved.name = 'Flagship Ops Board', 'Owner must be able to save shared layout';

  -- 3. Cashier lacks business.manage and analytics.read -> denied saving layouts
  perform set_config('request.jwt.claim.sub', v_cashier::text, true);
  v_blocked := false;
  begin
    perform public.save_dashboard_layout_authorized(
      v_biz_id,
      'business',
      'Unauthorized Shared',
      '{"root":{"props":{"title":"Hacked","columns":2}},"content":[{"id":"w1","type":"RevenueOverview","props":{"title":"Rev","span":"full"}}]}'::jsonb
    );
  exception when others then
    v_blocked := true;
  end;
  assert v_blocked = true, 'Cashier must be blocked from modifying shared dashboard layout';

  -- 4. Cross-tenant outsider sees zero layouts
  perform set_config('request.jwt.claim.sub', v_outsider::text, true);
  select count(*) into v_count from public.dashboard_layouts where business_id = v_biz_id;
  assert v_count = 0, 'Outsider must see zero tenant dashboard layouts';
end $$;

rollback;
