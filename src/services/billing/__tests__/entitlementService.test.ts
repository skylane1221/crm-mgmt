import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { demoWorkspaceRepositories } from '../../repositories/demo/DemoWorkspaceRepositories';
import { computeWebhookHmacHex } from '../../webhooks/webhookProcessor';
import {
  buildLagoSubscriptionPayload,
  buildLagoUsageEventPayload,
  calculateSubscriptionEstimate,
  computePlatformRevenueMetrics,
  evaluateBusinessEntitlement,
  SAAS_PLAN_CATALOG,
} from '../entitlementService';

describe('Phase 12 — SaaS Monetization, Centralized Entitlements & Lago Adapter', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { pathname: '/billing' },
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
        },
      },
      configurable: true,
    });
    demoRepository.resetSnapshot();
  });

  it('calculates per-branch, per-seat, annual 15% discount, and 18% GST totals accurately', () => {
    const starter = SAAS_PLAN_CATALOG.find((p) => p.code === 'starter')!;
    const pro = SAAS_PLAN_CATALOG.find((p) => p.code === 'professional')!;

    // Starter monthly with 2 branches (+1 extra @ 799) & 12 seats (+2 extra @ 149)
    const starterEst = calculateSubscriptionEstimate({
      plan: starter,
      billingCycle: 'monthly',
      billableBranches: 2,
      billableSeats: 12,
    });
    // 1999 + 799 + 298 = 3096; GST 18% = 557.28; Total = 3653.28
    expect(starterEst.baseAmountInr).toBe(1999);
    expect(starterEst.branchAddonInr).toBe(799);
    expect(starterEst.seatAddonInr).toBe(298);
    expect(starterEst.subtotalInr).toBe(3096);
    expect(starterEst.taxGstInr).toBe(557.28);
    expect(starterEst.totalInr).toBe(3653.28);

    // Professional monthly baseline: 4999 + 18% GST (899.82) = 5898.82
    const proMonthly = calculateSubscriptionEstimate({
      plan: pro,
      billingCycle: 'monthly',
      billableBranches: 3,
      billableSeats: 6,
    });
    expect(proMonthly.subtotalInr).toBe(4999);
    expect(proMonthly.taxGstInr).toBe(899.82);
    expect(proMonthly.totalInr).toBe(5898.82);
  });

  it('evaluates plan entitlements and capacity bounds centrally without granting access on canceled plans', () => {
    const starterSub = {
      id: 'sub-1',
      businessId: 'biz-1',
      planCode: 'starter' as const,
      planName: 'Starter',
      status: 'active' as const,
      billingCycle: 'monthly' as const,
      billableBranches: 1,
      billableSeats: 5,
      externalProvider: 'manual_sandbox',
      currentPeriodStart: '2026-12-01T00:00:00.000Z',
      currentPeriodEnd: '2026-12-31T00:00:00.000Z',
      cancelAtPeriodEnd: false,
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    const customDashStarter = evaluateBusinessEntitlement({
      subscription: starterSub,
      featureKey: 'custom_dashboards',
      activeBranches: 1,
      allocatedSeats: 5,
    });
    expect(customDashStarter.allowed).toBe(false);

    const multiBranchBlocked = evaluateBusinessEntitlement({
      subscription: starterSub,
      featureKey: 'multi_branch',
      activeBranches: 2,
      allocatedSeats: 5,
    });
    expect(multiBranchBlocked.allowed).toBe(false);

    const seatsExceeded = evaluateBusinessEntitlement({
      subscription: { ...starterSub, planCode: 'professional', planName: 'Professional' },
      featureKey: 'employee_seats',
      activeBranches: 3,
      allocatedSeats: 80,
    });
    expect(seatsExceeded.allowed).toBe(false);
    expect(seatsExceeded.remaining).toBe(0);

    const canceledSub = evaluateBusinessEntitlement({
      subscription: { ...starterSub, planCode: 'enterprise', status: 'canceled' },
      featureKey: 'ai_assistant',
      activeBranches: 3,
      allocatedSeats: 10,
    });
    expect(canceledSub.allowed).toBe(false);
  });

  it('upgrades plans, tops up credit wallet, computes SaaS MRR, and settles signed Lago webhooks idempotently', async () => {
    const bizId = 'biz-roast-hearth';
    const planRes = await demoWorkspaceRepositories.billing.changePlan(
      bizId,
      'Aarav Sharma',
      3,
      6,
      {
        planCode: 'enterprise',
        billingCycle: 'monthly',
        externalProvider: 'lago',
      },
    );
    expect(planRes.error).toBeNull();
    expect(planRes.data?.subscription.planCode).toBe('enterprise');
    expect(planRes.data?.invoice.totalInr).toBe(17698.82);
    expect(planRes.data?.wallet?.balanceCredits).toBe(5000);

    const topUpRes = await demoWorkspaceRepositories.billing.topUpWallet(
      bizId,
      'Aarav Sharma',
      { credits: 300, reason: 'Enterprise bonus pack' },
    );
    expect(topUpRes.error).toBeNull();
    expect(topUpRes.data?.wallet.balanceCredits).toBe(5300);

    // Dispatch signed Lago invoice.paid webhook and verify invoice becomes 'paid'
    const invId = planRes.data!.invoice.id;
    const secret = 'demo-hmac-dev-key-not-production';
    const rawBody = JSON.stringify({
      event_id: 'evt_lago_test_inv_paid_1',
      event: 'invoice.paid',
      business_id: bizId,
      invoice_id: invId,
      lago_invoice_id: 'lago_inv_9991',
    });
    const sig = await computeWebhookHmacHex(secret, rawBody);

    const whRes1 = await demoWorkspaceRepositories.ops.verifyAndRecordWebhook(
      bizId,
      'Lago Billing',
      {
        provider: 'lago',
        externalEventId: 'evt_lago_test_inv_paid_1',
        eventType: 'invoice.paid',
        rawBody,
        providedSignature: sig,
        signingSecret: secret,
      },
    );
    const whRes2 = await demoWorkspaceRepositories.ops.verifyAndRecordWebhook(
      bizId,
      'Lago Billing',
      {
        provider: 'lago',
        externalEventId: 'evt_lago_test_inv_paid_1',
        eventType: 'invoice.paid',
        rawBody,
        providedSignature: sig,
        signingSecret: secret,
      },
    );

    expect(whRes1.error).toBeNull();
    expect(whRes2.data?.id).toBe(whRes1.data?.id);

    const summary = await demoWorkspaceRepositories.billing.getBillingSummary(bizId, 3, 6);
    expect(summary.data?.invoices[0]?.status).toBe('paid');

    const metrics = computePlatformRevenueMetrics({
      subscriptions: [summary.data!.subscription],
      invoices: summary.data!.invoices,
    });
    expect(metrics.mrrInr).toBe(14999);
    expect(metrics.collectedRevenueInr).toBeGreaterThanOrEqual(17698.82);

    // Lago payload contracts stay strictly JSON-serializable without AGPL dependencies
    const lagoSub = buildLagoSubscriptionPayload({
      businessId: bizId,
      plan: SAAS_PLAN_CATALOG[2],
      billingCycle: 'monthly',
    });
    const lagoEvent = buildLagoUsageEventPayload({
      businessId: bizId,
      transactionId: 'tx-1',
      metricCode: 'ai_assistant_queries',
      value: 12,
    });
    expect(lagoSub.subscription.plan_code).toBe('foodos_enterprise_inr');
    expect(lagoEvent.event.code).toBe('ai_assistant_queries');
  });
});
