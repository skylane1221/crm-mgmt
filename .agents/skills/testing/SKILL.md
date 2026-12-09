---
name: testing
description: >-
  Verification checklist for TypeScript checks, ESLint, Vitest unit/service tests, PostgreSQL tests, and E2E QA.
  Use before reporting any phase, migration, or feature update complete.
---

# Skill: FOODOS Testing & Verification Standards

## Purpose
Ensure every phase ships with passing typechecks, linting, production builds, and verified business/security tests.

## When to Use
Use before claiming any task, migration, or feature phase is complete.

## Source Locations
- Test Docs: `docs/testing/test-strategy.md`, `docs/testing/test-results.md`
- Unit & Repository Tests: `src/**/__tests__/*.test.ts`
- SQL RLS & Transactional Tests: `supabase/tests/*.sql`
- Scripts: `package.json` (`typecheck`, `lint`, `test`, `build`)

## Verification Rules
1. Never report tests or checks as passing unless actually executed after the final edit with zero failures.
2. Keep production data isolated from automated test fixtures.
3. Cover unit tests (tax/total/stock/analytics math), integration tests (RLS tenant/branch isolation, idempotent POS RPC, webhook signatures, log redaction), and E2E flows (POS → KDS → Orders → Inventory → Procurement → CRM → Analytics/Ops).
4. Record outcomes in `docs/testing/test-results.md`.
