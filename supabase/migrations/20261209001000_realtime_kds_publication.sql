-- Migration 0010: Phase 6 Realtime Kitchen Display System (KDS)
-- 1. Configures REPLICA IDENTITY FULL & supabase_realtime publication for orders, order_items, product_availability, activity_logs.
-- 2. Adds item-level kitchen preparation transition RPC (transition_order_item_kitchen_status).
-- 3. Updates transition_order_kitchen_status to synchronize item_kitchen_status cleanly on Ready/Completed/Cancelled.

alter table public.orders replica identity full;
alter table public.order_items replica identity full;
alter table public.product_availability replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.orders;
    exception when duplicate_object then null;
    end;

    begin
      alter publication supabase_realtime add table public.order_items;
    exception when duplicate_object then null;
    end;

    begin
      alter publication supabase_realtime add table public.product_availability;
    exception when duplicate_object then null;
    end;

    begin
      alter publication supabase_realtime add table public.activity_logs;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- Update whole-order kitchen transition RPC to also update item_kitchen_status consistently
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

  if p_to_status in ('Ready', 'Completed', 'Cancelled') then
    update public.order_items
    set item_kitchen_status = p_to_status
    where order_id = v_order.id
      and item_kitchen_status <> 'Cancelled';
  elsif p_to_status = 'New' then
    update public.order_items
    set item_kitchen_status = 'New'
    where order_id = v_order.id
      and item_kitchen_status <> 'Cancelled';
  end if;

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

-- Item-level KDS preparation transition RPC (allows per-station bump without affecting sibling stations)
create or replace function public.transition_order_item_kitchen_status(
  p_order_item_id uuid,
  p_to_status text
)
returns public.order_items
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_item public.order_items%rowtype;
  v_order public.orders%rowtype;
  v_actor_name text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_to_status not in ('New', 'Preparing', 'Ready', 'Completed') then
    raise exception 'Invalid item kitchen status: %', p_to_status;
  end if;

  select * into v_item
  from public.order_items
  where id = p_order_item_id
  for update;

  if not found then
    raise exception 'Order item not found';
  end if;

  select * into v_order
  from public.orders
  where id = v_item.order_id
  for update;

  if not public.user_has_permission(v_order.business_id, v_order.branch_id, 'kds.update') then
    raise exception 'Permission denied: missing kds.update for branch';
  end if;

  if v_order.kitchen_status in ('Cancelled', 'Completed') then
    raise exception 'Cannot update item status on a % order', v_order.kitchen_status;
  end if;

  if v_item.item_kitchen_status = p_to_status then
    return v_item;
  end if;

  update public.order_items
  set item_kitchen_status = p_to_status
  where id = v_item.id
  returning * into v_item;

  -- If parent order was New and an item started Preparing/Ready, advance parent order to Preparing cleanly
  if v_order.kitchen_status = 'New' and p_to_status in ('Preparing', 'Ready') then
    update public.orders
    set kitchen_status = 'Preparing',
        fulfillment_status = 'in_prep'
    where id = v_order.id;

    insert into public.order_status_history (
      business_id, branch_id, order_id, status_domain, from_status, to_status, changed_by, reason
    ) values (
      v_order.business_id,
      v_order.branch_id,
      v_order.id,
      'kitchen',
      'New',
      'Preparing',
      v_uid,
      format('Item %s marked %s', v_item.product_name, p_to_status)
    );
  else
    -- Touch parent order updated_at so Realtime listeners on orders also observe item progress
    update public.orders
    set updated_at = timezone('utc', now())
    where id = v_order.id;
  end if;

  select coalesce(full_name, 'Kitchen Staff') into v_actor_name
  from public.profiles
  where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    v_order.business_id,
    v_order.branch_id,
    v_uid,
    coalesce(v_actor_name, 'Kitchen Staff'),
    'kitchen',
    format('%s item %s (%s) → %s', v_order.order_number, v_item.product_name, v_item.station_name, p_to_status),
    v_order.channel_label
  );

  return v_item;
end;
$$;

revoke all on function public.transition_order_item_kitchen_status(uuid, text) from public;
grant execute on function public.transition_order_item_kitchen_status(uuid, text) to authenticated;
