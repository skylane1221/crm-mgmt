# Skill: FOODOS External Integrations, Webhooks, AI & Billing

## Purpose
Keep payment gateways, delivery aggregators, AI assistant tools, Puck dashboards, and future billing safe and decoupled.

## When to Use
Use when implementing Edge Functions, webhooks, Assistant UI tools, Puck layouts, or Lago API integrations.

## Source Locations
- Docs: `docs/integrations/integration-inventory.md`
- Schema: `webhook_events`, `feature_flags`, `dashboard_layouts`, `plans`, `subscriptions`, `entitlements`

## Security & Licensing Rules
1. **Webhooks**: Always verify cryptographic signatures, log to `webhook_events`, enforce idempotency on `(provider, external_event_id)`, and support safe retries.
2. **AI Assistant**: Call authenticated Edge Functions only; verify tenant + branch permissions on every tool call; require explicit human confirmation before mutating orders, prices, stock, refunds, or user permissions.
3. **Custom Dashboards (Puck)**: Render only registered React components with DB-validated JSON layouts; never execute user-provided JS.
4. **Lago Licensing**: Lago's core repo is **AGPL-3.0**. Never copy Lago source code into FOODOS proprietary modules; integrate only as a separately deployed service via documented APIs after legal review.
