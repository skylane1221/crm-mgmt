# FOODOS — Test Results Log

## Current Run History

| Date (IST) | Phase | Scope | Result | Notes |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-05 | Phase 1 Foundation | `npm run typecheck`, `npm run lint`, `npm run build` | **PASS** | Ran cleanly on commit `939aa5f` (`dist/` built in 2.77s, 0 TS/ESLint errors). |
| 2026-12-05 | Phase 1 Foundation | Live browser verification (`http://127.0.0.1:5173/`) | **PASS** | Verified Dashboard KPIs/charts/date filters, `/orders` table & status transitions, `/pos` tablet layout & GST math (`₹450.00 + ₹22.50 = ₹472.50`), and Coming Soon pages. |
| 2026-12-05 | Upgrade Phase 0 | Repository & security audit | **PASS** | Inspected all source/config files on `main`; verified zero uncommitted drift prior to Phase 1 DB/docs scaffolding. |
| 2026-12-05 | Upgrade Phase 1 | `npm run typecheck`, `npm run lint`, `npm run build`, `git check-ignore` | **PASS** | `tsc -b --noEmit` (0 errors), `eslint .` (0 errors), `vite build` (built in `1.01s`), `.env` & `.env.local` ignored while `.env.example` tracked. Live SQL execution (`supabase db push`) pending Supabase project link / Docker in Phase 2. |
| 2026-12-05 | Upgrade Phase 2 | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` | **PASS** | `tsc -b --noEmit` (0 errors), `eslint .` (0 errors), Vitest `3` files / `11` tests passed (`env.test.ts`, `format.test.ts`, `authSchemas.test.ts`), `vite build` succeeded in `2.21s`. |
| 2026-12-05 | Upgrade Phase 2 | Live browser check (`/` & `/auth/*` at `http://127.0.0.1:5173/`) | **PASS** | Verified TopBar auth dropdown, `/auth/sign-in`, `/auth/forgot-password`, `/auth/sign-up?invite=...&email=...` pre-fill, `/auth/reset-password`, and return to Dashboard with zero console/runtime errors (unconfigured Demo Mode path; live Supabase login requires `.env.local` + linked project). |
| 2026-12-09 | Upgrade Phase 3 | `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` | **PASS** | `tsc -b --noEmit` (0 errors), `eslint .` (0 errors), Vitest `4` files / `15` tests passed (`env.test.ts`, `format.test.ts`, `authSchemas.test.ts`, `authorization.test.ts`), `vite build` succeeded in `2.62s`. |
| 2026-12-09 | Upgrade Phase 3 | Live browser RBAC & branch isolation check (`http://127.0.0.1:5173/`) | **PASS** | Verified `/users-permissions` directory, invitation generation & revocation, `Edit Access` modal, Demo Role Simulator (`Cashier / POS` + `Indiranagar Flagship (BLR-01)` narrowing TopBar branch options to 1, gating `/users-permissions` & `/ingredients` with `Access Restricted`, switching `/` to `Operations Workspace`, persisting across hard reload, and restoring `Owner`). Live PostgreSQL `supabase/tests/rls_isolation_test.sql` pending linked Postgres DB. |
