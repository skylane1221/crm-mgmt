---
name: integrations
description: >-
  Rules for webhooks, observability relays, Edge Functions, AI assistant tools, Puck dashboards, and Lago billing.
  Use when implementing webhook verification, background digest jobs, AI tools, custom dashboards, or SaaS billing.
---

# Skill: FOODOS External Integrations, Observability, Webhooks, AI & Billing

## Purpose
Keep payment gateways, delivery aggregators, telemetry, AI assistant tools, Puck dashboards, and future billing safe and decoupled.

## When to Use
Use when implementing Edge Functions, webhooks, observability logging, Assistant UI tools, Puck layouts, or Lago API integrations.

## Source Locations
- Observability & Health: `src/services/observability/logger.ts`, `src/services/observability/healthCheckService.ts`, `src/components/observability/ErrorBoundary.tsx`
- Webhooks & Flags: `src/services/webhooks/webhookProcessor.ts`, `src/services/featureFlags/featureFlagService.ts`, `src/features/admin/IntegrationsPage.tsx`
- Edge Functions: `supabase/functions/webhook-ingest`, `supabase/functions/scheduled-ops-digest`, `supabase/functions/health`
- Docs & Schema: `docs/integrations/integration-inventory.md`, `webhook_events`, `scheduled_job_runs`, `feature_flags`, `dashboard_layouts`, `plans`, `subscriptions`, `entitlements`

## Security & Licensing Rules
1. **Webhooks**: Always verify cryptographic signatures, log to `webhook_events`, enforce idempotency on `(provider, external_event_id)`, and support safe retries.
2. **AI Assistant**: Call authenticated Edge Functions only; verify tenant + branch permissions on every tool call; require explicit human confirmation before mutating orders, prices, stock, refunds, or user permissions.
3. **Custom Dashboards (Puck)**: Render only registered React components with DB-validated JSON layouts; never execute user-provided JS.
4. **Lago Licensing**: Lago's core repo is **AGPL-3.0**. Never copy Lago source code into FOODOS proprietary modules; integrate only as a separately deployed service via documented APIs after legal review.
