import { z } from 'zod';
import type {
  BillingCycle,
  BillingEstimate,
  BusinessSubscription,
  EntitlementEvaluation,
  EntitlementKey,
  PlanCode,
  PlanDefinition,
  PlanEntitlement,
  SaasInvoice,
} from '../../types/billing';

export const ENTITLEMENT_KEYS: EntitlementKey[] = [
  'multi_branch',
  'employee_seats',
  'advanced_reporting',
  'advanced_inventory',
  'custom_dashboards',
  'ai_assistant',
  'integrations_webhooks',
  'priority_support',
];

export const ENTITLEMENT_METADATA: Record<
  EntitlementKey,
  { label: string; description: string; minimumPlan: PlanCode }
> = {
  multi_branch: {
    label: 'Multi-Outlet Operations',
    description: 'Create and operate multiple branches under a single legal organization.',
    minimumPlan: 'professional',
  },
  employee_seats: {
    label: 'Employee Seat Capacity',
    description: 'Active and invited team member licenses across outlet RBAC roles.',
    minimumPlan: 'starter',
  },
  advanced_reporting: {
    label: 'Advanced Analytics & Unit Economics',
    description: 'Outlet contribution comparisons, BOM food-cost % and GST export bundles.',
    minimumPlan: 'professional',
  },
  advanced_inventory: {
    label: 'BOM Recipes & Procurement GRN',
    description: 'Bill-of-Materials ingredient deductions, supplier contracts, and PO receiving.',
    minimumPlan: 'professional',
  },
  custom_dashboards: {
    label: 'Configurable Executive Dashboards',
    description: 'Personal and shared Puck-pattern analytics layouts.',
    minimumPlan: 'professional',
  },
  ai_assistant: {
    label: 'AI Business Assistant Quota',
    description: 'RBAC-scoped conversational insights with prepaid monthly credit allowance.',
    minimumPlan: 'professional',
  },
  integrations_webhooks: {
    label: 'Webhooks & Automated Digests',
    description: 'Signature-verified gateway/aggregator webhooks and scheduled operational digests.',
    minimumPlan: 'professional',
  },
  priority_support: {
    label: 'Dedicated SLA & Custom Integrations',
    description: 'Priority onboarding, unlimited locations/seats, and bespoke ERP webhooks.',
    minimumPlan: 'enterprise',
  },
};

export const SAAS_PLAN_CATALOG: PlanDefinition[] = [
  {
    code: 'starter',
    name: 'Starter',
    description:
      'Single-outlet foundation for cafes and boutique kitchens: POS, KDS, menu & stock control.',
    monthlyPriceInr: 1999,
    maxBranches: 1,
    maxEmployees: 10,
    perBranchAddonInr: 799,
    perSeatAddonInr: 149,
    includedAiCredits: 0,
    lagoPlanCode: 'foodos_starter_inr',
    isActive: true,
  },
  {
    code: 'professional',
    name: 'Professional',
    description:
      'Multi-branch growth suite with BOM recipes, procurement, CRM loyalty, analytics, AI assistant & custom views.',
    monthlyPriceInr: 4999,
    maxBranches: 10,
    maxEmployees: 75,
    perBranchAddonInr: 499,
    perSeatAddonInr: 99,
    includedAiCredits: 500,
    lagoPlanCode: 'foodos_pro_inr',
    isActive: true,
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description:
      'Unlimited outlets & seats with multi-location analytics, custom integrations & priority support SLA.',
    monthlyPriceInr: 14999,
    maxBranches: null,
    maxEmployees: null,
    perBranchAddonInr: 0,
    perSeatAddonInr: 0,
    includedAiCredits: 5000,
    lagoPlanCode: 'foodos_enterprise_inr',
    isActive: true,
  },
];

