# FOODOS — Application Service Layer Blueprint

## 1. Current State (Phase 0/1)

Currently, [`src/services/demoRepository.ts`](../../src/services/demoRepository.ts) persists a synchronous `PersistedDemoSnapshot` to `localStorage`, and [`src/state/FoodosContext.tsx`](../../src/state/FoodosContext.tsx) owns business selection, branch selection, products CRUD, inventory adjustments, orders, notifications, and UI preferences.

## 2. Target Service Structure (Phase 4)

```text
src/
  lib/
    supabase.ts                  # Typed Supabase client (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY)
    env.ts                       # Runtime env validation & mode flag ('supabase' | 'demo')
  services/
    auth/
      authService.ts             # Sign-in, sign-up, password recovery, session listener
    repositories/
      interfaces/                # Async contracts: IBusinessRepo, IMenuRepo, IOrderRepo, IInventoryRepo
      supabase/                  # Production Supabase + PostgreSQL RPC implementations
      demo/                      # Refactored async wrapper around demoRepository for dev/test only
    analytics/
      analyticsService.ts        # Server RPC queries (replaces synthetic baselines in production)
    notifications/
      notificationService.ts     # Persistent operational alerts
    observability/
      logger.ts                  # Structured logging with PII/token redaction
      featureFlags.ts            # Business-scoped feature flag reader
```

## 3. Contract Rules

- Every repository method returns an explicit typed result/promise supporting **loading**, **error**, **empty**, **pagination**, **filtering**, and **retry**.
- In `VITE_DATA_MODE=supabase`, backend errors surface cleanly to the UI and observability logger — **never** silently falling back to demo seed fixtures.
- Financial calculations in `src/utils/format.ts` remain preview helpers for POS UI display; authoritative order totals are returned by the server RPC (`create_pos_order`).
