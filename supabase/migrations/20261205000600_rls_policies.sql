-- Migration 0006: Enable Row Level Security (RLS) & Tenant Isolation Policies
-- Default-deny enabled on every public table; service-role bypasses RLS strictly on trusted backend functions.

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.branches enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.business_memberships enable row level security;
alter table public.branch_memberships enable row level security;
alter table public.kitchen_stations enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.modifier_groups enable row level security;
alter table public.product_modifiers enable row level security;
alter table public.product_availability enable row level security;
alter table public.branch_order_sequences enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_item_modifiers enable row level security;
alter table public.order_status_history enable row level security;
alter table public.payments enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.refunds enable row level security;
alter table public.ingredients enable row level security;
alter table public.stock_balances enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_adjustments enable row level security;
alter table public.recipes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.goods_received_notes enable row level security;
alter table public.customers enable row level security;
alter table public.customer_visits enable row level security;
alter table public.loyalty_accounts enable row level security;
alter table public.loyalty_transactions enable row level security;
alter table public.notifications enable row level security;
alter table public.activity_logs enable row level security;
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.entitlements enable row level security;
alter table public.feature_flags enable row level security;
alter table public.webhook_events enable row level security;
alter table public.dashboard_layouts enable row level security;

-- Identity & RBAC metadata policies
create policy "profiles_select_self_or_coworker"
  on public.profiles for select
  using (
    id = auth.uid()
    or exists (
      select 1
      from public.business_memberships bm_self
      join public.business_memberships bm_other
        on bm_other.business_id = bm_self.business_id
      where bm_self.user_id = auth.uid()
        and bm_self.status = 'active'
        and bm_other.user_id = profiles.id
    )
  );

create policy "profiles_update_self"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "roles_read_authenticated"
  on public.roles for select
  using (auth.uid() is not null);

create policy "permissions_read_authenticated"
  on public.permissions for select
  using (auth.uid() is not null);

create policy "role_permissions_read_authenticated"
  on public.role_permissions for select
  using (auth.uid() is not null);

-- Organization & Membership policies
create policy "businesses_select_member"
  on public.businesses for select
  using (deleted_at is null and public.is_business_member(id));

create policy "businesses_insert_authenticated"
  on public.businesses for insert
  with check (auth.uid() is not null and created_by = auth.uid());

create policy "businesses_update_admin"
  on public.businesses for update
  using (public.has_business_admin_role(id))
  with check (public.has_business_admin_role(id));

create policy "branches_select_branch_member"
  on public.branches for select
  using (deleted_at is null and public.is_branch_member(business_id, id));

create policy "branches_manage_admin"
  on public.branches for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "business_memberships_select_self_or_admin"
  on public.business_memberships for select
  using (user_id = auth.uid() or public.has_business_admin_role(business_id));

create policy "business_memberships_manage_admin"
  on public.business_memberships for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "branch_memberships_select_self_or_admin"
  on public.branch_memberships for select
  using (user_id = auth.uid() or public.has_business_admin_role(business_id));

create policy "branch_memberships_manage_admin"
  on public.branch_memberships for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

-- Menu & Stations policies
create policy "kitchen_stations_select_branch_member"
  on public.kitchen_stations for select
  using (public.is_branch_member(business_id, branch_id));

create policy "kitchen_stations_manage_admin"
  on public.kitchen_stations for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "categories_select_business_member"
  on public.categories for select
  using (deleted_at is null and public.is_business_member(business_id));

create policy "categories_manage_menu_writer"
  on public.categories for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "products_select_business_member"
  on public.products for select
  using (deleted_at is null and public.is_business_member(business_id));

create policy "products_manage_admin"
  on public.products for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "product_variants_select_business_member"
  on public.product_variants for select
  using (public.is_business_member(business_id));

create policy "product_variants_manage_admin"
  on public.product_variants for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "modifier_groups_select_business_member"
  on public.modifier_groups for select
  using (public.is_business_member(business_id));

create policy "modifier_groups_manage_admin"
  on public.modifier_groups for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "product_modifiers_select_business_member"
  on public.product_modifiers for select
  using (public.is_business_member(business_id));

create policy "product_modifiers_manage_admin"
  on public.product_modifiers for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "product_availability_select_branch_member"
  on public.product_availability for select
  using (public.is_branch_member(business_id, branch_id));

create policy "product_availability_write_permitted"
  on public.product_availability for all
  using (public.user_has_permission(business_id, branch_id, 'menu.write'))
  with check (public.user_has_permission(business_id, branch_id, 'menu.write'));

-- Orders, Payments & KDS policies (mutations go via transactional RPCs / verified permissions)
create policy "orders_select_branch_member"
  on public.orders for select
  using (public.is_branch_member(business_id, branch_id));

create policy "orders_update_kds_or_manager"
  on public.orders for update
  using (
    public.user_has_permission(business_id, branch_id, 'kds.update')
    or public.user_has_permission(business_id, branch_id, 'orders.cancel')
  )
  with check (
    public.user_has_permission(business_id, branch_id, 'kds.update')
    or public.user_has_permission(business_id, branch_id, 'orders.cancel')
  );

