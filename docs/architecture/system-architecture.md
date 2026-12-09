# FOODOS / CRM Management — System Architecture

## 1. Architectural Principles

FOODOS preserves its existing **React 19 + TypeScript + Vite + Tailwind CSS v4** frontend (`src/`) and integrates **Supabase** as the single primary backend platform (PostgreSQL, Auth, Row Level Security, Realtime, Storage, Edge Functions).

Core separation of concerns:

1. **Presentation Layer (`src/components/`, `src/layouts/`, `src/features/`)**: Pure UI rendering, responsive layouts, accessible controls, centralized CSS design tokens (`src/styles/theme.css`).
2. **Application & State Layer (`src/state/`, feature hooks)**: Query orchestration, optimistic state transitions (only where safe), UI filters (`dateFilter`, `sidebarCollapsed`), and active tenant context (`selectedBusiness`, `selectedBranch`).
3. **Domain Rules & Validation (`src/types/`, `src/utils/`, validation schemas)**: Shared TypeScript contracts, deterministic formatting, input schemas, and explicit separation of `order_status`, `kitchen_status`, `payment_status`, and `fulfillment_status`.
4. **Data Access Layer (`src/services/repositories/`)**: Asynchronous repository interfaces (`interfaces/`) backed by Supabase (`supabase/`) in production and local demo fixtures (`demo/`) strictly for dev/test workflows.
5. **Database & Trusted Server Layer (`supabase/migrations/`, PostgreSQL RPCs, Edge Functions)**: Authoritative pricing, GST tax calculation, idempotent order creation, atomic stock movement ledger, RBAC + Row Level Security, and verified external webhooks.

## 2. High-Level Topology

```text
[React + Vite SPA]
   ├── Supabase Auth (JWT Session, PKCE, Refresh Rotation)
   ├── PostgREST (RLS-enforced tenant/branch reads & safe CRUD)
   ├── PostgreSQL RPCs (ACID POS checkout, stock adjustments, status transitions)
   ├── Supabase Realtime (Branch-scoped KDS tickets & 86 availability)
   ├── Supabase Storage (Private signed URLs for product photos & receipts)
   └── Supabase Edge Functions (Verified webhooks, scheduled jobs, AI proxy)
```

## 3. Non-Negotiable Constraints

- **No framework migration**: Keep Vite + React; do not migrate to Next.js.
- **Single BaaS**: Use Supabase only; do not introduce Nhost.
- **No React Native runtime dependencies** in this web codebase; maintain clean contracts for future mobile clients.
- **No secret leakage**: Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` exist in client builds.
- **No client-trusted financial totals**: POS checkout calculates prices, taxes, discounts, and order numbers inside PostgreSQL transactions.
