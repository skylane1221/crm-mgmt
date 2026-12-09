---
name: pos-development
description: >-
  Transactional POS checkout, GST proration, idempotency, receipts, refunds, and order state rules for FOODOS.
  Use when editing POS screens, order management drawers, tax calculators, or backend order RPCs.
---

# Skill: FOODOS POS & Transactional Order Workflows

## Purpose
Ensure POS order creation, tax calculation, idempotency, payments, and order lifecycle transitions remain reliable and auditable.

## When to Use
Use when working on `src/features/pos/*`, `src/features/orders/*`, tax helpers in `src/utils/format.ts`, or backend order RPCs.

## Source Locations
- POS UI: `src/features/pos/PosPage.tsx`, `src/features/pos/PosItemModal.tsx`, `src/features/pos/ReceiptModal.tsx`
- Orders UI: `src/features/orders/OrdersPage.tsx`, `src/features/orders/OrderDetailDrawer.tsx`
- Schema & RPCs: `supabase/migrations/20261205000300_orders_payments_kds.sql`, `20261209000900_pos_transactional_rpcs.sql`

## Business Rules
- Preserve separate `order_status`, `kitchen_status`, `payment_status`, and `fulfillment_status` states.
- Client calculations (`computeCartTotals`) are display previews only; production checkout must compute prices, GST slabs, discounts, and totals server-side inside a PostgreSQL transaction.
- Always attach an `idempotency_key` per checkout attempt to prevent duplicate orders on retries/double-taps.
- Record every status change in `order_status_history`.

## Common Mistakes to Avoid
- Merging `payment_status` and `kitchen_status` into a single status enum.
- Letting client code write final `total_amount` directly into `public.orders`.
