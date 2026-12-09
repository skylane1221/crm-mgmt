---
name: supabase-database
description: >-
  PostgreSQL schema design, migrations, numeric/UUID conventions, RLS enforcement, and RPC workflows for FOODOS.
  Use whenever adding or editing migrations, database tables, indexes, constraints, or SECURITY DEFINER RPCs.
---

# Skill: FOODOS Supabase Database & Migrations

## Purpose
Maintain strict relational integrity, financial precision, and reproducible schema evolution across PostgreSQL/Supabase.

## When to Use
Use whenever creating or modifying database tables, indexes, constraints, triggers, PostgreSQL RPCs, or migrations.

## Source Locations
- Config: `supabase/config.toml`
- Migrations: `supabase/migrations/20261205000100_*` through `20261209001300_*`
- SQL Verification Tests: `supabase/tests/*.sql`
- Reference Docs: `docs/architecture/database-schema.md`, `docs/implementation/migration-guide.md`

## Rules & Conventions
- Use `uuid` primary keys (`gen_random_uuid()`), `numeric(12,2)` for money, `numeric(14,3)` for stock, and UTC `timestamptz` timestamps.
- Always index `business_id` and `branch_id` columns and enforce foreign key constraints.
- Never edit an already-applied migration; create a new forward timestamped migration file.
- Every newly created table must enable RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`) and define explicit scoped policies.
- Never introduce Nhost or a secondary database engine alongside Supabase.

## Common Mistakes to Avoid
- Using `float`/`double` for currency or tax calculations.
- Relying on `UNIQUE (product_id, variant_id)` when `variant_id` can be `NULL` (use partial unique indexes instead).
- Creating client-generated sequential order numbers instead of server-locked `branch_order_sequences`.
