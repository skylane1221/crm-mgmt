---
name: multi-tenant-security
description: >-
  PostgreSQL Row Level Security (RLS), business/branch isolation, and RBAC rules for FOODOS.
  Use whenever modifying auth, roles, permissions, RLS policies, RPCs, Edge Functions, or secret handling.
---

# Skill: FOODOS Multi-Tenant Security & RLS

## Purpose
Guarantee strict isolation between businesses and branches while enforcing RBAC server-side.

## When to Use
Use whenever modifying authentication, roles, permissions, RLS policies, Edge Functions, or tenant-scoped queries.

## Source Locations
- Auth & RBAC Services: `src/state/AuthContext.tsx`, `src/state/AuthorizationContext.tsx`, `src/services/auth/authorizationService.ts`, `src/components/auth/RequirePermission.tsx`
- RBAC & RLS Migrations: `supabase/migrations/20261205000100_init_organizations_rbac.sql`, `20261205000600_rls_policies.sql`, `20261209000800_rbac_rls_hardening.sql`
- Documentation: `docs/architecture/authorization-model.md`, `docs/security/rls-policy-matrix.md`, `docs/security/security-review.md`

## Security Rules
1. Enforce tenant & branch isolation via PostgreSQL RLS (`is_business_member`, `has_business_admin_role`, `is_branch_member`, `user_has_permission`), never client filtering alone.
2. Feature flags (`feature_flags`) and SaaS entitlements (`entitlements`) are NOT security mechanisms; evaluate RBAC permissions separately.
3. Restrict `service_role` keys solely to Edge Functions / trusted backend runners. Never expose them in `VITE_*` variables.
4. Validate URLs, inputs (Zod), and media storage paths; never trust raw client payloads for roles, prices, or status transitions without server verification.

## Testing Requirements
Every new table or RPC must include cross-business denial tests, cross-branch denial tests, and role-privilege negative tests.
