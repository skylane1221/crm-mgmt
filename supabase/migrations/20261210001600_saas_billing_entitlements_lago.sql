-- Migration 0016: Phase 12 SaaS Monetization, Centralized Entitlements & Isolated Lago Adapter
-- Keeps AGPL-3.0 separation clean (ADR-006): authoritative billing state & entitlements live in Postgres;
-- optional external Lago Cloud / self-hosted instances sync only via Edge REST API + HMAC-verified webhooks.

-- 1. Extend plans with per-location, employee-seat add-ons, included AI credits, and Lago plan codes
alter table public.plans
  add column if not exists description text not null default '',
  add column if not exists per_branch_addon_inr numeric(12,2) not null default 0 check (per_branch_addon_inr >= 0),
  add column if not exists per_seat_addon_inr numeric(12,2) not null default 0 check (per_seat_addon_inr >= 0),
  add column if not exists included_ai_credits integer not null default 0 check (included_ai_credits >= 0),
  add column if not exists lago_plan_code text;

update public.plans
set
  description = 'Single-outlet foundation for cafes and boutique kitchens: POS, KDS, menu & stock control.',
  per_branch_addon_inr = 799.00,
  per_seat_addon_inr = 149.00,
  included_ai_credits = 0,
  lago_plan_code = 'foodos_starter_inr'
where code = 'starter';

update public.plans
set
  description = 'Multi-branch growth suite with BOM recipes, procurement, CRM loyalty, analytics, AI assistant & custom views.',
  per_branch_addon_inr = 499.00,
  per_seat_addon_inr = 99.00,
  included_ai_credits = 500,
  lago_plan_code = 'foodos_pro_inr'
where code = 'professional';

update public.plans
set
  description = 'Unlimited outlets & seats with multi-location analytics, custom integrations & priority support SLA.',
  per_branch_addon_inr = 0.00,
  per_seat_addon_inr = 0.00,
  included_ai_credits = 5000,
  lago_plan_code = 'foodos_enterprise_inr'
where code = 'enterprise';

-- 2. Seed canonical entitlements per plan tier
insert into public.entitlements (plan_id, feature_key, is_enabled, limit_value)
select
  p.id,
  v.feature_key,
  v.is_enabled,
  v.limit_value
from public.plans p
cross join lateral (
  values
    -- Starter
    ('starter', 'multi_branch', false, 1),
    ('starter', 'employee_seats', true, 10),
    ('starter', 'advanced_reporting', false, null),
    ('starter', 'advanced_inventory', false, null),
    ('starter', 'custom_dashboards', false, null),
    ('starter', 'ai_assistant', false, 0),
    ('starter', 'integrations_webhooks', false, null),
    ('starter', 'priority_support', false, null),
    -- Professional
    ('professional', 'multi_branch', true, 10),
    ('professional', 'employee_seats', true, 75),
    ('professional', 'advanced_reporting', true, null),
    ('professional', 'advanced_inventory', true, null),
    ('professional', 'custom_dashboards', true, null),
    ('professional', 'ai_assistant', true, 500),
    ('professional', 'integrations_webhooks', true, null),
    ('professional', 'priority_support', false, null),
    -- Enterprise
    ('enterprise', 'multi_branch', true, null),
    ('enterprise', 'employee_seats', true, null),
    ('enterprise', 'advanced_reporting', true, null),
    ('enterprise', 'advanced_inventory', true, null),
    ('enterprise', 'custom_dashboards', true, null),
    ('enterprise', 'ai_assistant', true, 5000),
    ('enterprise', 'integrations_webhooks', true, null),
    ('enterprise', 'priority_support', true, null)
) as v(plan_code, feature_key, is_enabled, limit_value)
where p.code = v.plan_code
on conflict (plan_id, feature_key) do update
  set is_enabled = excluded.is_enabled,
      limit_value = excluded.limit_value;

-- 3. Extend subscriptions with billing cycle, billable location/seat counters & external customer ref
alter table public.subscriptions
  add column if not exists billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'annual')),
  add column if not exists billable_branches integer not null default 1
    check (billable_branches >= 1),
  add column if not exists billable_seats integer not null default 1
    check (billable_seats >= 1),
  add column if not exists external_customer_id text,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists cancel_at_period_end boolean not null default false;

