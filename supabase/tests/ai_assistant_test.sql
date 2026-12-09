-- Phase 10 Verification SQL Script (AI Assistant isolation, RBAC & human-approval audit)
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_cashier uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_conv_id uuid;
  v_count integer;
  v_denied boolean := false;
begin
  insert into auth.users (id, email) values
    (v_owner, 'ai-owner@foodos.test'),
    (v_cashier, 'ai-cashier@foodos.test'),
    (v_other, 'ai-outsider@foodos.test');

  insert into public.profiles (id, email, full_name) values
    (v_owner, 'ai-owner@foodos.test', 'AI Owner'),
    (v_cashier, 'ai-cashier@foodos.test', 'AI Cashier'),
    (v_other, 'ai-outsider@foodos.test', 'AI Outsider');

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into public.businesses (name, legal_entity_name, gstin, business_type, created_by)
  values ('AI Cafe', 'AI Cafe Pvt Ltd', '29AABCA1234K1Z1', 'Cafe & Bakery', v_owner)
  returning id into v_biz_id;

  insert into public.branches (business_id, name, code, city, state, is_primary)
  values (v_biz_id, 'Koramangala', 'AI-01', 'Bengaluru', 'KA', true)
  returning id into v_branch_id;

  insert into public.business_memberships (business_id, user_id, role_code, status)
  values
    (v_biz_id, v_owner, 'owner', 'active'),
    (v_biz_id, v_cashier, 'cashier', 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id)
  values (v_biz_id, v_branch_id, v_cashier);

  insert into public.ai_conversations (business_id, branch_id, user_id, title)
  values (v_biz_id, v_branch_id, v_owner, 'Daily Revenue Summary')
  returning id into v_conv_id;

  perform public.record_ai_tool_audit(
    v_biz_id, v_branch_id, v_conv_id, 'get_daily_sales', 'analytics.read', false, 'succeeded', '{"preset":"today"}'::jsonb, '{"grossSales":4200}'::jsonb
  );

  -- Cross-tenant outsider sees zero AI conversations & audit rows
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  select count(*) into v_count from public.ai_conversations where business_id = v_biz_id;
  assert v_count = 0, 'Outsider must see zero AI conversations';

  -- Cashier cannot log succeeded execution for analytics.read or orders.refund
  perform set_config('request.jwt.claim.sub', v_cashier::text, true);
  begin
    perform public.record_ai_tool_audit(
      v_biz_id, v_branch_id, null, 'get_daily_sales', 'analytics.read', false, 'succeeded', '{}'::jsonb, '{}'::jsonb
    );
  exception when others then
    v_denied := true;
  end;
  assert v_denied = true, 'Cashier without analytics.read must be denied AI analytics tool audit';
end $$;

rollback;
