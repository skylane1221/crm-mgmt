# Skill: FOODOS CRM & Hospitality ERP Architecture

## Purpose
Keep FOODOS modular, maintainable, and faithful to its existing React + TypeScript + Vite + Supabase architecture.

## When to Use
Use before adding new feature modules, refactoring state/services, or modifying navigation and UI foundations.

## Architecture & Source Locations
- Entry & Routing: `src/App.tsx`, `src/main.tsx`
- Layout Shell: `src/layouts/AppShell.tsx`, `src/layouts/SidebarNav.tsx`, `src/layouts/TopBar.tsx`, `src/layouts/navigationConfig.ts`
- Design Tokens & Shared UI: `src/styles/theme.css`, `src/components/ui/*`, `src/components/charts/*`
- Domain Contracts: `src/types/domain.ts`
- Services & State: `src/services/*`, `src/state/FoodosContext.tsx`

## Conventions & Rules
1. Keep Vite + React (`src/`). Do not migrate to Next.js or introduce React Native dependencies.
2. Separate presentation (`src/features/*`, `src/components/*`), application state, business rules, and data repositories.
3. Preserve centralized CSS variables in `src/styles/theme.css` (`#F5F6F4`, `#FFFFFF`, `#315B45`, `#202923`, `#737B75`, `#E7EBE7`, `#D9A441`).
4. Never place secrets in `VITE_*` variables or silently fall back to fake demo data in production Supabase mode.

## Testing & Verification
Run `npm run typecheck`, `npm run lint`, and `npm run build` after changes, plus feature-specific unit/integration tests.