-- 4. Prepaid Credit Wallets & Append-Only Wallet Transactions (Lago Wallet compatible)
create table if not exists public.billing_credit_wallets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  balance_credits numeric(12,2) not null default 0 check (balance_credits >= 0),
  currency_code text not null default 'INR',
  external_wallet_id text,
  auto_topup_enabled boolean not null default false,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_billing_credit_wallets_business unique (business_id)
);

create index if not exists idx_billing_credit_wallets_business_id
  on public.billing_credit_wallets (business_id);

drop trigger if exists trg_billing_credit_wallets_updated_at on public.billing_credit_wallets;
create trigger trg_billing_credit_wallets_updated_at
  before update on public.billing_credit_wallets
  for each row execute function public.set_updated_at();

alter table public.billing_credit_wallets enable row level security;

drop policy if exists "billing_credit_wallets_select_admin" on public.billing_credit_wallets;
create policy "billing_credit_wallets_select_admin"
  on public.billing_credit_wallets for select
  using (public.user_has_permission(business_id, null, 'business.manage'));

create table if not exists public.billing_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  wallet_id uuid not null references public.billing_credit_wallets(id) on delete cascade,
  tx_type text not null check (tx_type in ('grant', 'topup', 'usage_debit', 'expiry', 'adjustment')),
  credits_delta numeric(12,2) not null,
  reference_id text,
  description text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_billing_wallet_tx_business_time
  on public.billing_wallet_transactions (business_id, created_at desc);

alter table public.billing_wallet_transactions enable row level security;

drop policy if exists "billing_wallet_transactions_select_admin" on public.billing_wallet_transactions;
create policy "billing_wallet_transactions_select_admin"
  on public.billing_wallet_transactions for select
  using (public.user_has_permission(business_id, null, 'business.manage'));

-- 5. SaaS Invoices Table (Financial figures computed server-side or via verified Lago webhooks)
create table if not exists public.saas_invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  invoice_number text not null,
  external_invoice_id text,
  external_provider text not null default 'manual_sandbox',
  period_start timestamptz not null,
  period_end timestamptz not null,
  base_amount_inr numeric(12,2) not null check (base_amount_inr >= 0),
  branch_addon_inr numeric(12,2) not null default 0 check (branch_addon_inr >= 0),
  seat_addon_inr numeric(12,2) not null default 0 check (seat_addon_inr >= 0),
  usage_amount_inr numeric(12,2) not null default 0 check (usage_amount_inr >= 0),
  tax_gst_inr numeric(12,2) not null default 0 check (tax_gst_inr >= 0),
  total_inr numeric(12,2) not null check (total_inr >= 0),
  status text not null default 'finalized'
    check (status in ('draft', 'finalized', 'paid', 'void', 'payment_failed')),
  issued_at timestamptz not null default timezone('utc', now()),
  paid_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  constraint uq_saas_invoices_business_number unique (business_id, invoice_number)
);

create index if not exists idx_saas_invoices_business_time
  on public.saas_invoices (business_id, issued_at desc);

alter table public.saas_invoices enable row level security;

drop policy if exists "saas_invoices_select_admin" on public.saas_invoices;
create policy "saas_invoices_select_admin"
  on public.saas_invoices for select
  using (public.user_has_permission(business_id, null, 'business.manage'));