export const SAAS_ENTITLEMENT_MATRIX: PlanEntitlement[] = [
  // Starter
  { planCode: 'starter', featureKey: 'multi_branch', isEnabled: false, limitValue: 1 },
  { planCode: 'starter', featureKey: 'employee_seats', isEnabled: true, limitValue: 10 },
  { planCode: 'starter', featureKey: 'advanced_reporting', isEnabled: false, limitValue: null },
  { planCode: 'starter', featureKey: 'advanced_inventory', isEnabled: false, limitValue: null },
  { planCode: 'starter', featureKey: 'custom_dashboards', isEnabled: false, limitValue: null },
  { planCode: 'starter', featureKey: 'ai_assistant', isEnabled: false, limitValue: 0 },
  { planCode: 'starter', featureKey: 'integrations_webhooks', isEnabled: false, limitValue: null },
  { planCode: 'starter', featureKey: 'priority_support', isEnabled: false, limitValue: null },
  // Professional
  { planCode: 'professional', featureKey: 'multi_branch', isEnabled: true, limitValue: 10 },
  { planCode: 'professional', featureKey: 'employee_seats', isEnabled: true, limitValue: 75 },
  { planCode: 'professional', featureKey: 'advanced_reporting', isEnabled: true, limitValue: null },
  { planCode: 'professional', featureKey: 'advanced_inventory', isEnabled: true, limitValue: null },
  { planCode: 'professional', featureKey: 'custom_dashboards', isEnabled: true, limitValue: null },
  { planCode: 'professional', featureKey: 'ai_assistant', isEnabled: true, limitValue: 500 },
  { planCode: 'professional', featureKey: 'integrations_webhooks', isEnabled: true, limitValue: null },
  { planCode: 'professional', featureKey: 'priority_support', isEnabled: false, limitValue: null },
  // Enterprise
  { planCode: 'enterprise', featureKey: 'multi_branch', isEnabled: true, limitValue: null },
  { planCode: 'enterprise', featureKey: 'employee_seats', isEnabled: true, limitValue: null },
  { planCode: 'enterprise', featureKey: 'advanced_reporting', isEnabled: true, limitValue: null },
  { planCode: 'enterprise', featureKey: 'advanced_inventory', isEnabled: true, limitValue: null },
  { planCode: 'enterprise', featureKey: 'custom_dashboards', isEnabled: true, limitValue: null },
  { planCode: 'enterprise', featureKey: 'ai_assistant', isEnabled: true, limitValue: 5000 },
  { planCode: 'enterprise', featureKey: 'integrations_webhooks', isEnabled: true, limitValue: null },
  { planCode: 'enterprise', featureKey: 'priority_support', isEnabled: true, limitValue: null },
];

export const billingPlanChangeSchema = z.object({
  planCode: z.enum(['starter', 'professional', 'enterprise']),
  billingCycle: z.enum(['monthly', 'annual']),
  billableBranches: z.number().int().min(1).max(1000).optional(),
  billableSeats: z.number().int().min(1).max(10000).optional(),
  externalProvider: z.enum(['manual_sandbox', 'lago']).optional(),
});

export const walletTopUpSchema = z.object({
  credits: z.number().min(1).max(100000),
  reason: z.string().trim().min(3).max(140),
});

