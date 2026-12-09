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
- **Context**: Master Prompt Section 16 requires evaluating Lago (`getlago/lago`) while prohibiting unapproved AGPL-3.0 code contamination and premature live charging before commercial terms finalize.
- **Decision**: Keep FOODOS free of AGPL-3.0 source code and build an isolated PostgreSQL + Edge Function entitlement & billing contract (`plans`, `subscriptions`, `entitlements`, `billing_credit_wallets`, `saas_invoices`, `check_business_entitlement`, and `lago-billing-proxy`). Treat Lago strictly as an optional external billing engine accessed via REST APIs and signed `lago` webhooks once legal/commercial sign-off completes ([lago-licensing-assessment.md](../integrations/lago-licensing-assessment.md)).

## ADR-007: Puck-Compatible Dashboard Layout AST Without Heavyweight Third-Party Editor Bundle
- **Context**: Section 15 asks to evaluate `@measured/puck` for customizable dashboards while Rule 7 forbids unnecessary dependencies and requires keeping FOODOS visual identity (`theme.css` + Tailwind v4) intact.
- **Decision**: Adopt Puck's declarative `{ root, content: Array<{ type, props }> }` component configuration AST stored in `public.dashboard_layouts.layout_json`, paired with strict Zod validation (`dashboardLayoutSchema`) and application-owned trusted React widgets (`RevenueOverview`, `OrderVolume`, `TopProducts`, `LowStockAlerts`, `BranchComparison`, `ProfitTrends`, `KitchenPerformance`, `CustomerMetrics`).
- **Consequences**: Zero external drag-and-drop CSS conflicts with Tailwind v4, React 19 compatibility preserved, zero user-provided JS execution, and all business/financial metrics remain locked in server/analytics calculators.
