# FOODOS — Testing Strategy

## 1. Test Pyramid

1. **Static & Type Safety (Every Change)**
   - `npm run typecheck` (`tsc -b --noEmit`)
   - `npm run lint` (`eslint .`)
   - `npm run build` (`tsc -b && vite build`)

2. **Unit Tests (Vitest — introduced in Phase 2/4)**
   - Currency & GST slab rounding helpers (`computeCartTotals`, `getTaxRate`)
   - Inventory status classification (`in_stock`, `low_stock`, `out_of_stock`)
   - Discount, refund, and margin formulas
   - Zod input schemas and RBAC UI permission helpers

3. **Database & Integration Tests (Phase 3–7)**
   - Cross-business isolation: User A in Business 1 denied read/write on Business 2 rows.
   - Cross-branch isolation: Cashier assigned to `BLR-01` denied access to `BLR-02` orders/stock.
   - Idempotent `create_pos_order` RPC: duplicate `idempotency_key` returns original order without double-charging or double-deducting inventory.
   - Stock ledger atomicity: concurrent adjustments & recipe consumption prevent negative stock when `negative_stock_allowed = false`.
   - Webhook verification: invalid signatures rejected; duplicate `external_event_id` safely ignored.

4. **End-to-End Tests (Playwright)**
   - Full lifecycle: Sign in → Select Branch → Create POS Order → Verify KDS Realtime appearance → Transition `New → Preparing → Ready → Completed` → Verify Inventory consumption & Analytics refresh → Unauthorized role denial checks.
