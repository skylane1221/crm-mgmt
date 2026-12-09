-- Migration 0015: Phase 11 Customizable Dashboard Layouts (Puck-compatible validated AST)

-- 1. Enforce unique saved layouts per (business_id) shared and per (business_id, user_id) personal
create unique index if not exists uq_dashboard_layouts_business_shared
  on public.dashboard_layouts (business_id)
  where user_id is null;

create unique index if not exists uq_dashboard_layouts_business_user
  on public.dashboard_layouts (business_id, user_id)
  where user_id is not null;

create index if not exists idx_dashboard_layouts_business_updated
  on public.dashboard_layouts (business_id, updated_at desc);

-- 2. Server-side validation helper for stored Puck-compatible layout_json configurations
create or replace function public.validate_dashboard_layout_json(p_layout_json jsonb)
returns boolean
language plpgsql
immutable
as $$
declare
  v_content jsonb;
  v_item jsonb;
  v_type text;
  v_serialized text;
begin
  if p_layout_json is null or jsonb_typeof(p_layout_json) <> 'object' then
    return false;
  end if;

  if not (p_layout_json ? 'content') or jsonb_typeof(p_layout_json->'content') <> 'array' then
    return false;
  end if;

  v_content := p_layout_json->'content';
  if jsonb_array_length(v_content) > 16 then
    return false;
  end if;

  -- Block any unsafe script/XSS fragments anywhere in stored layout configuration
  v_serialized := lower(p_layout_json::text);
  if v_serialized ~ '(<script|javascript:|onerror=|onload=)' then
    return false;
  end if;

  for v_item in select * from jsonb_array_elements(v_content)
  loop
    if jsonb_typeof(v_item) <> 'object' then
      return false;
    end if;
    v_type := coalesce(v_item->>'type', '');
    if v_type not in (
      'RevenueOverview',
      'OrderVolume',
      'TopProducts',
      'LowStockAlerts',
      'BranchComparison',
      'ProfitTrends',
      'KitchenPerformance',
      'CustomerMetrics'
    ) then
      return false;
    end if;
    if jsonb_typeof(coalesce(v_item->'props', '{}'::jsonb)) <> 'object' then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

-- 3. Authorized save & reset RPCs enforcing business.manage for org defaults and analytics.read for personal views
create or replace function public.save_dashboard_layout_authorized(
  p_business_id uuid,
  p_scope text,
  p_name text,
  p_layout_json jsonb
)
returns public.dashboard_layouts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_scope text := lower(trim(coalesce(p_scope, 'user')));
  v_clean_name text := left(coalesce(nullif(trim(p_name), ''), 'Executive Dashboard'), 80);
  v_target_user_id uuid;
  v_row public.dashboard_layouts%rowtype;
  v_actor text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean_scope not in ('user', 'business') then
    raise exception 'Invalid dashboard layout scope: %', p_scope;
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Permission denied: active business membership required';
  end if;

  if v_clean_scope = 'business' then
    if not public.user_has_permission(p_business_id, null, 'business.manage') then
      raise exception 'Permission denied: missing business.manage for shared dashboard layout';
    end if;
    v_target_user_id := null;
  else
    if not public.user_has_permission(p_business_id, null, 'analytics.read') then
      raise exception 'Permission denied: missing analytics.read for personal dashboard layout';
    end if;
    v_target_user_id := v_uid;
  end if;

  if not public.validate_dashboard_layout_json(p_layout_json) then
    raise exception 'Invalid or unsafe dashboard layout configuration';
  end if;

  if v_target_user_id is null then
    insert into public.dashboard_layouts (
      business_id, user_id, name, layout_schema_version, layout_json, updated_by
    ) values (
      p_business_id, null, v_clean_name, 1, p_layout_json, v_uid
    )
    on conflict (business_id) where user_id is null do update
      set name = excluded.name,
          layout_schema_version = 1,
          layout_json = excluded.layout_json,
          updated_by = v_uid,
          updated_at = timezone('utc', now())
    returning * into v_row;
  else
    insert into public.dashboard_layouts (
      business_id, user_id, name, layout_schema_version, layout_json, updated_by
    ) values (
      p_business_id, v_target_user_id, v_clean_name, 1, p_layout_json, v_uid
    )
    on conflict (business_id, user_id) where user_id is not null do update
      set name = excluded.name,
          layout_schema_version = 1,
          layout_json = excluded.layout_json,
          updated_by = v_uid,
          updated_at = timezone('utc', now())
    returning * into v_row;
  end if;

  select coalesce(full_name, email, 'Staff') into v_actor from public.profiles where id = v_uid;

  insert into public.activity_logs (
    business_id, branch_id, actor_user_id, actor_label, category, title, detail
  ) values (
    p_business_id,
    null,
    v_uid,
    coalesce(v_actor, 'Staff'),
    'system',
    format('Updated %s dashboard layout', v_clean_scope),
    format('Layout "%s" saved (%s widget blocks)', v_clean_name, jsonb_array_length(p_layout_json->'content'))
  );

  return v_row;
end;
$$;

grant execute on function public.save_dashboard_layout_authorized(uuid, text, text, jsonb) to authenticated;

create or replace function public.reset_dashboard_layout_authorized(
  p_business_id uuid,
  p_scope text default 'user'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean_scope text := lower(trim(coalesce(p_scope, 'user')));
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if v_clean_scope = 'business' then
    if not public.user_has_permission(p_business_id, null, 'business.manage') then
      raise exception 'Permission denied: missing business.manage';
    end if;
    delete from public.dashboard_layouts
    where business_id = p_business_id and user_id is null;
  else
    if not public.is_business_member(p_business_id) then
      raise exception 'Permission denied: active business membership required';
    end if;
    delete from public.dashboard_layouts
    where business_id = p_business_id and user_id = v_uid;
  end if;

  return true;
end;
$$;

grant execute on function public.reset_dashboard_layout_authorized(uuid, text) to authenticated;
