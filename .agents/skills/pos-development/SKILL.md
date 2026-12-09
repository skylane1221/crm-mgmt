# Skill: FOODOS POS & Transactional Order Workflows

## Purpose
Ensure POS order creation, tax calculation, idempotency, payments, and order lifecycle transitions remain reliable and auditable.

## When to Use
Use when working on `src/features/pos/*`, `src/features/orders/*`, tax helpers in `src/utils/format.ts`, or backend order RPCs.

## Source Locations
- POS UI: `src/features/pos/PosPage.tsx`, `src/features/pos/PosItemModal.tsx`
- Orders UI: `src/features/orders/OrdersPage.tsx`, `src/features/orders/OrderDetailDrawer.tsx`
- Schema: `supabase/migrations/20261205000300_orders_payments_kds.sql`

## Business Rules
- Preserve separate `order_status`, `kitchen_status`, `payment_status`, and `fulfillment_status` states.
- Client calculations (`computeCartTotals`) are display previews only; production checkout must compute prices, GST slabs, discounts, and totals server-side inside a PostgreSQL transaction.
- Always attach an `idempotency_key` per checkout attempt to prevent duplicate orders on retries/double-taps.
- Record every status change in `order_status_history`.

## Common Mistakes to Avoid
- Merging `payment_status` and `kitchen_status` into a single status enum.
- Letting client code write final `total_amount` directly into `public.orders`.