-- 6. Auto-provision default 14-day Starter trial + credit wallet during tenant onboarding
create or replace function public.create_business_with_owner(
  p_name text,
  p_legal_name text,
  p_business_type text default 'Cafe & Bakery',
  p_gstin text default null,
  p_branch_name text default 'Main Outlet',
  p_branch_code text default 'MAIN-01',
  p_city text default '',
  p_state text default ''
)
returns table (
  business_id uuid,
  branch_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_owner_role_id uuid;
  v_starter_plan_id uuid;
  v_business_id uuid;
  v_branch_id uuid;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if nullif(trim(p_name), '') is null then
    raise exception 'Business name is required';
  end if;

  select id into v_owner_role_id
  from public.roles
  where code = 'owner';

  if v_owner_role_id is null then
    raise exception 'System owner role missing';
  end if;

  insert into public.businesses (
    name, legal_name, gstin, business_type, created_by
  )
  values (
    trim(p_name),
    coalesce(nullif(trim(p_legal_name), ''), trim(p_name)),
    nullif(trim(coalesce(p_gstin, '')), ''),
    coalesce(nullif(trim(p_business_type), ''), 'Cafe & Bakery'),
    v_uid
  )
  returning id into v_business_id;

  insert into public.branches (
    business_id, name, code, city, state, is_primary, is_active
  )
  values (
    v_business_id,
    coalesce(nullif(trim(p_branch_name), ''), 'Main Outlet'),
    upper(coalesce(nullif(trim(p_branch_code), ''), 'MAIN-01')),
    coalesce(trim(p_city), ''),
    coalesce(trim(p_state), ''),
    true,
    true
  )
  returning id into v_branch_id;

  insert into public.branch_order_sequences (branch_id, last_seq)
  values (v_branch_id, 2000)
  on conflict (branch_id) do nothing;

  insert into public.kitchen_stations (business_id, branch_id, name, code, sort_order)
  values
    (v_business_id, v_branch_id, 'Hot Bar', 'HOT', 1),
    (v_business_id, v_branch_id, 'Cold Bar', 'CLD', 2),
    (v_business_id, v_branch_id, 'Grill & Bakery', 'GRL', 3),
    (v_business_id, v_branch_id, 'Pizza Oven', 'PIZ', 4);

  insert into public.business_memberships (business_id, user_id, role_id, status, invited_by)
  values (v_business_id, v_uid, v_owner_role_id, 'active', v_uid);

  insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active)
  values (v_business_id, v_branch_id, v_uid, v_owner_role_id, true);

  -- Provision default Starter trial subscription & credit wallet
  select id into v_starter_plan_id from public.plans where code = 'starter';
  if v_starter_plan_id is not null then
    insert into public.subscriptions (
      business_id, plan_id, status, billing_cycle, billable_branches, billable_seats,
      external_provider, current_period_start, current_period_end, trial_ends_at
    ) values (
      v_business_id, v_starter_plan_id, 'trialing', 'monthly', 1, 1,
      'manual_sandbox', v_now, v_now + interval '14 days', v_now + interval '14 days'
    )
    on conflict (business_id) do nothing;
  end if;

  insert into public.billing_credit_wallets (business_id, balance_credits, currency_code)
  values (v_business_id, 0, 'INR')
  on conflict (business_id) do nothing;

  return query select v_business_id, v_branch_id;
end;
$$;

-- 7. Centralized Backend Entitlement Check RPC (Never trusts frontend plan restrictions)
create or replace function public.check_business_entitlement(
  p_business_id uuid,
  p_feature_key text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_key text := lower(trim(coalesce(p_feature_key, '')));
  v_plan public.plans%rowtype;
  v_sub public.subscriptions%rowtype;
  v_ent public.entitlements%rowtype;
  v_branch_count integer := 0;
  v_seat_count integer := 0;
  v_current_usage integer;
  v_remaining integer;
  v_sub_status text := 'trialing';
  v_allowed boolean := false;
  v_reason text := '';
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Permission denied: active business membership required';
  end if;

  select s.* into v_sub
  from public.subscriptions s
  where s.business_id = p_business_id;

  if found then
    v_sub_status := v_sub.status;
    select * into v_plan from public.plans where id = v_sub.plan_id;
  else
    select * into v_plan from public.plans where code = 'starter';
  end if;

  if v_plan.id is null then
    raise exception 'No subscription plan configuration available';
  end if;

  select * into v_ent
  from public.entitlements e
  where e.plan_id = v_plan.id
    and e.feature_key = v_clean_key;

  if not found then
    return jsonb_build_object(
      'allowed', false,
      'reason', format('Unknown entitlement key "%s"', v_clean_key),
      'plan_code', v_plan.code,
      'subscription_status', v_sub_status,
      'feature_key', v_clean_key,
      'is_enabled', false,
      'limit_value', null,
      'current_usage', null,
      'remaining', null
    );
  end if;

  select count(*) into v_branch_count
  from public.branches b
  where b.business_id = p_business_id and b.deleted_at is null and b.is_active = true;

  select count(*) into v_seat_count
  from public.business_memberships bm
  where bm.business_id = p_business_id and bm.status in ('active', 'invited');

  if v_clean_key = 'multi_branch' then
    v_current_usage := v_branch_count;
  elsif v_clean_key = 'employee_seats' then
    v_current_usage := v_seat_count;
  end if;

  if v_ent.limit_value is not null and v_current_usage is not null then
    v_remaining := greatest(0, v_ent.limit_value - v_current_usage);
  end if;

  if v_sub_status not in ('active', 'trialing') then
    v_allowed := false;
    v_reason := format('Subscription status is %s. Renew billing to restore entitlement.', v_sub_status);
  elsif v_clean_key = 'multi_branch' then
    if not v_ent.is_enabled and v_branch_count > 1 then
      v_allowed := false;
      v_reason := format('%s plan includes 1 outlet (%s active). Upgrade to Professional for multi-branch operations.', v_plan.name, v_branch_count);
    elsif v_ent.limit_value is not null and v_branch_count > v_ent.limit_value then
      v_allowed := false;
      v_reason := format('Active outlets (%s) exceed %s included capacity (%s).', v_branch_count, v_plan.name, v_ent.limit_value);
    else
      v_allowed := v_ent.is_enabled or v_branch_count <= 1;
      v_reason := case
        when v_allowed then format('Enabled on %s plan.', v_plan.name)
        else format('Multi-branch expansion requires Professional or Enterprise plan.')
      end;
    end if;
  elsif v_clean_key = 'employee_seats' then
    if not v_ent.is_enabled then
      v_allowed := false;
      v_reason := format('Employee seat allocation disabled on %s plan.', v_plan.name);
    elsif v_ent.limit_value is not null and v_seat_count > v_ent.limit_value then
      v_allowed := false;
      v_reason := format('Allocated seats (%s) exceed %s limit (%s).', v_seat_count, v_plan.name, v_ent.limit_value);
    else
      v_allowed := true;
      v_reason := format('%s of %s seats allocated.', v_seat_count, coalesce(v_ent.limit_value::text, 'unlimited'));
    end if;
  else
    v_allowed := v_ent.is_enabled;
    v_reason := case
      when v_allowed then format('Included in %s plan.', v_plan.name)
      else format('Requires plan upgrade from %s.', v_plan.name)
    end;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'reason', v_reason,
    'plan_code', v_plan.code,
    'subscription_status', v_sub_status,
    'feature_key', v_clean_key,
    'is_enabled', v_ent.is_enabled,
    'limit_value', v_ent.limit_value,
    'current_usage', v_current_usage,
    'remaining', v_remaining
  );
