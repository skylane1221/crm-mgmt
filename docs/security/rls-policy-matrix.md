# FOODOS — Row Level Security (RLS) Policy Matrix

All policies live in [`supabase/migrations/20261205000600_rls_policies.sql`](../../supabase/migrations/20261205000600_rls_policies.sql) and [`supabase/migrations/20261209000800_rbac_rls_hardening.sql`](../../supabase/migrations/20261209000800_rbac_rls_hardening.sql). Default posture: **RLS enabled on every table (`DENY ALL` unless explicitly granted)**.

| Table | `SELECT` | `INSERT` | `UPDATE` | `DELETE` | Isolation Scope |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `profiles` | Self or coworker in same active business | Auth trigger (`handle_new_user`) | Self (`id = auth.uid()`) | None | `auth.uid()` / shared `business_id` |
| `businesses` | Active `business_memberships` | Authenticated (`created_by = auth.uid()`) | `owner` / `admin` | Soft delete only | `business_id` |
| `branches` | `is_branch_member(business_id, id)` | `owner` / `admin` | `owner` / `admin` | `owner` / `admin` (soft delete) | `business_id`, `branch_id` |
| `business_memberships` | Self or `owner` / `admin` | `owner` / `admin` (+ Phase 2 onboarding RPC) | `owner` / `admin` | `owner` / `admin` | `business_id` |
| `branch_memberships` | Self or `owner` / `admin` | `owner` / `admin` | `owner` / `admin` | `owner` / `admin` | `business_id`, `branch_id` |
| `categories`, `products`, `product_variants`, `modifier_groups`, `product_modifiers` | `is_business_member(business_id)` | `owner` / `admin` | `owner` / `admin` | `owner` / `admin` | `business_id` |
| `product_availability` | `is_branch_member` | `menu.write` permission | `menu.write` permission | `menu.write` permission | `business_id`, `branch_id` |
| `orders` | `is_branch_member` | Phase 5 RPC (`pos.operate`) | Blocked for direct clients; use audited `transition_order_kitchen_status` RPC | None (cancel via status) | `business_id`, `branch_id` |
| `order_items`, `order_item_modifiers`, `order_status_history` | `is_branch_member` (via parent order item for modifiers) | Phase 5 RPC | Phase 5/6 RPC | None | `business_id`, `branch_id` |
| `payments`, `refunds` | `is_branch_member` | Phase 5 RPC | Phase 5 RPC | None | `business_id`, `branch_id` |
| `payment_transactions` | `owner` / `admin` | Backend RPC / Webhook Edge Fn | None | None | `business_id` |
| `ingredients`, `recipes`, `recipe_items`, `suppliers`, `customers` | `is_business_member` | `owner` / `admin` | `owner` / `admin` | `owner` / `admin` | `business_id` |
| `stock_balances`, `stock_movements`, `stock_adjustments`, `goods_received_notes` | `is_branch_member` | Phase 4/7 transactional RPC | Phase 4/7 RPC (`stock_balances` only; `movements` immutable) | None | `business_id`, `branch_id` |
| `purchase_orders` | `is_branch_member` | `procurement.manage` | `procurement.manage` | `procurement.manage` | `business_id`, `branch_id` |
| `notifications` | Recipient or branch member | Backend trigger / Edge Fn | Recipient or `owner` / `admin` | None | `business_id`, `branch_id`, `recipient_user_id` |
| `activity_logs` | Branch member or `owner` / `admin` | Backend RPC / trigger | None (immutable) | None | `business_id`, `branch_id` |
| `webhook_events`, `branch_order_sequences` | None (client blocked) | `service_role` / `SECURITY DEFINER` only | `service_role` / `SECURITY DEFINER` only | None | Server-only |
