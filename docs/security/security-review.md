# FOODOS — Security Review

## 1. Current Baseline Risks (Phase 0/1)

- **Authentication**: Currently bypassed in demo mode (`VITE_DATA_MODE=demo`). Production deployment is blocked until Phase 2 Supabase Auth + Phase 3 RLS are live and demo mode is restricted to development/testing.
- **Client-side financial math**: `src/utils/format.ts` computes totals locally for POS UI previews; authoritative totals must come from Phase 5 `create_pos_order` RPC.
- **Media URL handling**: `ProductThumbnail` renders external URLs if entered; Phase 4 must restrict `image_path` to validated `https://` URLs or signed Supabase Storage objects.
- **Direct table updates on `orders`**: Resolved in migration `20261209000800_rbac_rls_hardening.sql` — dropped permissive `orders_update_kds_or_manager` policy and introduced `transition_order_kitchen_status(...)` `SECURITY DEFINER` RPC validating `kds.update` / `orders.cancel` permissions and logging `order_status_history` + `activity_logs`.

## 2. Implemented Protections (Phase 1)

- `.gitignore` updated to ignore `.env`, `.env.*`, and Supabase temp directories while keeping `.env.example` tracked.
- `.env.example` documents only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- `supabase/migrations/20261205000600_rls_policies.sql` enables RLS (`ENABLE ROW LEVEL SECURITY`) across all 45 public tables with default-deny semantics and `SECURITY DEFINER` membership helpers.
- `webhook_events` and `branch_order_sequences` have RLS enabled with zero client `SELECT`/`INSERT`/`UPDATE` policies (accessible solely by `service_role` / `SECURITY DEFINER` functions).

## 3. Pre-Production Security Checklist

- [ ] Enable Supabase Auth email confirmation & password complexity policies.
- [x] Enforce server-side `create_business_with_owner` and `create_business_invitation` / `update_member_access` RPCs (Migrations `0007` & `0008`).
- [x] Lock down `orders` status transitions via audited RPC (`transition_order_kitchen_status`).
- [ ] Run `supabase/tests/rls_isolation_test.sql` against a live linked PostgreSQL/Supabase instance (Vitest unit isolation tests in `authorization.test.ts` pass).
- [ ] Add Zod validation across all frontend forms and Edge Function payloads.
- [ ] Verify webhook HMAC signatures + idempotency keys before processing external events.
- [ ] Confirm zero secrets in Vite bundle (`dist/assets/*.js`) and git history.