end;
$$;

grant execute on function public.check_business_entitlement(uuid, text) to authenticated;

-- 8. Authorized Billing Summary Read RPC (business.manage only for invoices/wallets)
create or replace function public.get_business_billing_summary(p_business_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_can_manage boolean := false;
  v_sub jsonb;
  v_wallet jsonb;
  v_plans jsonb;
  v_entitlements jsonb;
  v_invoices jsonb := '[]'::jsonb;
  v_wallet_tx jsonb := '[]'::jsonb;
  v_branch_count integer := 0;
  v_seat_count integer := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Permission denied: active business membership required';
  end if;

  v_can_manage := public.user_has_permission(p_business_id, null, 'business.manage');

  select coalesce(jsonb_agg(to_jsonb(p) order by p.monthly_price_inr asc), '[]'::jsonb)
  into v_plans
  from public.plans p
  where p.is_active = true;

  select to_jsonb(s) || jsonb_build_object('plan_code', p.code, 'plan_name', p.name)
  into v_sub
  from public.subscriptions s
  join public.plans p on p.id = s.plan_id
  where s.business_id = p_business_id;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'feature_key', e.feature_key,
      'is_enabled', e.is_enabled,
      'limit_value', e.limit_value,
      'plan_code', p.code
    )
  ), '[]'::jsonb)
  into v_entitlements
  from public.entitlements e
  join public.plans p on p.id = e.plan_id;

  select count(*) into v_branch_count
  from public.branches b
  where b.business_id = p_business_id and b.deleted_at is null and b.is_active = true;

  select count(*) into v_seat_count
  from public.business_memberships bm
  where bm.business_id = p_business_id and bm.status in ('active', 'invited');

  if v_can_manage then
    select to_jsonb(w) into v_wallet
    from public.billing_credit_wallets w
    where w.business_id = p_business_id;

    select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_wallet_tx
    from (
      select * from public.billing_wallet_transactions
      where business_id = p_business_id
      order by created_at desc
      limit 30
    ) t;

    select coalesce(jsonb_agg(to_jsonb(inv) order by inv.issued_at desc), '[]'::jsonb)
    into v_invoices
    from (
      select * from public.saas_invoices
      where business_id = p_business_id
      order by issued_at desc
      limit 30
    ) inv;
  end if;

  return jsonb_build_object(
    'plans', v_plans,
    'entitlements', v_entitlements,
    'subscription', v_sub,
    'usage', jsonb_build_object(
      'active_branches', v_branch_count,
      'allocated_seats', v_seat_count
    ),
    'wallet', v_wallet,
    'wallet_transactions', v_wallet_tx,
    'invoices', v_invoices,
    'can_manage_billing', v_can_manage
  );
