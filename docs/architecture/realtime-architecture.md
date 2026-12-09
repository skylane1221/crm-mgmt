# FOODOS — Realtime Architecture (KDS, POS & Stock Alerts)

## 1. Current State vs Target State

- **Current**: [`src/features/kds/KdsPage.tsx`](../../src/features/kds/KdsPage.tsx) reflects POS orders created in the same browser tab via React Context (`FoodosContext`) and updates elapsed timers via a 1-second `setInterval`.
- **Target (Phase 6)**: Cross-device, multi-terminal synchronization powered by **Supabase Realtime (`postgres_changes`)** over authenticated JWT channels.

## 2. Channel Topology

Each operational screen subscribes strictly to its authorized tenant and branch scope:

- `kds-orders:{businessId}:{branchId}`: listens to `INSERT` and `UPDATE` on `public.orders` (`filter: branch_id=eq.${branchId}`) and `public.order_items`.
- `pos-availability:{businessId}:{branchId}`: listens to `public.product_availability` and `public.products` so 86'd items disable immediately across cashier tablets.
- `inventory-alerts:{businessId}:{branchId}`: listens to `public.stock_balances` & `public.notifications`.

## 3. Reliability & Correctness Controls

- **Server-anchored KDS timers**: `created_at` UTC timestamps come from PostgreSQL `now()`, eliminating client clock drift across kitchen screens.
- **Deduplication**: Incoming Realtime payloads merge idempotently by `order.id` and `updated_at` timestamp so duplicate events never duplicate KDS ticket cards.
- **Reconnection catch-up**: On channel `SUBSCRIBED` after `TIMED_OUT` / `CHANNEL_ERROR`, KDS executes an authoritative refetch of active `New`, `Preparing`, and `Ready` tickets.
- **Cleanup**: Every `useEffect` unsubscribes via `supabase.removeChannel(channel)` on unmount or branch change.
- **Authorization**: Supabase Realtime evaluates PostgreSQL RLS policies on the authenticated subscriber token before dispatching any change event.
