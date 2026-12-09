-- Migration 0013: Phase 9 Observability, Persistent Notifications, Background Jobs, Feature Flags & Webhooks

-- 1. Extend webhook_events for correlation IDs, retry scheduling, and expanded status tracking
alter table public.webhook_events
  add column if not exists correlation_id text,
  add column if not exists next_retry_at timestamptz,
  add column if not exists http_status integer;

alter table public.webhook_events
  drop constraint if exists webhook_events_status_check;

alter table public.webhook_events
  add constraint webhook_events_status_check
  check (status in ('received', 'processed', 'retrying', 'failed'));

create index if not exists idx_webhook_events_business_received
  on public.webhook_events (business_id, received_at desc);

-- 2. Background scheduled & manual operational job run ledger
create table if not exists public.scheduled_job_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  job_key text not null
    check (job_key in ('daily_sales_summary', 'low_stock_digest', 'payment_reconciliation', 'webhook_retry_sweep')),
  status text not null default 'completed'
    check (status in ('queued', 'running', 'completed', 'failed')),
  trigger_type text not null default 'manual'
    check (trigger_type in ('scheduled', 'manual')),
  summary jsonb not null default '{}'::jsonb,
  error_message text,
  started_at timestamptz not null default timezone('utc', now()),
  completed_at timestamptz default timezone('utc', now())
);

create index if not exists idx_scheduled_job_runs_business_time
  on public.scheduled_job_runs (business_id, started_at desc);

alter table public.scheduled_job_runs enable row level security;

drop policy if exists "scheduled_job_runs_select_admin" on public.scheduled_job_runs;
create policy "scheduled_job_runs_select_admin"
  on public.scheduled_job_runs for select
  using (public.has_business_admin_role(business_id) or public.user_has_permission(business_id, null, 'business.manage'));