end;
$$;

grant execute on function public.get_business_billing_summary(uuid) to authenticated;

-- 9. Authorized Subscription Plan Change RPC (Server-Side GST & Add-on Pricing + Invoice Generation)
create or replace function public.change_subscription_plan_authorized(
  p_business_id uuid,
  p_plan_code text,
  p_billing_cycle text default 'monthly',
  p_billable_branches integer default null,
  p_billable_seats integer default null,
  p_external_provider text default 'manual_sandbox'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_code text := lower(trim(coalesce(p_plan_code, '')));
  v_cycle text := case when lower(trim(coalesce(p_billing_cycle, ''))) = 'annual' then 'annual' else 'monthly' end;
  v_plan public.plans%rowtype;
  v_sub public.subscriptions%rowtype;
  v_wallet public.billing_credit_wallets%rowtype;
  v_invoice public.saas_invoices%rowtype;
  v_active_branches integer := 1;
  v_active_seats integer := 1;
  v_eff_branches integer := 1;
  v_eff_seats integer := 1;
  v_extra_branches integer := 0;
  v_extra_seats integer := 0;
  v_months integer := 1;
  v_discount numeric(5,2) := 1.00;
  v_base_inr numeric(12,2) := 0;
  v_branch_inr numeric(12,2) := 0;
  v_seat_inr numeric(12,2) := 0;
  v_subtotal_inr numeric(12,2) := 0;
  v_gst_inr numeric(12,2) := 0;
  v_total_inr numeric(12,2) := 0;
  v_now timestamptz := timezone('utc', now());
  v_period_end timestamptz;
  v_actor text;
  v_inv_no text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.user_has_permission(p_business_id, null, 'business.manage') then
    raise exception 'Permission denied: missing business.manage';
  end if;

  select * into v_plan from public.plans where code = v_clean_code and is_active = true;
  if not found then
    raise exception 'Unsupported or inactive SaaS plan: %', v_clean_code;
  end if;

  select greatest(1, count(*)::integer) into v_active_branches
  from public.branches
  where business_id = p_business_id and deleted_at is null and is_active = true;

  select greatest(1, count(*)::integer) into v_active_seats
  from public.business_memberships
  where business_id = p_business_id and status in ('active', 'invited');

  v_eff_branches := greatest(v_active_branches, coalesce(p_billable_branches, v_active_branches));
  v_eff_seats := greatest(v_active_seats, coalesce(p_billable_seats, v_active_seats));

  if v_plan.max_branches is not null and v_eff_branches > v_plan.max_branches then
    v_extra_branches := v_eff_branches - v_plan.max_branches;
  end if;

  if v_plan.max_employees is not null and v_eff_seats > v_plan.max_employees then
    v_extra_seats := v_eff_seats - v_plan.max_employees;
  end if;

  v_months := case when v_cycle = 'annual' then 12 else 1 end;
  v_discount := case when v_cycle = 'annual' then 0.85 else 1.00 end;
  v_period_end := v_now + (v_months * interval '1 month');

  v_base_inr := round(v_plan.monthly_price_inr * v_months * v_discount, 2);
  v_branch_inr := round(v_extra_branches * v_plan.per_branch_addon_inr * v_months * v_discount, 2);
  v_seat_inr := round(v_extra_seats * v_plan.per_seat_addon_inr * v_months * v_discount, 2);
  v_subtotal_inr := v_base_inr + v_branch_inr + v_seat_inr;
  v_gst_inr := round(v_subtotal_inr * 0.18, 2);
  v_total_inr := v_subtotal_inr + v_gst_inr;

  insert into public.subscriptions (
    business_id, plan_id, status, billing_cycle, billable_branches, billable_seats,
    external_provider, current_period_start, current_period_end
  ) values (
    p_business_id, v_plan.id, 'active', v_cycle, v_eff_branches, v_eff_seats,
    coalesce(nullif(trim(p_external_provider), ''), 'manual_sandbox'), v_now, v_period_end
  )
  on conflict (business_id) do update
    set plan_id = excluded.plan_id,
        status = 'active',
        billing_cycle = excluded.billing_cycle,
        billable_branches = excluded.billable_branches,
        billable_seats = excluded.billable_seats,
        external_provider = excluded.external_provider,
        current_period_start = v_now,
        current_period_end = v_period_end,
        cancel_at_period_end = false
  returning * into v_sub;

  -- Ensure credit wallet exists and grant included plan credits if higher
  insert into public.billing_credit_wallets (business_id, balance_credits, currency_code)
  values (p_business_id, v_plan.included_ai_credits, 'INR')
  on conflict (business_id) do update
    set balance_credits = greatest(public.billing_credit_wallets.balance_credits, v_plan.included_ai_credits)
  returning * into v_wallet;

  if v_plan.included_ai_credits > 0 then
    insert into public.billing_wallet_transactions (
      business_id, wallet_id, tx_type, credits_delta, reference_id, description, created_by
    ) values (
      p_business_id, v_wallet.id, 'grant', v_plan.included_ai_credits,
      v_sub.id::text, format('%s plan credit grant', v_plan.name), v_uid
    );
  end if;

  v_inv_no := format('FDS-SAAS-%s-%s', to_char(v_now, 'YYYYMM'), upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)));

  insert into public.saas_invoices (
    business_id, subscription_id, invoice_number, external_provider,
    period_start, period_end, base_amount_inr, branch_addon_inr, seat_addon_inr,
    usage_amount_inr, tax_gst_inr, total_inr, status, issued_at
  ) values (
    p_business_id, v_sub.id, v_inv_no, v_sub.external_provider,
    v_now, v_period_end, v_base_inr, v_branch_inr, v_seat_inr,
    0, v_gst_inr, v_total_inr, 'finalized', v_now
  )
  returning * into v_invoice;

  select coalesce(full_name, email, 'Admin') into v_actor from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail, metadata
  ) values (
    p_business_id, null, v_uid, coalesce(v_actor, 'Admin'), 'billing',
    format('Updated SaaS subscription to %s (%s)', v_plan.name, v_cycle),
    format('Invoice %s · Total INR %s (incl. 18%% GST)', v_inv_no, v_total_inr),
    jsonb_build_object('plan_code', v_plan.code, 'invoice_id', v_invoice.id, 'total_inr', v_total_inr)
  );

  return jsonb_build_object(
    'subscription', to_jsonb(v_sub),
    'invoice', to_jsonb(v_invoice),
    'wallet', to_jsonb(v_wallet)
  );
