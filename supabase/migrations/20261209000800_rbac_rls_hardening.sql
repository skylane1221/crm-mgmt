-- Migration 0008: Phase 3 Multi-Tenant RBAC RPCs & RLS Hardening
-- 1. Replaces permissive direct UPDATE on orders with audited RPC status transitions.
-- 2. Tightens branch-level isolation on order_item_modifiers and purchase_order_items.
-- 3. Adds secure member invitation, access management, and context resolution RPCs.

-- Tighten order_item_modifiers SELECT policy to branch membership via parent order_items
drop policy if exists "order_item_modifiers_select_business_member" on public.order_item_modifiers;
create policy "order_item_modifiers_select_branch_member"
  on public.order_item_modifiers for select
  using (
    exists (
      select 1
      from public.order_items oi
      where oi.id = order_item_modifiers.order_item_id
        and public.is_branch_member(oi.business_id, oi.branch_id)
    )
  );

-- Tighten purchase_order_items SELECT policy to branch membership via parent purchase_orders
drop policy if exists "purchase_order_items_select_business_member" on public.purchase_order_items;
create policy "purchase_order_items_select_branch_member"
  on public.purchase_order_items for select
  using (
    exists (
      select 1
      from public.purchase_orders po
      where po.id = purchase_order_items.purchase_order_id
        and public.is_branch_member(po.business_id, po.branch_id)
    )
  );

-- Remove direct UPDATE access on orders so clients cannot tamper with subtotal/tax/total/payment_status.
-- All order status transitions go through validated SECURITY DEFINER RPCs below.
drop policy if exists "orders_update_kds_or_manager" on public.orders;

create or replace function public.transition_order_kitchen_status(
  p_order_id uuid,
  p_to_status text,
  p_reason text default null
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_prev_status text;
  v_required_perm text;
  v_next_fulfillment text;
  v_next_order_status text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_to_status not in ('New', 'Preparing', 'Ready', 'Completed', 'Cancelled') then
    raise exception 'Invalid kitchen status: %', p_to_status;
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found';
  end if;

  v_required_perm := case
    when p_to_status = 'Cancelled' then 'orders.cancel'
    else 'kds.update'
  end;

  if not public.user_has_permission(v_order.business_id, v_order.branch_id, v_required_perm) then
    raise exception 'Permission denied: missing % for branch', v_required_perm;
  end if;

  if v_order.kitchen_status = p_to_status then
    return v_order;
  end if;

  if v_order.kitchen_status = 'Cancelled' then
    raise exception 'Cancelled orders cannot transition to %', p_to_status;
  end if;

  v_prev_status := v_order.kitchen_status;

  v_next_fulfillment := case p_to_status
    when 'New' then 'pending'
    when 'Preparing' then 'in_prep'
    when 'Ready' then 'ready'
    when 'Completed' then 'served'
    when 'Cancelled' then 'cancelled'
  end;

  v_next_order_status := case p_to_status
    when 'Completed' then 'fulfilled'
    when 'Cancelled' then 'cancelled'
    else 'confirmed'
  end;

  update public.orders
  set kitchen_status = p_to_status,
      fulfillment_status = v_next_fulfillment,
      order_status = v_next_order_status
  where id = v_order.id
  returning * into v_order;

  insert into public.order_status_history (
    business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
  )
  values (
    v_order.business_id,
    v_order.branch_id,
    v_order.id,
    'kitchen',
    v_prev_status,
    p_to_status,
    v_uid,
    nullif(trim(coalesce(p_reason, '')), '')
  );

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  )
  values (
    v_order.business_id,
    v_order.branch_id,
    v_uid,
    coalesce((select full_name from public.profiles where id = v_uid), 'Staff'),
    'kitchen',
    format('Order %s moved to %s', v_order.order_number, p_to_status),
    coalesce(nullif(trim(coalesce(p_reason, '')), ''), v_order.channel_label)
  );

  return v_order;
end;
$$;

-- Create business invitation securely (hashes token at rest; returns raw token once to caller)
create or replace function public.create_business_invitation(
  p_business_id uuid,
  p_email text,
  p_role_code text,
  p_branch_id uuid default null
)
returns table (
  invitation_id uuid,
  raw_token text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role_id uuid;
  v_raw_token text;
  v_token_hash text;
  v_invitation_id uuid;
  v_expires_at timestamptz := timezone('utc', now()) + interval '7 days';
  v_clean_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.has_business_admin_role(p_business_id) then
    raise exception 'Permission denied: admin or owner role required to invite members';
  end if;

  if v_clean_email = '' or position('@' in v_clean_email) = 0 then
    raise exception 'Valid recipient email is required';
  end if;

  select id into v_role_id
  from public.roles
  where code = p_role_code;

  if v_role_id is null then
    raise exception 'Unknown role code: %', p_role_code;
  end if;

  if p_branch_id is not null and not exists (
    select 1 from public.branches b
    where b.id = p_branch_id
      and b.business_id = p_business_id
      and b.deleted_at is null
  ) then
    raise exception 'Branch does not belong to target business';
  end if;

  v_raw_token := encode(gen_random_bytes(24), 'hex');
  v_token_hash := encode(digest(v_raw_token, 'sha256'), 'hex');

  insert into public.business_invitations (
    business_id, branch_id, email, role_id, token_hash, status, invited_by, expires_at
  )
  values (
    p_business_id, p_branch_id, v_clean_email, v_role_id, v_token_hash, 'pending', v_uid, v_expires_at
  )
  returning id into v_invitation_id;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  )
  values (
    p_business_id,
    p_branch_id,
    v_uid,
    coalesce((select full_name from public.profiles where id = v_uid), 'Admin'),
    'auth',
    format('Invited %s as %s', v_clean_email, p_role_code),
    coalesce((select name from public.branches where id = p_branch_id), 'All branches (if admin)')
  );

  return query select v_invitation_id, v_raw_token, v_expires_at;
