# FOODOS — Relational Database Schema (PostgreSQL / Supabase)

All migrations live in [`supabase/migrations/`](../../supabase/migrations/) and are version-controlled via the Supabase CLI workflow.

## 1. Conventions

- **Primary Keys**: `uuid` generated via `gen_random_uuid()`.
- **Financial Values**: `numeric(12,2)` (and `numeric(5,4)` for GST rates); never `float`/`double`.
- **Inventory Quantities**: `numeric(14,3)` to support fractional weights/volumes (`kg`, `g`, `L`, `ml`, `pcs`, `packs`).
- **Timestamps**: UTC `timestamptz` with `trg_*_updated_at` triggers.
- **Soft Deletion**: `deleted_at timestamptz` on core master entities (`businesses`, `branches`, `categories`, `products`, `ingredients`, `suppliers`, `customers`).

## 2. Migration Inventory

| Migration File | Domain Coverage |
| :--- | :--- |
| `20261205000100_init_organizations_rbac.sql` | `profiles`, `businesses`, `branches`, `roles`, `permissions`, `role_permissions`, `business_memberships`, `branch_memberships`, auth triggers & RLS helper functions |
| `20261205000200_menu_catalog_stations.sql` | `kitchen_stations`, `categories`, `products`, `product_variants`, `modifier_groups`, `product_modifiers`, `product_availability` |
| `20261205000300_orders_payments_kds.sql` | `branch_order_sequences`, `orders`, `order_items`, `order_item_modifiers`, `order_status_history`, `payments`, `payment_transactions`, `refunds` |
| `20261205000400_inventory_recipes_procurement.sql` | `ingredients`, `stock_balances`, `stock_movements`, `stock_adjustments`, `recipes`, `recipe_items`, `suppliers`, `purchase_orders`, `purchase_order_items`, `goods_received_notes` |
| `20261205000500_crm_ops_billing_rls_baseline.sql` | `customers`, `customer_visits`, `loyalty_accounts`, `loyalty_transactions`, `notifications`, `activity_logs`, `plans`, `subscriptions`, `entitlements`, `feature_flags`, `webhook_events`, `dashboard_layouts` |
| `20261205000600_rls_policies.sql` | Enables RLS across all 45 public tables + baseline tenant/branch policies |

## 3. Mapping from Phase 1 Domain Types (`src/types/domain.ts`)

- `Business` → `public.businesses`
- `Branch` → `public.branches`
- `Product` → `public.products` (normalized `category_id` FK to `categories`, branch overrides in `product_availability`)
- `ProductVariant` → `public.product_variants`
- `ProductAddon` → `public.product_modifiers` (optionally grouped via `modifier_groups`)
- `Ingredient` (previously branch-coupled in demo) → normalized into business-level `public.ingredients` + branch-level `public.stock_balances` + immutable `public.stock_movements`
- `StockAdjustment` → `public.stock_adjustments` linked 1:1 to `stock_movements.id`
- `Order` / `OrderItem` → `public.orders`, `public.order_items`, `public.order_item_modifiers`, `public.order_status_history`, and `public.payments`
- `ActivityEvent` → `public.activity_logs`
- `NotificationItem` → `public.notifications`