-- 3. Trusted server-only webhook ingestion & idempotency RPC (invoked by webhook-ingest Edge Function via service_role)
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
begin
  if p_provider is null or length(trim(p_provider)) = 0 then
    raise exception 'Webhook provider is required';
  end if;
  if p_external_event_id is null or length(trim(p_external_event_id)) = 0 then
    raise exception 'Webhook external_event_id is required';
  end if;

  -- Strip any accidental secret/signature keys before persisting webhook payload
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
    -- Idempotent duplicate delivery: return processed record without re-executing side effects
    return v_existing;
  end if;

  if not coalesce(p_signature_valid, false) then
    insert into public.webhook_events (
      provider,
      external_event_id,
      event_type,
      business_id,
      signature_valid,
      status,
      attempts,
      payload,
      error_message,
      correlation_id,
      http_status
    ) values (
      trim(p_provider),
      trim(p_external_event_id),
      coalesce(nullif(trim(p_event_type), ''), 'unknown'),
      p_business_id,
      false,
      'failed',
      1,
      v_sanitized_payload,
      'Invalid webhook signature',
      p_correlation_id,
      401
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
        p_business_id,
        null,
        'Webhook Guard',
        'system',
        'Rejected unsigned or tampered webhook',
        format('Provider %s event %s failed HMAC verification', trim(p_provider), trim(p_external_event_id)),
        jsonb_build_object('correlation_id', p_correlation_id, 'provider', trim(p_provider))
      );
    end if;

    return v_row;
  end if;

  insert into public.webhook_events (
    provider,
    external_event_id,
    event_type,
    business_id,
    signature_valid,
    status,
    attempts,
    payload,
    correlation_id,
    http_status
  ) values (
    trim(p_provider),
    trim(p_external_event_id),
    coalesce(nullif(trim(p_event_type), ''), 'unknown'),
    p_business_id,
    true,
    'received',
    1,
    v_sanitized_payload,
    p_correlation_id,
    200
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

  -- Domain reconciliation for payment.captured webhooks scoped to verified business_id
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

        update public.orders
        set payment_status = 'Paid'
        where id = v_order.id;

        insert into public.order_status_history (
          business_id, branch_id, order_id, status_domain, from_status, to_status, reason
        ) values (
          p_business_id,
          v_order.branch_id,
          v_order.id,
          'payment',
          v_order.payment_status,
          'Paid',
          format('Settled via %s webhook (%s)', trim(p_provider), trim(p_external_event_id))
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
      p_business_id,
      null,
      format('Webhook · %s', initcap(trim(p_provider))),
      'system',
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

-- 4. Authorized webhook inspection & manual retry RPCs (business.manage only)
create or replace function public.list_webhook_events_authorized(
  p_business_id uuid,
  p_provider text default null,
  p_status text default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  provider text,
  external_event_id text,
  event_type text,
  business_id uuid,
  signature_valid boolean,
  status text,
  attempts integer,
  correlation_id text,
  error_message text,
  received_at timestamptz,
  processed_at timestamptz,
  next_retry_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.user_has_permission(p_business_id, null, 'business.manage') then
    raise exception 'Permission denied: missing business.manage';
  end if;

  return query
  select
    we.id,
    we.provider,
    we.external_event_id,
    we.event_type,
    we.business_id,
    we.signature_valid,
    we.status,
    we.attempts,
    we.correlation_id,
    we.error_message,
    we.received_at,
    we.processed_at,
    we.next_retry_at
  from public.webhook_events we
  where we.business_id = p_business_id
    and (p_provider is null or trim(p_provider) = '' or we.provider = trim(p_provider))
    and (p_status is null or trim(p_status) = '' or we.status = trim(p_status))
  order by we.received_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

grant execute on function public.list_webhook_events_authorized(uuid, text, text, integer) to authenticated;

create or replace function public.retry_webhook_event_authorized(p_event_id uuid)
returns public.webhook_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_event public.webhook_events%rowtype;
  v_actor text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_event from public.webhook_events where id = p_event_id for update;
  if not found or v_event.business_id is null then
    raise exception 'Webhook event not found';
  end if;

  if not public.user_has_permission(v_event.business_id, null, 'business.manage') then
    raise exception 'Permission denied: missing business.manage';
  end if;

  if not v_event.signature_valid then
    raise exception 'Cannot retry a webhook event that failed signature verification';
  end if;

  if v_event.status = 'processed' then
    return v_event;
  end if;

  select coalesce(full_name, email, 'Admin') into v_actor from public.profiles where id = v_uid;

  update public.webhook_events
  set status = 'retrying',
      attempts = attempts + 1,
      next_retry_at = timezone('utc', now()) + interval '1 minute',
      error_message = null
  where id = p_event_id
  returning * into v_event;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_event.business_id,
    null,
    v_uid,
    coalesce(v_actor, 'Admin'),
    'system',
    format('Queued retry for %s webhook', v_event.provider),
    format('External ID %s (attempt %s)', v_event.external_event_id, v_event.attempts)
  );

  return v_event;
end;
$$;

grant execute on function public.retry_webhook_event_authorized(uuid) to authenticated;

-- 5. Persistent notifications RPCs
create or replace function public.mark_notifications_read_authorized(
  p_business_id uuid,
  p_notification_ids uuid[] default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Permission denied: active business membership required';
  end if;

  update public.notifications
  set is_read = true
  where business_id = p_business_id
    and is_read = false
    and (recipient_user_id is null or recipient_user_id = v_uid)
    and (p_notification_ids is null or id = any(p_notification_ids));

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.mark_notifications_read_authorized(uuid, uuid[]) to authenticated;

-- 6. Scheduled & manual background job runner (digest notifications + reconciliation summary)
create or replace function public.run_operational_digest_jobs(
  p_business_id uuid,
  p_trigger_type text default 'manual'
)
returns public.scheduled_job_runs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_low_stock_count integer := 0;
  v_failed_webhooks integer := 0;
  v_today_orders integer := 0;
  v_today_gross numeric(12,2) := 0;
  v_summary jsonb;
  v_run public.scheduled_job_runs%rowtype;
  v_trigger text := case when p_trigger_type = 'scheduled' then 'scheduled' else 'manual' end;
begin
  if v_uid is not null then
    if not public.user_has_permission(p_business_id, null, 'business.manage') then
      raise exception 'Permission denied: missing business.manage';
    end if;
  end if;

  select count(*) into v_low_stock_count
  from public.stock_balances sb
  where sb.business_id = p_business_id
    and sb.quantity <= sb.reorder_threshold;

  select count(*) into v_failed_webhooks
  from public.webhook_events we
  where we.business_id = p_business_id
    and we.status = 'failed';

  select
    count(*) filter (where o.order_status <> 'cancelled' and o.kitchen_status <> 'Cancelled'),
    coalesce(sum(o.total_amount) filter (where o.order_status <> 'cancelled' and o.kitchen_status <> 'Cancelled'), 0)
  into v_today_orders, v_today_gross
  from public.orders o
  where o.business_id = p_business_id
    and o.created_at >= timezone('utc', date_trunc('day', timezone('utc', now())));

  v_summary := jsonb_build_object(
    'low_stock_count', v_low_stock_count,
    'failed_webhooks', v_failed_webhooks,
    'today_orders', v_today_orders,
    'today_gross_inr', round(v_today_gross, 2)
  );

  if v_low_stock_count > 0 then
    insert into public.notifications (
      business_id, branch_id, recipient_user_id, title, description, severity, link_to
    )
    select
      p_business_id,
      null,
      null,
      format('Inventory Digest: %s item(s) at or below reorder threshold', v_low_stock_count),
      format('Generated by %s operational job sweep.', v_trigger),
      'warning',
      '/ingredients'
    where not exists (
      select 1 from public.notifications n
      where n.business_id = p_business_id
        and n.is_read = false
        and n.title like 'Inventory Digest:%'
        and n.created_at > timezone('utc', now()) - interval '6 hours'
    );
  end if;

  insert into public.scheduled_job_runs (
    business_id, job_key, status, trigger_type, summary, started_at, completed_at
  ) values (
    p_business_id,
    'low_stock_digest',
    'completed',
    v_trigger,
    v_summary,
    timezone('utc', now()),
    timezone('utc', now())
  )
  returning * into v_run;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail, metadata
  ) values (
    p_business_id,
    null,
    v_uid,
    case when v_trigger = 'scheduled' then 'Scheduler' else 'Ops Console' end,
    'system',
    'Operational digest & reconciliation sweep completed',
    format('%s orders today (INR %s) · %s low-stock · %s failed webhooks', v_today_orders, round(v_today_gross, 2), v_low_stock_count, v_failed_webhooks),
    v_summary
  );

  return v_run;
end;
$$;

grant execute on function public.run_operational_digest_jobs(uuid, text) to authenticated, service_role;

-- 7. Feature flag toggle RPC (Product rollouts only; never authorization)
create or replace function public.set_feature_flag_authorized(
  p_business_id uuid,
  p_flag_key text,
  p_enabled boolean
)
returns public.feature_flags
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_key text := lower(trim(coalesce(p_flag_key, '')));
  v_row public.feature_flags%rowtype;
  v_actor text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.user_has_permission(p_business_id, null, 'business.manage') then
    raise exception 'Permission denied: missing business.manage';
  end if;

  if v_clean_key not in (
    'ai_assistant',
    'advanced_analytics',
    'loyalty_program',
    'multi_branch_reporting',
    'custom_dashboards'
  ) then
    raise exception 'Unsupported feature flag key: %', v_clean_key;
  end if;

  select * into v_row
  from public.feature_flags
  where business_id = p_business_id and flag_key = v_clean_key
  for update;

  if found then
    update public.feature_flags
    set enabled = coalesce(p_enabled, false),
        updated_at = timezone('utc', now())
    where id = v_row.id
    returning * into v_row;
  else
    insert into public.feature_flags (business_id, flag_key, enabled)
    values (p_business_id, v_clean_key, coalesce(p_enabled, false))
    returning * into v_row;
  end if;

  select coalesce(full_name, email, 'Admin') into v_actor from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id,
    null,
    v_uid,
    coalesce(v_actor, 'Admin'),
    'system',
    format('Feature flag %s %s', v_clean_key, case when v_row.enabled then 'enabled' else 'disabled' end),
    'Product rollout toggle updated (RBAC permissions remain independent)'
  );

  return v_row;
end;
$$;

grant execute on function public.set_feature_flag_authorized(uuid, text, boolean) to authenticated;

-- 8. Safe system health summary RPC (exposes operational counts with zero secrets)
create or replace function public.get_system_health_summary(p_business_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_unread_notif integer := 0;
  v_failed_webhooks integer := 0;
  v_processed_webhooks integer := 0;
  v_last_job timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Permission denied: active business membership required';
  end if;

  select count(*) into v_unread_notif
  from public.notifications
  where business_id = p_business_id
    and is_read = false
    and (recipient_user_id is null or recipient_user_id = v_uid);

  select
    count(*) filter (where status = 'failed'),
    count(*) filter (where status = 'processed')
  into v_failed_webhooks, v_processed_webhooks
  from public.webhook_events
  where business_id = p_business_id;

  select max(completed_at) into v_last_job
  from public.scheduled_job_runs
  where business_id = p_business_id and status = 'completed';

  return jsonb_build_object(
    'database', 'healthy',
    'unread_notifications', v_unread_notif,
    'failed_webhooks', v_failed_webhooks,
    'processed_webhooks', v_processed_webhooks,
    'last_job_completed_at', v_last_job,
    'checked_at', timezone('utc', now())
  );
end;
$$;

grant execute on function public.get_system_health_summary(uuid) to authenticated;
