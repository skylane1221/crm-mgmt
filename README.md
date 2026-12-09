# FOODOS — Restaurant, Cafe & Multi-Outlet Hospitality SaaS

FOODOS is a React, TypeScript, Vite, and Supabase platform for cafes, restaurants, bakeries, QSRs, and multi-outlet food businesses.

## Current Architecture

- **Frontend**: React 19, TypeScript (strict mode), Vite 8, React Router v7, Tailwind CSS v4, Lucide icons, centralized CSS design tokens (`src/styles/theme.css`).
- **Backend Target**: Supabase (PostgreSQL, Auth, Row Level Security, Realtime, Storage, Edge Functions, version-controlled SQL migrations in `supabase/migrations/`).
- **Incremental Status**: See [`docs/implementation/phase-status.md`](docs/implementation/phase-status.md) for current implementation progress across phases.

## Directory Structure

```text
.
├── .agents/skills/          # Project-specific AI engineering skills
├── docs/                    # Architecture, security, testing, and migration docs
├── supabase/
│   ├── config.toml          # Local Supabase project config
│   └── migrations/          # Version-controlled PostgreSQL schema & RLS migrations
├── src/
│   ├── components/          # Reusable UI primitives and SVG charts
│   ├── data/                # Local demo seed data (dev/demo mode only)
│   ├── features/            # Feature modules (dashboard, menu, inventory, orders, pos, kds)
│   ├── layouts/             # AppShell, collapsible SidebarNav, TopBar
│   ├── services/            # Repository abstraction & analytics calculations
│   ├── state/               # Context & application state providers
│   ├── styles/              # Central CSS variable design tokens
│   ├── types/               # Domain & contract TypeScript types
│   └── utils/               # Formatting & deterministic calculation helpers
└── .env.example             # Required public frontend environment variables
```

## Quick Start (Frontend)

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

## Verification Commands

```powershell
npm run typecheck
npm run lint
npm run build
```

## Supabase Migration Workflow

1. Install or run Supabase CLI (`npx supabase --version`).
2. Link or start local stack (`npx supabase start` or `npx supabase link --project-ref <ref>`).
3. Apply migrations cleanly (`npx supabase db push` or `npx supabase migration up`).
4. Never apply undocumented manual schema changes in production; every DDL/RLS/RPC change must live in `supabase/migrations/`.

## Security Rules

- Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` may be exposed in client `.env*` files.
- Never place `service_role` keys, payment gateway secrets, or webhook signing secrets in `VITE_*` variables.
- Every tenant-owned PostgreSQL table enforces Row Level Security (RLS) scoped by `business_id` and `branch_id`.
- Pricing, taxes, totals, order sequencing, and inventory consumption must be validated server-side via PostgreSQL transactions.

## Troubleshooting

- **Port `5173` lock conflict**: Check for another running `vite` process (`Get-NetTCPConnection -LocalPort 5173`) or run `npm run dev -- --port 5174`.
- **Missing environment variables**: Ensure `.env.local` exists (copied from `.env.example`) when running in `VITE_DATA_MODE=supabase`.
- **Stale demo state**: In demo mode, open the top-right user menu and click **Reset Demo Sample Data**.

## Documentation Index

- [System Architecture](docs/architecture/system-architecture.md)
- [Database Schema](docs/architecture/database-schema.md)
- [Authorization Model](docs/architecture/authorization-model.md)
- [Service Layer](docs/architecture/service-layer.md)
- [Realtime Architecture](docs/architecture/realtime-architecture.md)
- [Phase Status](docs/implementation/phase-status.md)
- [Implementation Decisions](docs/implementation/implementation-decisions.md)
- [Migration Guide](docs/implementation/migration-guide.md)
- [Security Review](docs/security/security-review.md)
- [RLS Policy Matrix](docs/security/rls-policy-matrix.md)
- [Test Strategy](docs/testing/test-strategy.md)
- [Test Results](docs/testing/test-results.md)
- [Integration Inventory](docs/integrations/integration-inventory.md)