end;
$$;

grant execute on function public.change_subscription_plan_authorized(uuid, text, text, integer, integer, text) to authenticated;

-- 10. Authorized Credit Wallet Top-Up RPC
create or replace function public.top_up_billing_wallet_authorized(
  p_business_id uuid,
  p_credits numeric,
  p_reason text default 'Manual credit top-up'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_wallet public.billing_credit_wallets%rowtype;
  v_tx public.billing_wallet_transactions%rowtype;
  v_clean_credits numeric(12,2) := round(coalesce(p_credits, 0), 2);
  v_actor text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.user_has_permission(p_business_id, null, 'business.manage') then
    raise exception 'Permission denied: missing business.manage';
  end if;

  if v_clean_credits <= 0 or v_clean_credits > 100000 then
    raise exception 'Top-up credits must be between 1 and 100000';
  end if;

  insert into public.billing_credit_wallets (business_id, balance_credits, currency_code)
  values (p_business_id, v_clean_credits, 'INR')
  on conflict (business_id) do update
    set balance_credits = public.billing_credit_wallets.balance_credits + v_clean_credits
  returning * into v_wallet;

  insert into public.billing_wallet_transactions (
    business_id, wallet_id, tx_type, credits_delta, description, created_by
  ) values (
    p_business_id, v_wallet.id, 'topup', v_clean_credits,
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Manual credit top-up'), v_uid
  )
  returning * into v_tx;

  select coalesce(full_name, email, 'Admin') into v_actor from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id, null, v_uid, coalesce(v_actor, 'Admin'), 'billing',
    format('Topped up %s billing credits', v_clean_credits),
    v_tx.description
  );

  return jsonb_build_object(
    'wallet', to_jsonb(v_wallet),
    'transaction', to_jsonb(v_tx)
  );
end;
$$;

grant execute on function public.top_up_billing_wallet_authorized(uuid, numeric, text) to authenticated;

