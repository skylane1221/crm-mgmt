-- Phase 9 Verification SQL Script (runnable against Supabase Postgres after applying migrations 0001-0013)
begin;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_cashier uuid := gen_random_uuid();
  v_biz_id uuid;
  v_branch_id uuid;
  v_wh_invalid public.webhook_events%rowtype;
  v_wh_ok1 public.webhook_events%rowtype;
  v_wh_ok2 public.webhook_events%rowtype;
  v_flag public.feature_flags%rowtype;
  v_job public.scheduled_job_runs%rowtype;
  v_blocked boolean := false;
begin
  insert into auth.users (id, email) values (v_owner, 'phase9-owner@foodos.test');
  insert into auth.users (id, email) values (v_cashier, 'phase9-cashier@foodos.test');
  insert into public.profiles (id, email, full_name) values (v_owner, 'phase9-owner@foodos.test', 'Phase9 Owner');
  insert into public.profiles (id, email, full_name) values (v_cashier, 'phase9-cashier@foodos.test', 'Phase9 Cashier');

  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  insert into public.businesses (name, legal_entity_name, gstin, business_type, created_by)
  values ('Phase 9 Bistro', 'Phase 9 Pvt Ltd', '29AABCP9999K1Z1', 'Cafe & Bakery', v_owner)
  returning id into v_biz_id;

  insert into public.branches (business_id, name, code, city, state, is_primary)
  values (v_biz_id, 'Main', 'P9-01', 'Bengaluru', 'KA', true)
  returning id into v_branch_id;

  insert into public.business_memberships (business_id, user_id, role_code, status)
  values (v_biz_id, v_owner, 'owner', 'active'),
         (v_biz_id, v_cashier, 'cashier', 'active');

  insert into public.branch_memberships (business_id, branch_id, user_id)
  values (v_biz_id, v_branch_id, v_cashier);

  -- 1. Forged signature rejected cleanly and recorded with signature_valid=false
  select * into v_wh_invalid from public.process_verified_webhook_event(
    'razorpay', 'evt_forged_1', 'payment.captured', v_biz_id, false, '{"secret": "leak-test"}'::jsonb, 'cor-test-1'
  );
  assert v_wh_invalid.signature_valid = false and v_wh_invalid.status = 'failed', 'Unsigned webhook should fail verification';
  assert not (v_wh_invalid.payload ? 'secret'), 'Secret key must be stripped from persisted payload';

  -- 2. Verified webhook processed + idempotent replay returns same processed record
  select * into v_wh_ok1 from public.process_verified_webhook_event(
    'razorpay', 'evt_valid_1', 'payment.captured', v_biz_id, true, '{"amount": 250}'::jsonb, 'cor-test-2'
  );
  select * into v_wh_ok2 from public.process_verified_webhook_event(
    'razorpay', 'evt_valid_1', 'payment.captured', v_biz_id, true, '{"amount": 250}'::jsonb, 'cor-test-2'
  );
  assert v_wh_ok1.status = 'processed' and v_wh_ok1.id = v_wh_ok2.id and v_wh_ok2.attempts = 1,
    'Duplicate processed webhook event must be idempotent';

  -- 3. Feature flag & digest job authorized for owner
  select * into v_flag from public.set_feature_flag_authorized(v_biz_id, 'ai_assistant', true);
  assert v_flag.enabled = true, 'Owner must be able to toggle product feature flags';

  select * into v_job from public.run_operational_digest_jobs(v_biz_id, 'manual');
  assert v_job.status = 'completed', 'Digest job must complete and record telemetry';

  -- 4. Cashier cannot view webhook queue or toggle feature flags
  perform set_config('request.jwt.claim.sub', v_cashier::text, true);
  begin
    perform * from public.list_webhook_events_authorized(v_biz_id);
  exception when others then
    v_blocked := true;
  end;
  assert v_blocked = true, 'Cashier without business.manage must be denied webhook listing';

  v_blocked := false;
  begin
    perform public.set_feature_flag_authorized(v_biz_id, 'loyalty_program', false);
  exception when others then
    v_blocked := true;
  end;
  assert v_blocked = true, 'Cashier without business.manage must be denied feature flag writes';
end $$;

rollback;