end;
$$;

-- Update member business role, membership status, and assigned branches atomically
create or replace function public.update_member_access(
  p_business_id uuid,
  p_target_user_id uuid,
  p_role_code text,
  p_branch_ids uuid[] default '{}',
  p_status text default 'active'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_new_role_id uuid;
  v_owner_role_id uuid;
  v_current_role_id uuid;
  v_active_owners integer;
  v_branch_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.has_business_admin_role(p_business_id) then
    raise exception 'Permission denied: admin or owner role required';
  end if;

  if p_status not in ('invited', 'active', 'suspended') then
    raise exception 'Invalid membership status: %', p_status;
  end if;

  select id into v_new_role_id from public.roles where code = p_role_code;
  select id into v_owner_role_id from public.roles where code = 'owner';
  if v_new_role_id is null then
    raise exception 'Invalid role code: %', p_role_code;
  end if;

  select role_id into v_current_role_id
  from public.business_memberships
  where business_id = p_business_id and user_id = p_target_user_id
  for update;

  if not found then
    raise exception 'Target member does not belong to this business';
  end if;

  -- Protect against removing or suspending the final active owner
  if v_current_role_id = v_owner_role_id and (v_new_role_id <> v_owner_role_id or p_status <> 'active') then
    select count(*) into v_active_owners
    from public.business_memberships
    where business_id = p_business_id
      and role_id = v_owner_role_id
      and status = 'active'
      and user_id <> p_target_user_id;

    if v_active_owners = 0 then
      raise exception 'Business must retain at least one active owner';
    end if;
  end if;

  update public.business_memberships
  set role_id = v_new_role_id,
      status = p_status
  where business_id = p_business_id
    and user_id = p_target_user_id;

  -- Deactivate branches not in p_branch_ids, and upsert assigned branches
  update public.branch_memberships
  set is_active = false
  where business_id = p_business_id
    and user_id = p_target_user_id
    and not (branch_id = any(coalesce(p_branch_ids, '{}')));

  foreach v_branch_id in array coalesce(p_branch_ids, '{}') loop
    if not exists (
      select 1 from public.branches b
      where b.id = v_branch_id and b.business_id = p_business_id and b.deleted_at is null
    ) then
      raise exception 'Invalid branch assignment % for business', v_branch_id;
    end if;

    insert into public.branch_memberships (business_id, branch_id, user_id, role_id, is_active)
    values (p_business_id, v_branch_id, p_target_user_id, v_new_role_id, true)
    on conflict (branch_id, user_id) do update
      set role_id = excluded.role_id,
          is_active = true;
  end loop;
end;
$$;

-- Resolve authoritative permission codes for the authenticated caller
create or replace function public.get_user_permissions(
  p_business_id uuid,
  p_branch_id uuid default null
)
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct p.code order by p.code), '{}'::text[])
  from public.permissions p
  where auth.uid() is not null
    and (
      exists (
        select 1
        from public.business_memberships bm
        join public.roles r on r.id = bm.role_id
        join public.role_permissions rp on rp.role_id = r.id
        where bm.business_id = p_business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
          and r.code in ('owner', 'admin')
          and rp.permission_id = p.id
      )
      or (
        p_branch_id is not null
        and exists (
          select 1
          from public.business_memberships bm
          join public.branch_memberships brm
            on brm.business_id = bm.business_id
           and brm.user_id = bm.user_id
          join public.role_permissions rp on rp.role_id = brm.role_id
          where bm.business_id = p_business_id
            and bm.user_id = auth.uid()
            and bm.status = 'active'
            and brm.branch_id = p_branch_id
            and brm.is_active = true
            and rp.permission_id = p.id
        )
      )
      or (
        p_branch_id is null
        and exists (
          select 1
          from public.business_memberships bm
          join public.role_permissions rp on rp.role_id = bm.role_id
          where bm.business_id = p_business_id
            and bm.user_id = auth.uid()
            and bm.status = 'active'
            and rp.permission_id = p.id
        )
      )
    );
$$;
