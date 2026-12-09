# FOODOS — Realtime Architecture (KDS, POS & Stock Alerts)

## 1. Current Architecture (`Phase 6 Implemented`)

- [`src/services/realtime/kdsRealtimeService.ts`](../../src/services/realtime/kdsRealtimeService.ts) + [`src/state/FoodosContext.tsx`](../../src/state/FoodosContext.tsx) manage branch-scoped live synchronization across both operating modes:
  - **Supabase mode**: subscribes via `postgres_changes` (`INSERT`, `UPDATE`, `DELETE`) on `public.orders`, `public.order_items`, and `public.product_availability` (enabled in [`supabase/migrations/20261209001000_realtime_kds_publication.sql`](../../supabase/migrations/20261209001000_realtime_kds_publication.sql)), gated by PostgreSQL RLS and `branch_id=eq.${branchId}` channel filters.
  - **Demo mode**: pushes snapshots across open browser tabs via `BroadcastChannel('foodos_demo_realtime')` + `window` `storage` events with per-tab echo suppression so `/pos` checkouts appear on `/kds` without manual reload.
- [`src/features/kds/KdsPage.tsx`](../../src/features/kds/KdsPage.tsx) renders live sync state (`Live Realtime`, `Multi-Tab Sync (Demo)`, `Reconnecting...`, `Offline`), manual catch-up `Sync`, urgency counters (`>=10m`, `>=18m`), `JUST IN` arrival badges, independent per-item kitchen status toggles (`transition_order_item_kitchen_status`), and a `Completed / Cancelled` history tab with ticket recall.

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
