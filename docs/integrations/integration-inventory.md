# FOODOS — Integration Inventory

No external APIs or payment providers are integrated in live code yet (`VITE_DATA_MODE=demo`). Planned integrations and their security controls are cataloged below:

| Integration | Phase | Architecture / Mechanism | Security & Licensing Notes |
| :--- | :--- | :--- | :--- |
| **Supabase** (Auth, Postgres, Realtime, Storage, Edge Functions) | P0 (Phase 1–7) | `@supabase/supabase-js` + SQL migrations + RLS | Only `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` in client; `service_role` strictly inside Edge Functions. |
| **Payment Gateways** (Razorpay / Pine Labs / Stripe) | P1 (Phase 5/9) | Edge Function checkout intent + verified webhook endpoint (`webhook_events`) | HMAC signature verification, `idempotency_key`, raw secrets in Supabase Secrets only. |
| **Delivery Aggregators** (Swiggy / Zomato) | P1 (Phase 9) | Verified inbound webhook Edge Function → `orders` | Signature/API-key verification, menu/SKU mapping, replay protection. |
| **Observability** (Sentry / BetterStack) | P1 (Phase 9) | Client error boundary + Edge Function structured logging | Automatic PII/token redaction (`Authorization`, `apikey`, phone/email masking). |
| **Transactional Email / SMS** | P1 (Phase 9) | Supabase Auth SMTP + scheduled/event Edge Functions | Server-side templates; user opt-in consent tracked on `customers`. |
| **Assistant UI** (AI Business Assistant) | P2 (Phase 10) | Controlled chat UI calling authenticated Supabase Edge Functions | Tool-level RBAC + tenant checks; human confirmation gate for mutating actions; LLM keys server-side only. |
| **Puck** (Custom Dashboards) | P2 (Phase 11) | Registered trusted widget components + `dashboard_layouts` table | JSON schema validation; zero arbitrary JS execution; cannot alter business calculations. |
| **Lago** (SaaS Billing & Entitlements) | P2 (Phase 12) | Separate billing service API + `subscriptions` / `entitlements` sync | **AGPL-3.0 Warning**: Do not copy Lago source code into proprietary repo; integrate only over documented APIs after legal review. |