-- 11. Extend process_verified_webhook_event to handle signed 'lago' subscription & invoice events idempotently
create or replace function public.process_verified_webhook_event(
  p_provider text,
  p_external_event_id text,
  p_event_type text,
  p_business_id uuid,
  p_signature_valid boolean,
  p_payload jsonb default '{}'::jsonb,
  p_correlation_id text default null
)
returns public.webhook_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.webhook_events%rowtype;
  v_row public.webhook_events%rowtype;
  v_order public.orders%rowtype;
  v_order_id_text text;
  v_order_id uuid;
  v_sanitized_payload jsonb;
  v_inv_id_text text;
  v_ext_inv_id text;
  v_plan_code text;
  v_plan_id uuid;
  v_credits numeric(12,2);
  v_wallet public.billing_credit_wallets%rowtype;
begin
  if p_provider is null or length(trim(p_provider)) = 0 then
    raise exception 'Webhook provider is required';
  end if;
  if p_external_event_id is null or length(trim(p_external_event_id)) = 0 then
    raise exception 'Webhook external_event_id is required';
  end if;

  v_sanitized_payload := coalesce(p_payload, '{}'::jsonb)
    - 'secret'
    - 'signature'
    - 'authorization'
    - 'token'
    - 'card_number'
    - 'cvv';

  select * into v_existing
  from public.webhook_events
  where provider = trim(p_provider)
    and external_event_id = trim(p_external_event_id)
  for update;

  if found and v_existing.status = 'processed' then
    return v_existing;
  end if;

  if not coalesce(p_signature_valid, false) then
    insert into public.webhook_events (
      provider, external_event_id, event_type, business_id, signature_valid,
      status, attempts, payload, error_message, correlation_id, http_status
    ) values (
      trim(p_provider), trim(p_external_event_id),
      coalesce(nullif(trim(p_event_type), ''), 'unknown'), p_business_id, false,
      'failed', 1, v_sanitized_payload, 'Invalid webhook signature', p_correlation_id, 401
    )
    on conflict (provider, external_event_id) do update
      set signature_valid = false,
          status = 'failed',
          attempts = public.webhook_events.attempts + 1,
          error_message = 'Invalid webhook signature',
          correlation_id = coalesce(excluded.correlation_id, public.webhook_events.correlation_id),
          http_status = 401
    returning * into v_row;

    if p_business_id is not null then
      insert into public.activity_logs (
        business_id, branch_id, actor_label, category, title, detail, metadata
      ) values (
        p_business_id, null, 'Webhook Guard', 'system',
        'Rejected unsigned or tampered webhook',
        format('Provider %s event %s failed HMAC verification', trim(p_provider), trim(p_external_event_id)),
        jsonb_build_object('correlation_id', p_correlation_id, 'provider', trim(p_provider))
      );
    end if;

    return v_row;
  end if;

  insert into public.webhook_events (
    provider, external_event_id, event_type, business_id, signature_valid,
    status, attempts, payload, correlation_id, http_status
  ) values (
    trim(p_provider), trim(p_external_event_id),
    coalesce(nullif(trim(p_event_type), ''), 'unknown'), p_business_id, true,
    'received', 1, v_sanitized_payload, p_correlation_id, 200
  )
  on conflict (provider, external_event_id) do update
    set signature_valid = true,
        status = 'received',
        attempts = public.webhook_events.attempts + 1,
        payload = excluded.payload,
        error_message = null,
        correlation_id = coalesce(excluded.correlation_id, public.webhook_events.correlation_id),
        http_status = 200
  returning * into v_row;

  -- POS Payment Webhook Reconciliation
  if p_business_id is not null and lower(trim(p_event_type)) in ('payment.captured', 'charge.succeeded') then
    v_order_id_text := nullif(trim(coalesce(v_sanitized_payload->>'order_id', '')), '');
    if v_order_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_order_id := v_order_id_text::uuid;
      select * into v_order
      from public.orders
      where id = v_order_id and business_id = p_business_id
      for update;

      if found and v_order.payment_status <> 'Paid' and v_order.order_status <> 'cancelled' then
        update public.payments
        set status = 'captured',
            provider = trim(p_provider),
            provider_ref = coalesce(nullif(trim(v_sanitized_payload->>'provider_ref'), ''), trim(p_external_event_id))
        where order_id = v_order.id and business_id = p_business_id and status in ('pending', 'authorized');

        update public.orders set payment_status = 'Paid' where id = v_order.id;

        insert into public.order_status_history (
          business_id, branch_id, order_id, status_domain, from_status, to_status, reason
        ) values (
          p_business_id, v_order.branch_id, v_order.id, 'payment', v_order.payment_status, 'Paid',
          format('Settled via %s webhook (%s)', trim(p_provider), trim(p_external_event_id))
        );
      end if;
    end if;
  end if;

  -- External Lago SaaS Billing Webhook Reconciliation
  if p_business_id is not null and lower(trim(p_provider)) = 'lago' then
    if lower(trim(p_event_type)) in ('invoice.paid', 'invoice.finalized') then
      v_inv_id_text := nullif(trim(coalesce(v_sanitized_payload->>'invoice_id', '')), '');
      v_ext_inv_id := coalesce(nullif(trim(coalesce(v_sanitized_payload->>'lago_invoice_id', '')), ''), trim(p_external_event_id));
      update public.saas_invoices
      set status = case when lower(trim(p_event_type)) = 'invoice.paid' then 'paid' else 'finalized' end,
          external_invoice_id = coalesce(external_invoice_id, v_ext_inv_id),
          external_provider = 'lago',
          paid_at = case when lower(trim(p_event_type)) = 'invoice.paid' then timezone('utc', now()) else paid_at end
      where business_id = p_business_id
        and (
          (v_inv_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and id = v_inv_id_text::uuid)
          or external_invoice_id = v_ext_inv_id
        );
    elsif lower(trim(p_event_type)) in ('subscription.started', 'subscription.updated') then
      v_plan_code := lower(trim(coalesce(v_sanitized_payload->>'plan_code', '')));
      if v_plan_code <> '' then
        select id into v_plan_id from public.plans where code = v_plan_code;
      end if;
      update public.subscriptions
      set status = 'active',
          external_provider = 'lago',
          external_subscription_id = coalesce(nullif(trim(v_sanitized_payload->>'lago_subscription_id'), ''), external_subscription_id),
          plan_id = coalesce(v_plan_id, plan_id)
      where business_id = p_business_id;
    elsif lower(trim(p_event_type)) = 'invoice.payment_overdue' then
      update public.subscriptions set status = 'past_due' where business_id = p_business_id;
    elsif lower(trim(p_event_type)) in ('subscription.terminated', 'subscription.canceled') then
      update public.subscriptions set status = 'canceled' where business_id = p_business_id;
    elsif lower(trim(p_event_type)) = 'wallet.topped_up' then
      v_credits := coalesce((v_sanitized_payload->>'credits')::numeric, 0);
      if v_credits > 0 then
        insert into public.billing_credit_wallets (business_id, balance_credits, currency_code)
        values (p_business_id, v_credits, 'INR')
        on conflict (business_id) do update
          set balance_credits = public.billing_credit_wallets.balance_credits + v_credits
        returning * into v_wallet;

        insert into public.billing_wallet_transactions (
          business_id, wallet_id, tx_type, credits_delta, reference_id, description
        ) values (
          p_business_id, v_wallet.id, 'topup', v_credits, trim(p_external_event_id),
          'Verified Lago wallet top-up webhook'
        );
      end if;
    end if;
  end if;

  update public.webhook_events
  set status = 'processed',
      processed_at = timezone('utc', now()),
      next_retry_at = null
  where id = v_row.id
  returning * into v_row;

  if p_business_id is not null then
    insert into public.activity_logs (
      business_id, branch_id, actor_label, category, title, detail, metadata
    ) values (
      p_business_id, null, format('Webhook · %s', initcap(trim(p_provider))),
      case when lower(trim(p_provider)) = 'lago' then 'billing' else 'system' end,
      format('Processed webhook %s', v_row.event_type),
      format('External ID %s processed idempotently', v_row.external_event_id),
      jsonb_build_object('correlation_id', p_correlation_id, 'webhook_id', v_row.id)
    );
  end if;

  return v_row;
end;
$$;

revoke all on function public.process_verified_webhook_event(text, text, text, uuid, boolean, jsonb, text) from public;
revoke execute on function public.process_verified_webhook_event(text, text, text, uuid, boolean, jsonb, text) from anon, authenticated;
grant execute on function public.process_verified_webhook_event(text, text, text, uuid, boolean, jsonb, text) to service_role;
