# FOODOS — Database & Environment Migration Guide

## 1. Prerequisites

- Node.js 20+ and npm
- Supabase CLI (`npx supabase --version`)
- Supabase Cloud project or local Docker Desktop + `npx supabase start`

## 2. Environment Configuration

1. Copy `.env.example` to `.env.local`:
   ```powershell
   Copy-Item .env.example .env.local
   ```
2. Populate `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase project API settings.
3. Keep `VITE_DATA_MODE=demo` until Phase 2 Auth & Phase 4 Supabase repositories are wired, or switch to `supabase` once enabled.
4. **Never** add `SUPABASE_SERVICE_ROLE_KEY` to `.env.local` or any `VITE_*` variable.

## 3. Applying Migrations

### Local Supabase Stack
```powershell
npx supabase start
npx supabase migration up
```

### Linked Remote Project
```powershell
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

## 4. Migration Authoring Rules

- Every schema, index, function, trigger, and RLS change must be added as a new timestamped file in `supabase/migrations/`.
- Never edit previously applied production migrations; create forward migrations instead.
- Include explicit rollback notes in migration headers.
- Verify RLS is enabled on every newly created table before committing.

## 5. Backup & Recovery Baseline

- Enable Supabase Point-in-Time Recovery (PITR) or automated daily snapshots before production launch.
- Test restoring a snapshot to a staging branch and verifying `orders`, `payments`, and `stock_movements` consistency prior to go-live.
