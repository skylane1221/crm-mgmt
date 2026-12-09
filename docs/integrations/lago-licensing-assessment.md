# FOODOS — Lago SaaS Billing & AGPL-3.0 Licensing Assessment

## 1. Purpose & Decision Summary

Per Master Implementation Prompt Section 16 and `ADR-006`, FOODOS evaluates **Lago** (`https://github.com/getlago/lago`) as an optional subscription, metering, and invoicing engine for multi-tenant SaaS commercialization.

**Outcome**:
- **Zero AGPL-3.0 source code** from `getlago/lago` is copied, forked, statically linked, or bundled inside this proprietary repository.
- FOODOS stores authoritative tenant plans, entitlements, credit wallets, and invoice records natively in Supabase PostgreSQL (`plans`, `subscriptions`, `entitlements`, `billing_credit_wallets`, `billing_wallet_transactions`, `saas_invoices`) behind centralized backend RPCs (`check_business_entitlement`).
- When commercial billing is activated, Lago operates strictly as an **isolated external process** (Lago Cloud or separately hosted Docker service) integrated over documented REST APIs (`supabase/functions/lago-billing-proxy`) and HMAC-SHA256 verified webhooks (`supabase/functions/webhook-ingest?provider=lago`).

---

## 2. AGPL-3.0 Legal & Compliance Constraints

1. **Copyleft Network Trigger (GNU AGPL-3.0 Section 13)**: Modifying or embedding AGPL-3.0 code inside FOODOS application code requires disclosing the combined work's source code under AGPL-3.0 to network users.
2. **Permitted Separation Boundary**:
   - **Prohibited**: Importing Lago Ruby/Rails/React packages or vendoring Lago code into `src/` or `supabase/functions/`.
   - **Permitted (subject to legal sign-off)**: Calling an unmodified, separately deployed Lago instance over standard HTTP REST (`LAGO_API_URL`, `LAGO_API_KEY`) and consuming standard webhook notifications (`invoice.paid`, `subscription.started`, `subscription.terminated`, `wallet.topped_up`) via `webhook-ingest`.
3. **Commercial Activation Gate**: Do not enable live auto-charging or production SaaS invoices until:
   - [ ] Commercial pricing & GST SAC classification (HSN/SAC `998314`) finalized for India/international entities.
   - [ ] Legal counsel reviews AGPL-3.0 vendor isolation / Lago Enterprise vs Stripe Billing vs Razorpay Subscriptions.
   - [ ] Razorpay/Stripe settlement keys configured exclusively in Lago/Edge Function secrets (never `VITE_*`).

---

## 3. Lago Capability Evaluation Matrix

| Capability | Lago Concept | FOODOS Implementation | Multi-Tenant / Security Notes |
| :--- | :--- | :--- | :--- |
| **Subscription Management** | Customers & Subscriptions | `subscriptions` table (`trialing`, `active`, `past_due`, `canceled`) + `change_subscription_plan_authorized` | 14-day default Starter trial on onboarding; only `business.manage` can change plan. |
| **Per-Location Pricing** | Fixed Add-On / Progressive Billable Metric (`active_branches`) | `plans.max_branches` + `plans.per_branch_addon_inr` + `subscriptions.billable_branches` | Counted from non-deleted `public.branches` server-side. |
| **Employee-Seat Pricing** | Count Distinct Active Members (`employee_seats`) | `plans.max_employees` + `plans.per_seat_addon_inr` + `subscriptions.billable_seats` | Counted from `business_memberships` (`active`/`invited`). |
| **Usage-Based Billing** | Metered Events (`ai_query`, `webhook_delivery`) | Mapped via `buildLagoUsageEventPayload` & wallet consumption entries | Enforces idempotent `transaction_id` before metering. |
| **Credit Wallets** | Prepaid Credit Wallets | `billing_credit_wallets` + append-only `billing_wallet_transactions` | Atomic balance update inside `top_up_billing_wallet_authorized` RPC. |
| **Plan Entitlements** | Plan Metadata / Overrides | `entitlements` table + `check_business_entitlement` RPC | Evaluated centrally on backend; never replaces RBAC permissions (`ADR-005`). |
| **Invoice Generation** | Finalized Invoices + Taxes | `saas_invoices` (`base`, `branch_addon`, `seat_addon`, `usage`, `tax_gst_inr` @ 18%, `total_inr`) | Server-calculated GST; linked via `external_invoice_id` when Lago settles. |
| **Payment Integration** | Lago Payment Plugins (Stripe / GoCardless / Razorpay bridge) | Handled externally by gateway; FOODOS receives signed outcome webhooks | No card/secret material ever stored in FOODOS frontend. |
| **Revenue Analytics** | Gross Revenue & MRR Reports | Derived server-side/cleanly from active subscriptions & paid invoices | Distinguishes restaurant POS GMV from SaaS platform MRR. |
| **Webhook Handling** | HMAC-Signed Webhooks (`X-Lago-Signature`) | `webhook-ingest?provider=lago` → `process_verified_webhook_event` | Constant-time HMAC verification + `(provider, external_event_id)` replay guard. |

---

## 4. Plan Catalog (INR Reference Schedule)

| Plan | Code | Base Price (INR/mo) | Included Branches | Included Employee Seats | Extra Outlet / Seat Add-On | AI Credits / mo | Core Entitlements |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Starter** | `starter` | ₹1,999 | 1 | 10 | ₹799 / outlet · ₹149 / seat | 0 | Single-outlet POS, KDS, Core Menu, Basic Stock |
| **Professional** | `professional` | ₹4,999 | 10 | 75 | ₹499 / outlet · ₹99 / seat | 500 | Multi-branch, Recipes/BOM, Procurement, CRM, Custom Dashboards, AI Assistant, Webhooks |
| **Enterprise** | `enterprise` | ₹14,999 | Unlimited | Unlimited | Custom SLA | 5,000 | Unlimited outlets & seats, Priority Support, Custom Integration SLA |