create policy "order_items_select_branch_member"
  on public.order_items for select
  using (public.is_branch_member(business_id, branch_id));

create policy "order_item_modifiers_select_business_member"
  on public.order_item_modifiers for select
  using (public.is_business_member(business_id));

create policy "order_status_history_select_branch_member"
  on public.order_status_history for select
  using (public.is_branch_member(business_id, branch_id));

create policy "payments_select_branch_member"
  on public.payments for select
  using (public.is_branch_member(business_id, branch_id));

create policy "payment_transactions_select_business_member"
  on public.payment_transactions for select
  using (public.has_business_admin_role(business_id));

create policy "refunds_select_branch_member"
  on public.refunds for select
  using (public.is_branch_member(business_id, branch_id));

-- Inventory, Recipes & Procurement policies
create policy "ingredients_select_business_member"
  on public.ingredients for select
  using (deleted_at is null and public.is_business_member(business_id));

create policy "ingredients_manage_admin"
  on public.ingredients for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "stock_balances_select_branch_member"
  on public.stock_balances for select
  using (public.is_branch_member(business_id, branch_id));

create policy "stock_movements_select_branch_member"
  on public.stock_movements for select
  using (public.is_branch_member(business_id, branch_id));

create policy "stock_adjustments_select_branch_member"
  on public.stock_adjustments for select
  using (public.is_branch_member(business_id, branch_id));

create policy "recipes_select_business_member"
  on public.recipes for select
  using (public.is_business_member(business_id));

create policy "recipes_manage_admin"
  on public.recipes for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "recipe_items_select_business_member"
  on public.recipe_items for select
  using (public.is_business_member(business_id));

create policy "recipe_items_manage_admin"
  on public.recipe_items for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "suppliers_select_business_member"
  on public.suppliers for select
  using (deleted_at is null and public.is_business_member(business_id));

create policy "suppliers_manage_admin"
  on public.suppliers for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "purchase_orders_select_branch_member"
  on public.purchase_orders for select
  using (public.is_branch_member(business_id, branch_id));

create policy "purchase_orders_manage_procurement"
  on public.purchase_orders for all
  using (public.user_has_permission(business_id, branch_id, 'procurement.manage'))
  with check (public.user_has_permission(business_id, branch_id, 'procurement.manage'));

create policy "purchase_order_items_select_business_member"
  on public.purchase_order_items for select
  using (public.is_business_member(business_id));

create policy "grn_select_branch_member"
  on public.goods_received_notes for select
  using (public.is_branch_member(business_id, branch_id));

-- CRM, Notifications, Activity, Plans & Feature Flags
create policy "customers_select_business_member"
  on public.customers for select
  using (deleted_at is null and public.is_business_member(business_id));

create policy "customers_manage_admin"
  on public.customers for all
  using (public.has_business_admin_role(business_id))
  with check (public.has_business_admin_role(business_id));

create policy "customer_visits_select_branch_member"
  on public.customer_visits for select
  using (public.is_branch_member(business_id, branch_id));

create policy "loyalty_accounts_select_business_member"
  on public.loyalty_accounts for select
  using (public.is_business_member(business_id));

create policy "loyalty_transactions_select_business_member"
  on public.loyalty_transactions for select
  using (public.is_business_member(business_id));

create policy "notifications_select_recipient_or_branch"
  on public.notifications for select
  using (
    public.is_business_member(business_id)
    and (
      recipient_user_id is null
      or recipient_user_id = auth.uid()
    )
    and (
      branch_id is null
      or public.is_branch_member(business_id, branch_id)
    )
  );

create policy "notifications_update_own"
  on public.notifications for update
  using (recipient_user_id = auth.uid() or public.has_business_admin_role(business_id))
  with check (recipient_user_id = auth.uid() or public.has_business_admin_role(business_id));

create policy "activity_logs_select_branch_or_admin"
  on public.activity_logs for select
  using (
    public.has_business_admin_role(business_id)
    or (branch_id is not null and public.is_branch_member(business_id, branch_id))
  );

create policy "plans_read_authenticated"
  on public.plans for select
  using (auth.uid() is not null);

create policy "entitlements_read_authenticated"
  on public.entitlements for select
  using (auth.uid() is not null);

create policy "subscriptions_select_business_member"
  on public.subscriptions for select
  using (public.is_business_member(business_id));

create policy "feature_flags_select_scoped"
  on public.feature_flags for select
  using (business_id is null or public.is_business_member(business_id));

create policy "dashboard_layouts_select_own_or_admin"
  on public.dashboard_layouts for select
  using (
    public.is_business_member(business_id)
    and (user_id is null or user_id = auth.uid() or public.has_business_admin_role(business_id))
  );

create policy "dashboard_layouts_write_own_or_admin"
  on public.dashboard_layouts for all
  using (
    public.has_business_admin_role(business_id)
    or (public.is_business_member(business_id) and user_id = auth.uid())
  )
  with check (
    public.has_business_admin_role(business_id)
    or (public.is_business_member(business_id) and user_id = auth.uid())
  );

-- webhook_events and branch_order_sequences remain strictly inaccessible to normal authenticated clients
-- (only service_role / SECURITY DEFINER functions access them).