function roundInr(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Deterministic subscription pricing estimate matching the PostgreSQL
 * `change_subscription_plan_authorized` calculation (15% annual discount + 18% GST).
 */
export function calculateSubscriptionEstimate(params: {
  plan: PlanDefinition;
  billingCycle: BillingCycle;
  billableBranches: number;
  billableSeats: number;
}): BillingEstimate {
  const { plan, billingCycle } = params;
  const effBranches = Math.max(1, Math.floor(params.billableBranches));
  const effSeats = Math.max(1, Math.floor(params.billableSeats));

  const extraBranches =
    plan.maxBranches === null ? 0 : Math.max(0, effBranches - plan.maxBranches);
  const extraSeats =
    plan.maxEmployees === null ? 0 : Math.max(0, effSeats - plan.maxEmployees);

  const months = billingCycle === 'annual' ? 12 : 1;
  const discountFactor = billingCycle === 'annual' ? 0.85 : 1.0;

  const baseAmountInr = roundInr(plan.monthlyPriceInr * months * discountFactor);
  const branchAddonInr = roundInr(
    extraBranches * plan.perBranchAddonInr * months * discountFactor,
  );
  const seatAddonInr = roundInr(
    extraSeats * plan.perSeatAddonInr * months * discountFactor,
  );

  const subtotalInr = roundInr(baseAmountInr + branchAddonInr + seatAddonInr);
  const taxGstInr = roundInr(subtotalInr * 0.18);
  const totalInr = roundInr(subtotalInr + taxGstInr);

  return {
    planCode: plan.code,
    billingCycle,
    months,
    extraBranches,
    extraSeats,
    baseAmountInr,
    branchAddonInr,
    seatAddonInr,
    subtotalInr,
    taxGstInr,
    totalInr,
    effectiveMonthlyMrrInr: roundInr(subtotalInr / months),
  };
}

/**
 * Centralized entitlement evaluator mirroring PostgreSQL `check_business_entitlement`.
 * Never grants RBAC permissions and must never replace RBAC checks (`ADR-005`).
 */
export function evaluateBusinessEntitlement(params: {
  subscription: BusinessSubscription;
  plans?: PlanDefinition[];
  entitlements?: PlanEntitlement[];
  featureKey: EntitlementKey;
  activeBranches: number;
  allocatedSeats: number;
}): EntitlementEvaluation {
  const plans = params.plans ?? SAAS_PLAN_CATALOG;
  const entitlements = params.entitlements ?? SAAS_ENTITLEMENT_MATRIX;
  const { subscription, featureKey, activeBranches, allocatedSeats } = params;

  const plan =
    plans.find((p) => p.code === subscription.planCode) ?? plans[0];
  const rule = entitlements.find(
    (e) => e.planCode === plan.code && e.featureKey === featureKey,
  );

  if (!rule) {
    return {
      allowed: false,
      reason: `Unknown entitlement key "${featureKey}".`,
      planCode: plan.code,
      subscriptionStatus: subscription.status,
      featureKey,
      isEnabled: false,
      limitValue: null,
      currentUsage: null,
      remaining: null,
      source: 'central_service',
    };
  }

  const currentUsage =
    featureKey === 'multi_branch'
      ? activeBranches
      : featureKey === 'employee_seats'
        ? allocatedSeats
        : null;

  const remaining =
    rule.limitValue !== null && currentUsage !== null
      ? Math.max(0, rule.limitValue - currentUsage)
      : null;

  const subActive =
    subscription.status === 'active' || subscription.status === 'trialing';

  if (!subActive) {
    return {
      allowed: false,
      reason: `Subscription status is ${subscription.status}. Renew billing to restore entitlement.`,
      planCode: plan.code,
      subscriptionStatus: subscription.status,
      featureKey,
      isEnabled: rule.isEnabled,
      limitValue: rule.limitValue,
      currentUsage,
      remaining,
      source: 'central_service',
    };
  }

  if (featureKey === 'multi_branch') {
    if (!rule.isEnabled && activeBranches > 1) {
      return {
        allowed: false,
        reason: `${plan.name} plan includes 1 outlet (${activeBranches} active). Upgrade to Professional for multi-branch operations.`,
        planCode: plan.code,
        subscriptionStatus: subscription.status,
        featureKey,
        isEnabled: rule.isEnabled,
        limitValue: rule.limitValue,
        currentUsage,
        remaining,
        source: 'central_service',
      };
    }
    if (rule.limitValue !== null && activeBranches > rule.limitValue) {
      return {
        allowed: false,
        reason: `Active outlets (${activeBranches}) exceed ${plan.name} included capacity (${rule.limitValue}).`,
        planCode: plan.code,
        subscriptionStatus: subscription.status,
        featureKey,
        isEnabled: rule.isEnabled,
        limitValue: rule.limitValue,
        currentUsage,
        remaining,
        source: 'central_service',
      };
    }
    const allowed = rule.isEnabled || activeBranches <= 1;
    return {
      allowed,
      reason: allowed
        ? `Enabled on ${plan.name} plan (${activeBranches} active outlet${activeBranches === 1 ? '' : 's'}).`
        : 'Multi-branch expansion requires Professional or Enterprise plan.',
      planCode: plan.code,
      subscriptionStatus: subscription.status,
      featureKey,
      isEnabled: rule.isEnabled,
      limitValue: rule.limitValue,
      currentUsage,
      remaining,
      source: 'central_service',
    };
  }

  if (featureKey === 'employee_seats') {
    if (!rule.isEnabled) {
      return {
        allowed: false,
        reason: `Employee seat allocation disabled on ${plan.name} plan.`,
        planCode: plan.code,
        subscriptionStatus: subscription.status,
        featureKey,
        isEnabled: rule.isEnabled,
        limitValue: rule.limitValue,
        currentUsage,
        remaining,
        source: 'central_service',
      };
    }
    if (rule.limitValue !== null && allocatedSeats > rule.limitValue) {
      return {
        allowed: false,
        reason: `Allocated seats (${allocatedSeats}) exceed ${plan.name} limit (${rule.limitValue}).`,
        planCode: plan.code,
        subscriptionStatus: subscription.status,
        featureKey,
        isEnabled: rule.isEnabled,
        limitValue: rule.limitValue,
        currentUsage,
        remaining,
        source: 'central_service',
      };
    }
    return {
      allowed: true,
      reason: `${allocatedSeats} of ${rule.limitValue ?? 'unlimited'} seats allocated.`,
      planCode: plan.code,
      subscriptionStatus: subscription.status,
      featureKey,
      isEnabled: rule.isEnabled,
      limitValue: rule.limitValue,
      currentUsage,
      remaining,
      source: 'central_service',
    };
  }

  return {
    allowed: rule.isEnabled,
    reason: rule.isEnabled
      ? `Included in ${plan.name} plan.`
      : `Requires plan upgrade from ${plan.name} (${ENTITLEMENT_METADATA[featureKey].minimumPlan} or higher).`,
    planCode: plan.code,
    subscriptionStatus: subscription.status,
    featureKey,
    isEnabled: rule.isEnabled,
    limitValue: rule.limitValue,
    currentUsage,
    remaining,
    source: 'central_service',
  };
}

export function computePlatformRevenueMetrics(params: {
  subscriptions: BusinessSubscription[];
  invoices: SaasInvoice[];
  plans?: PlanDefinition[];
}): {
  mrrInr: number;
  arrInr: number;
  collectedRevenueInr: number;
  outstandingRevenueInr: number;
  activeCount: number;
  trialingCount: number;
} {
  const plans = params.plans ?? SAAS_PLAN_CATALOG;
  let mrrInr = 0;
  let activeCount = 0;
  let trialingCount = 0;

  for (const sub of params.subscriptions) {
    if (sub.status === 'active') activeCount += 1;
    if (sub.status === 'trialing') trialingCount += 1;
    if (sub.status !== 'active' && sub.status !== 'trialing') continue;

    const plan = plans.find((p) => p.code === sub.planCode);
    if (!plan) continue;
    const estimate = calculateSubscriptionEstimate({
      plan,
      billingCycle: sub.billingCycle,
      billableBranches: sub.billableBranches,
      billableSeats: sub.billableSeats,
    });
    mrrInr += estimate.effectiveMonthlyMrrInr;
  }

  const collectedRevenueInr = roundInr(
    params.invoices
      .filter((inv) => inv.status === 'paid')
      .reduce((sum, inv) => sum + inv.totalInr, 0),
  );
  const outstandingRevenueInr = roundInr(
    params.invoices
      .filter((inv) => inv.status === 'finalized' || inv.status === 'payment_failed')
      .reduce((sum, inv) => sum + inv.totalInr, 0),
  );

  return {
    mrrInr: roundInr(mrrInr),
    arrInr: roundInr(mrrInr * 12),
    collectedRevenueInr,
    outstandingRevenueInr,
    activeCount,
    trialingCount,
  };
}

/**
 * Generates compliant Lago REST API v1 JSON payloads for external microservice sync
 * (AGPL-3.0 decoupled: zero Lago source code or NPM packages imported).
 */
export function buildLagoCustomerPayload(params: {
  businessId: string;
  businessName: string;
  legalName: string;
  gstin?: string;
}) {
  return {
    customer: {
      external_id: params.businessId,
      name: params.businessName,
      legal_name: params.legalName,
      tax_identification_number: params.gstin || undefined,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    },
  };
}

export function buildLagoSubscriptionPayload(params: {
  businessId: string;
  plan: PlanDefinition;
  billingCycle: BillingCycle;
  externalSubscriptionId?: string;
}) {
  return {
    subscription: {
      external_customer_id: params.businessId,
      external_id: params.externalSubscriptionId ?? `sub_${params.businessId}`,
      plan_code: params.plan.lagoPlanCode,
      billing_time: 'anniversary',
      subscription_at: new Date().toISOString(),
      name: `${params.plan.name} (${params.billingCycle})`,
    },
  };
}

export function buildLagoUsageEventPayload(params: {
  businessId: string;
  transactionId: string;
  metricCode: 'active_branches' | 'employee_seats' | 'ai_assistant_queries';
  value: number;
}) {
  return {
    event: {
      transaction_id: params.transactionId,
      external_subscription_id: `sub_${params.businessId}`,
      code: params.metricCode,
      timestamp: Math.floor(Date.now() / 1000),
      properties: {
        units: params.value,
      },
    },
  };
}
