export type PlanCode = 'starter' | 'professional' | 'enterprise';

export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled';

export type BillingCycle = 'monthly' | 'annual';

export type EntitlementKey =
  | 'multi_branch'
  | 'employee_seats'
  | 'advanced_reporting'
  | 'advanced_inventory'
  | 'custom_dashboards'
  | 'ai_assistant'
  | 'integrations_webhooks'
  | 'priority_support';

export interface PlanEntitlement {
  planCode: PlanCode;
  featureKey: EntitlementKey;
  isEnabled: boolean;
  limitValue: number | null;
}

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  description: string;
  monthlyPriceInr: number;
  maxBranches: number | null;
  maxEmployees: number | null;
  perBranchAddonInr: number;
  perSeatAddonInr: number;
  includedAiCredits: number;
  lagoPlanCode: string;
  isActive: boolean;
}

export interface BusinessSubscription {
  id: string;
  businessId: string;
  planCode: PlanCode;
  planName: string;
  status: SubscriptionStatus;
  billingCycle: BillingCycle;
  billableBranches: number;
  billableSeats: number;
  externalProvider: string;
  externalSubscriptionId?: string;
  externalCustomerId?: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt?: string;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
}

export interface CreditWallet {
  id: string;
  businessId: string;
  balanceCredits: number;
  currencyCode: string;
  externalWalletId?: string;
  autoTopupEnabled: boolean;
  updatedAt: string;
}

export type CreditWalletTxType =
  | 'grant'
  | 'topup'
  | 'usage_debit'
  | 'expiry'
  | 'adjustment';

export interface CreditWalletTransaction {
  id: string;
  businessId: string;
  walletId: string;
  txType: CreditWalletTxType;
  creditsDelta: number;
  referenceId?: string;
  description: string;
  createdAt: string;
}

export type SaasInvoiceStatus =
  | 'draft'
  | 'finalized'
  | 'paid'
  | 'void'
  | 'payment_failed';

export interface SaasInvoice {
  id: string;
  businessId: string;
  subscriptionId?: string;
  invoiceNumber: string;
  externalInvoiceId?: string;
  externalProvider: string;
  periodStart: string;
  periodEnd: string;
  baseAmountInr: number;
  branchAddonInr: number;
  seatAddonInr: number;
  usageAmountInr: number;
  taxGstInr: number;
  totalInr: number;
  status: SaasInvoiceStatus;
  issuedAt: string;
  paidAt?: string;
}

export interface EntitlementEvaluation {
  allowed: boolean;
  reason: string;
  planCode: PlanCode;
  subscriptionStatus: SubscriptionStatus;
  featureKey: EntitlementKey;
  isEnabled: boolean;
  limitValue: number | null;
  currentUsage: number | null;
  remaining: number | null;
  source: 'supabase_rpc' | 'central_service';
}

export interface BillingEstimate {
  planCode: PlanCode;
  billingCycle: BillingCycle;
  months: number;
  extraBranches: number;
  extraSeats: number;
  baseAmountInr: number;
  branchAddonInr: number;
  seatAddonInr: number;
  subtotalInr: number;
  taxGstInr: number;
  totalInr: number;
  effectiveMonthlyMrrInr: number;
}

export interface BusinessBillingSummary {
  plans: PlanDefinition[];
  entitlements: PlanEntitlement[];
  subscription: BusinessSubscription;
  usage: {
    activeBranches: number;
    allocatedSeats: number;
  };
  wallet: CreditWallet | null;
  walletTransactions: CreditWalletTransaction[];
  invoices: SaasInvoice[];
  canManageBilling: boolean;
}
