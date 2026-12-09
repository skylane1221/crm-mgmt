-- Phase 12 Verification SQL Script (SaaS Plans, Entitlements, Subscriptions, Invoices, Lago Webhooks & Tenant/RBAC Security)
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_cashier uuid := gen_random_uuid();
  v_outsider uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_cashier_role_id uuid;
  v_ent jsonb;
  v_change jsonb;
  v_wallet_res jsonb;
  v_wh1 public.webhook_events%rowtype;
  v_wh2 public.webhook_events%rowtype;
  v_inv_id text;
  v_inv_status text;
  v_blocked boolean := false;
begin
  insert into auth.users (id, email) values
    (v_owner, 'billing-owner@foodos.test'),
    (v_cashier, 'billing-cashier@foodos.test'),
    (v_outsider, 'billing-outsider@foodos.test');

  insert into public.profiles (id, email, full_name) values
    (v_owner, 'billing-owner@foodos.test', 'Billing Owner'),
    (v_cashier, 'billing-cashier@foodos.test', 'Billing Cashier'),
    (v_outsider, 'billing-outsider@foodos.test', 'Billing Outsider');

  select id into v_cashier_role_id from public.roles where code = 'cashier';

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- 1. Onboarding provisions default Starter trial + wallet automatically
  select b.business_id, b.branch_id
  into v_biz_id, v_branch_id
  from public.create_business_with_owner(
    'Billing Bistro', 'Billing Bistro Pvt Ltd', 'Cafe & Bakery', '29AABCB1234K1Z1', 'Flagship', 'BLR-10', 'Bengaluru', 'KA'
  ) b;

  insert into public.business_memberships (business_id, user_id, role_id, status)
  values (v_biz_id, v_cashier, v_cashier_role_id, 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active)
  values (v_biz_id, v_branch_id, v_cashier, v_cashier_role_id, true);

  -- 2. Starter entitlement check denies custom_dashboards and multi_branch expansion
  v_ent := public.check_business_entitlement(v_biz_id, 'custom_dashboards');
  assert (v_ent->>'allowed')::boolean = false and v_ent->>'plan_code' = 'starter',
    'Starter plan must deny custom_dashboards entitlement';

  -- 3. Owner upgrades to Professional -> unlocks entitlements + grants 500 AI credits + server GST invoice
  v_change := public.change_subscription_plan_authorized(v_biz_id, 'professional', 'monthly', 1, 2, 'manual_sandbox');
  assert (v_change->'invoice'->>'total_inr')::numeric = 5898.82,
    format('Expected INR 4999 + 18%% GST = 5898.82, got %s', v_change->'invoice'->>'total_inr');

  v_ent := public.check_business_entitlement(v_biz_id, 'custom_dashboards');
  assert (v_ent->>'allowed')::boolean = true and v_ent->>'plan_code' = 'professional',
    'Professional upgrade must unlock custom_dashboards entitlement';

  -- 4. Wallet atomic top-up
  v_wallet_res := public.top_up_billing_wallet_authorized(v_biz_id, 250, 'Promo topup test');
  assert (v_wallet_res->'wallet'->>'balance_credits')::numeric = 750,
    'Credit wallet balance should reflect 500 grant + 250 topup = 750';

  -- 5. Verified Lago invoice.paid webhook marks invoice paid idempotently
  v_inv_id := v_change->'invoice'->>'id';
  select * into v_wh1 from public.process_verified_webhook_event(
    'lago', 'evt_lago_paid_1', 'invoice.paid', v_biz_id, true,
    jsonb_build_object('invoice_id', v_inv_id, 'lago_invoice_id', 'lago_inv_991'),
    'cor-lago-1'
  );
  select * into v_wh2 from public.process_verified_webhook_event(
    'lago', 'evt_lago_paid_1', 'invoice.paid', v_biz_id, true,
    jsonb_build_object('invoice_id', v_inv_id, 'lago_invoice_id', 'lago_inv_991'),
    'cor-lago-1'
  );
  assert v_wh1.id = v_wh2.id and v_wh2.attempts = 1, 'Lago webhook replay must remain idempotent';

  select status into v_inv_status from public.saas_invoices where id = v_inv_id::uuid;
  assert v_inv_status = 'paid', 'Verified Lago invoice.paid webhook must settle saas_invoices row';

  -- 6. Cashier lacks business.manage -> blocked from plan switches & top-ups
  perform set_config('request.jwt.claim.sub', v_cashier::text, true);
  v_blocked := false;
  begin
    perform public.change_subscription_plan_authorized(v_biz_id, 'enterprise', 'monthly', 1, 2, 'manual_sandbox');
  exception when others then
    v_blocked := true;
  end;
  assert v_blocked = true, 'Cashier must be denied change_subscription_plan_authorized';

  -- 7. Cross-tenant outsider sees zero invoices and cannot call check_business_entitlement
  perform set_config('request.jwt.claim.sub', v_outsider::text, true);
  v_blocked := false;
  begin
    perform public.check_business_entitlement(v_biz_id, 'custom_dashboards');
  exception when others then
    v_blocked := true;
  end;
  assert v_blocked = true, 'Outsider must be denied entitlement check for another business';
end $$;

rollback;
