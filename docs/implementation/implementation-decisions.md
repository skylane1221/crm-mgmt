# FOODOS — Architectural & Implementation Decisions

## ADR-001: Preserve React + Vite Frontend (No Next.js Migration)
- **Context**: Reference projects include SaaSFly and Next Forge (Next.js App Router).
- **Decision**: Keep the existing Vite 8 + React 19 + React Router v7 SPA (`src/`) to avoid rewriting working POS, KDS, Menu, Inventory, Orders, and Dashboard modules.
- **Consequences**: All server-side trust boundaries (auth verification, pricing/GST math, transactional writes, webhook signature verification, AI tool execution) live in **Supabase PostgreSQL RPCs and Edge Functions**.

## ADR-002: Supabase as Single Backend Platform (No Nhost)
- **Decision**: Use Supabase exclusively for PostgreSQL, Auth, Row Level Security, Realtime, Storage, and Edge Functions. Do not introduce Nhost or parallel BaaS stacks.

## ADR-003: Distinct Order, Kitchen, Payment & Fulfillment States
- **Context**: Existing `domain.ts` separates `paymentStatus` from `kitchenStatus`.
- **Decision**: Preserve and extend this separation in `public.orders` (`order_status`, `kitchen_status`, `payment_status`, `fulfillment_status`) plus immutable `order_status_history` and dedicated `payments`/`payment_transactions`/`refunds` tables.

## ADR-004: Normalized Branch-Scoped Inventory & Append-Only Ledger
- **Context**: Phase 1 demo stored `branchId` and `quantity` directly on each `Ingredient`.
- **Decision**: Separate master `ingredients` (business-level SKU/unit) from `stock_balances` (branch-level quantity/reorder threshold) and `stock_movements` (immutable ledger).

## ADR-005: Separate Feature Flags from RBAC Authorization
- **Decision**: `feature_flags` and `entitlements` gate product features/plans only; all data/action security is enforced via RBAC memberships and PostgreSQL RLS.

## ADR-006: Lago Commercialization Subject to AGPL-3.0 Licensing Review
- **Decision**: Do not copy Lago source code into FOODOS proprietary modules. Defer billing integration until SaaS commercial pricing is finalized and legal review confirms whether to deploy Lago as a separate service accessed via documented APIs.
