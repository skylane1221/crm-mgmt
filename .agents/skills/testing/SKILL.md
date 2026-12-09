# Skill: FOODOS Testing & Verification Standards

## Purpose
Ensure every phase ships with passing typechecks, linting, production builds, and verified business/security tests.

## When to Use
Use before claiming any task, migration, or feature phase is complete.

## Source Locations
- Test Docs: `docs/testing/test-strategy.md`, `docs/testing/test-results.md`
- Scripts: `package.json` (`typecheck`, `lint`, `build`)

## Verification Rules
1. Never report tests or checks as passing unless actually executed after the final edit with zero failures.
2. Keep production data isolated from automated test fixtures.
3. Cover unit tests (tax/total/stock math), integration tests (RLS tenant/branch isolation, idempotent POS RPC, webhook signatures), and E2E flows (POS → KDS → Orders → Inventory → Dashboard).
4. Record outcomes in `docs/testing/test-results.md`.
