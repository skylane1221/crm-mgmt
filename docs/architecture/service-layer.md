# FOODOS — Application Service Layer Blueprint

## 1. Implemented State (Phase 4)

- [`src/services/repositories/interfaces/IWorkspaceRepositories.ts`](../../src/services/repositories/interfaces/IWorkspaceRepositories.ts) and [`types.ts`](../../src/services/repositories/interfaces/types.ts) define asynchronous typed contracts (`ServiceResult<T>`, `PaginatedResult<T>`, `ServiceError`, `retryable`).
- [`src/services/repositories/demo/DemoWorkspaceRepositories.ts`](../../src/services/repositories/demo/DemoWorkspaceRepositories.ts) wraps [`demoRepository.ts`](../../src/services/demoRepository.ts) for local development/testing.
- [`src/services/repositories/supabase/SupabaseWorkspaceRepositories.ts`](../../src/services/repositories/supabase/SupabaseWorkspaceRepositories.ts) implements PostgREST reads with retry (`retry.ts`) and error mapping without ever falling back to demo fixtures.
- [`src/services/validation/schemas.ts`](../../src/services/validation/schemas.ts) validates product, ingredient, stock adjustment, and POS order payloads via Zod.
- [`src/state/FoodosContext.tsx`](../../src/state/FoodosContext.tsx) acts purely as a reactive workspace store over `getWorkspaceRepositories(authMode)` with `dataStatus` (`loading | ready | error`), `dataError`, `mutationError`, and `refreshWorkspace()`.

## 2. Service Structure (Phase 4+ Blueprint)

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
