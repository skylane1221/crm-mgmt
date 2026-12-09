import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Coins,
  FileText,
  Layers,
  Lock,
  PlusCircle,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import {
  buildLagoCustomerPayload,
  buildLagoSubscriptionPayload,
  buildLagoUsageEventPayload,
  calculateSubscriptionEstimate,
  computePlatformRevenueMetrics,
  ENTITLEMENT_KEYS,
  ENTITLEMENT_METADATA,
  SAAS_PLAN_CATALOG,
} from '../../services/billing/entitlementService';
import { computeWebhookHmacHex } from '../../services/webhooks/webhookProcessor';
import type {
  BillingCycle,
  EntitlementEvaluation,
  EntitlementKey,
  PlanDefinition,
  SaasInvoice,
} from '../../types/billing';
import { formatDateTimeShort, formatINR } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';

type BillingTab = 'plans' | 'entitlements' | 'wallet' | 'invoices';

const SUB_STATUS_TONE: Record<string, BadgeTone> = {
  active: 'success',
  trialing: 'info',
  past_due: 'warning',
  canceled: 'danger',
};

const INV_STATUS_TONE: Record<SaasInvoice['status'], BadgeTone> = {
  paid: 'success',
  finalized: 'warning',
  draft: 'neutral',
  void: 'neutral',
  payment_failed: 'danger',
};

function createDemoLagoEventId(): string {
  return `evt_lago_paid_${Date.now().toString().slice(-6)}`;
}

export function BillingPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    billingSummary,
    evaluateEntitlement,
    checkEntitlementServer,
    changeSubscriptionPlan,
    topUpBillingWallet,
    simulateWebhookDelivery,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const canManageBusiness = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'business.manage',
  );

  const [activeTab, setActiveTab] = useState<BillingTab>('plans');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    () => billingSummary?.subscription.billingCycle ?? 'monthly',
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Plan switch modal state
  const [switchingPlan, setSwitchingPlan] = useState<PlanDefinition | null>(null);
  const [billableBranchesInput, setBillableBranchesInput] = useState<number>(
    () => billingSummary?.usage.activeBranches ?? 1,
  );
  const [billableSeatsInput, setBillableSeatsInput] = useState<number>(
    () => billingSummary?.usage.allocatedSeats ?? 1,
  );
  const [externalProvider, setExternalProvider] = useState<'manual_sandbox' | 'lago'>(
    'manual_sandbox',
  );
  const [submittingPlan, setSubmittingPlan] = useState(false);

  // Wallet top-up state
  const [topUpCredits, setTopUpCredits] = useState<number>(250);
  const [topUpReason, setTopUpReason] = useState('Prepaid AI & automation pack');
  const [submittingTopUp, setSubmittingTopUp] = useState(false);

  // Server entitlement RPC tester
  const [checkingKey, setCheckingKey] = useState<EntitlementKey | null>(null);
  const [rpcResult, setRpcResult] = useState<EntitlementEvaluation | null>(null);

  // Invoice modal & Lago simulation
  const [inspectInvoice, setInspectInvoice] = useState<SaasInvoice | null>(null);
  const [simulatingLago, setSimulatingLago] = useState(false);

  const plans = useMemo(
    () => billingSummary?.plans ?? SAAS_PLAN_CATALOG,
    [billingSummary?.plans],
  );
  const sub = billingSummary?.subscription;
  const activeBranches = billingSummary?.usage.activeBranches ?? 1;
  const allocatedSeats = billingSummary?.usage.allocatedSeats ?? 1;
  const wallet = billingSummary?.wallet;
  const walletTransactions = useMemo(
    () => billingSummary?.walletTransactions ?? [],
    [billingSummary?.walletTransactions],
  );
  const invoices = useMemo(
    () => billingSummary?.invoices ?? [],
    [billingSummary?.invoices],
  );

  const revenueMetrics = useMemo(
    () =>
      computePlatformRevenueMetrics({
        subscriptions: sub ? [sub] : [],
        invoices,
        plans,
      }),
    [invoices, plans, sub],
  );

  const modalEstimate = useMemo(() => {
    if (!switchingPlan) return null;
    return calculateSubscriptionEstimate({
      plan: switchingPlan,
      billingCycle,
      billableBranches: billableBranchesInput,
      billableSeats: billableSeatsInput,
    });
  }, [billableBranchesInput, billableSeatsInput, billingCycle, switchingPlan]);

  const currentPlanObj = useMemo(
    () => plans.find((p) => p.code === (sub?.planCode ?? 'starter')) ?? plans[0],
    [plans, sub?.planCode],
  );

  const lagoPreviewPayloads = useMemo(() => {
    const custPayload = buildLagoCustomerPayload({
      businessId: selectedBusiness.id,
      businessName: selectedBusiness.name,
      legalName: selectedBusiness.legalName,
      gstin: selectedBusiness.gstin,
    });
    const subPayload = buildLagoSubscriptionPayload({
      businessId: selectedBusiness.id,
      plan: currentPlanObj,
      billingCycle: sub?.billingCycle ?? billingCycle,
      externalSubscriptionId: sub?.externalSubscriptionId,
    });
    const usagePayload = buildLagoUsageEventPayload({
      businessId: selectedBusiness.id,
      transactionId: `mtr_${selectedBusiness.id}_branches`,
      metricCode: 'active_branches',
      value: activeBranches,
    });
    return { custPayload, subPayload, usagePayload };
  }, [
    activeBranches,
    billingCycle,
    currentPlanObj,
    selectedBusiness.gstin,
    selectedBusiness.id,
    selectedBusiness.legalName,
    selectedBusiness.name,
    sub?.billingCycle,
    sub?.externalSubscriptionId,
  ]);

  const openSwitchModal = (plan: PlanDefinition) => {
    setErrorMsg(null);
    setBillableBranchesInput(Math.max(activeBranches, sub?.billableBranches ?? 1));
    setBillableSeatsInput(Math.max(allocatedSeats, sub?.billableSeats ?? 1));
    setExternalProvider(
      sub?.externalProvider === 'lago' ? 'lago' : 'manual_sandbox',
    );
    setSwitchingPlan(plan);
  };

  const handleConfirmPlanChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!switchingPlan) return;
    setErrorMsg(null);
    setSubmittingPlan(true);

    const res = await changeSubscriptionPlan({
      planCode: switchingPlan.code,
      billingCycle,
      billableBranches: billableBranchesInput,
      billableSeats: billableSeatsInput,
      externalProvider,
    });

    setSubmittingPlan(false);
    if (res.error || !res.data) {
      setErrorMsg(res.error?.message ?? 'Unable to update subscription plan.');
      return;
    }

    setFeedback(
      `Subscription updated to ${switchingPlan.name} (${billingCycle}). Generated GST invoice ${res.data.invoice.invoiceNumber} (${formatINR(res.data.invoice.totalInr, true)}).`,
    );
    setSwitchingPlan(null);
  };

  const handleTopUpWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmittingTopUp(true);
    const res = await topUpBillingWallet({
      credits: topUpCredits,
      reason: topUpReason,
    });
    setSubmittingTopUp(false);
    if (res.error || !res.data) {
      setErrorMsg(res.error?.message ?? 'Credit wallet top-up failed.');
      return;
    }
    setFeedback(
      `Added ${res.data.transaction.creditsDelta} credits. Updated wallet balance: ${res.data.wallet.balanceCredits} credits.`,
    );
  };

  const handleVerifyEntitlementRpc = async (key: EntitlementKey) => {
    setErrorMsg(null);
    setCheckingKey(key);
    const res = await checkEntitlementServer(key);
    setCheckingKey(null);
    if (res.error || !res.data) {
      setErrorMsg(res.error?.message ?? 'Entitlement verification failed.');
      return;
    }
    setRpcResult(res.data);
  };

  const handleSimulateLagoPaidWebhook = async (inv: SaasInvoice) => {
    setErrorMsg(null);
    setSimulatingLago(true);
    const secret = 'demo-hmac-dev-key-not-production';
    const extId = createDemoLagoEventId();
    const rawBody = JSON.stringify({
      event_id: extId,
      event: 'invoice.paid',
      business_id: selectedBusiness.id,
      invoice_id: inv.id,
      lago_invoice_id: inv.externalInvoiceId ?? `lago_${inv.invoiceNumber}`,
    });
    const sig = await computeWebhookHmacHex(secret, rawBody);
    const res = await simulateWebhookDelivery({
      provider: 'lago',
      externalEventId: extId,
      eventType: 'invoice.paid',
      rawBody,
      providedSignature: sig,
      signingSecret: secret,
    });
    setSimulatingLago(false);

    if (res.error) {
      setErrorMsg(res.error.message);
      return;
    }
    setFeedback(
      `Processed signed Lago webhook (${extId}). Invoice ${inv.invoiceNumber} settled.`,
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="SaaS Billing, Plans & Entitlements"
        subtitle={`${selectedBusiness.name} · Centralized plan quotas, credit wallets, GST invoicing & AGPL-decoupled Lago adapter`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Billing RPCs · Commercial Sandbox'
            : 'Demo Commercial Sandbox · AGPL-3.0 Decoupled'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/integrations">
              <Button variant="secondary" size="sm">
                Webhooks &amp; Flags
              </Button>
            </Link>
            <Link to="/users-permissions">
              <Button variant="secondary" size="sm">
                Seats &amp; RBAC
              </Button>
            </Link>
          </div>
        }
      />

      {/* Licensing & Commercialization Guard Notice */}
      <Card className="p-3.5 border-[var(--color-info-border)] bg-[var(--color-info-soft)]">
        <div className="flex items-start gap-2.5 text-xs">
          <ShieldCheck className="h-4 w-4 text-[var(--color-info)] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-[var(--color-text)]">
              Lago Evaluation &amp; AGPL-3.0 Isolation Boundary (ADR-006)
            </div>
            <p className="text-[11px] text-[var(--color-text-subtle)] leading-relaxed">
              No AGPL-3.0 source code from <code className="font-mono">getlago/lago</code> is bundled in FOODOS.
              Authoritative plans, seat/branch limits, wallets, and 18% GST invoice math live inside Supabase PostgreSQL
              and centralized service helpers. External Lago Cloud / self-hosted instances connect exclusively via{' '}
              <code className="font-mono">supabase/functions/lago-billing-proxy</code> and signed{' '}
              <code className="font-mono">webhook-ingest?provider=lago</code> after commercial/legal sign-off.
            </p>
          </div>
        </div>
      </Card>

      {feedback && (
        <Card className="p-3 border-[var(--color-success-border)] bg-[var(--color-success-soft)] text-xs text-[var(--color-success)] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            className="text-[11px] underline cursor-pointer"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </Card>
      )}

      {errorMsg && (
        <Card className="p-3 border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] text-xs text-[var(--color-danger)] flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </Card>
      )}

      {/* Top Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Active Subscription</div>
          <div className="mt-1.5 flex items-center gap-2">
            <span className="text-[20px] font-semibold text-[var(--color-text)]">
              {sub?.planName ?? 'Starter'}
            </span>
            <Badge tone={SUB_STATUS_TONE[sub?.status ?? 'trialing']} dot>
              {sub?.status ?? 'trialing'}
            </Badge>
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Cycle: <span className="capitalize">{sub?.billingCycle ?? 'monthly'}</span> · Provider:{' '}
            <code className="font-mono">{sub?.externalProvider ?? 'manual_sandbox'}</code>
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">SaaS Recurring Rate (MRR / ARR)</div>
          <div className="text-[20px] font-semibold text-[var(--color-primary)] mt-1 tabular-nums">
            {formatINR(revenueMetrics.mrrInr)} / mo
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1 tabular-nums">
            ARR: {formatINR(revenueMetrics.arrInr)} · Collected: {formatINR(revenueMetrics.collectedRevenueInr, true)}
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Outlets &amp; Employee Seats</div>
          <div className="text-[20px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {activeBranches} / {currentPlanObj.maxBranches ?? '∞'} outlets
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1 tabular-nums">
            {allocatedSeats} / {currentPlanObj.maxEmployees ?? '∞'} team seats allocated
          </div>
        </Card>

        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Prepaid Credit Wallet</div>
          <div className="text-[20px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {wallet?.balanceCredits ?? 0} credits
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1 tabular-nums">
            Includes {currentPlanObj.includedAiCredits} AI credits/mo · Currency INR
          </div>
        </Card>
      </div>

      {/* Section Tabs */}
      <Card className="p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'plans', label: 'Plans & Pricing', icon: Layers },
              { id: 'entitlements', label: 'Centralized Entitlements', icon: Lock },
              { id: 'wallet', label: 'Credit Wallet & Metering', icon: Coins },
              { id: 'invoices', label: 'Invoices & Lago Sync', icon: FileText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'text-[var(--color-text-subtle)] hover:bg-[var(--color-surface-subtle)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'plans' && (
          <div className="inline-flex items-center rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-2.5 py-1 rounded-[5px] cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-[var(--color-surface)] font-semibold text-[var(--color-text)] shadow-xs'
                  : 'text-[var(--color-text-muted)]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-2.5 py-1 rounded-[5px] cursor-pointer ${
                billingCycle === 'annual'
                  ? 'bg-[var(--color-surface)] font-semibold text-[var(--color-primary)] shadow-xs'
                  : 'text-[var(--color-text-muted)]'
              }`}
            >
              Annual (-15%)
            </button>
          </div>
        )}
      </Card>

      {/* TAB 1: Plan Tier Comparison */}
      {activeTab === 'plans' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {plans.map((plan) => {
            const isCurrent = sub?.planCode === plan.code;
            const preview = calculateSubscriptionEstimate({
              plan,
              billingCycle,
              billableBranches: activeBranches,
              billableSeats: allocatedSeats,
            });
            return (
              <Card
                key={plan.code}
                className={`p-5 flex flex-col justify-between ${
                  isCurrent
                    ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary-border)]'
                    : ''
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-[var(--color-text)]">
                      {plan.name}
                    </h2>
                    {isCurrent && <Badge tone="primary">Current Plan</Badge>}
                  </div>

                  <p className="text-xs text-[var(--color-text-subtle)] leading-relaxed">
                    {plan.description}
                  </p>

                  <div className="pt-1">
                    <div className="text-[24px] font-semibold text-[var(--color-text)] tabular-nums">
                      {formatINR(preview.effectiveMonthlyMrrInr)}
                      <span className="text-xs font-normal text-[var(--color-text-muted)]">
                        {' '}
                        / month (excl. 18% GST)
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 tabular-nums">
                      Cycle Total w/ GST: {formatINR(preview.totalInr, true)} ({billingCycle})
                    </div>
                  </div>

                  <div className="border-t border-[var(--color-border)] pt-3 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">Included Outlets</span>
                      <span className="font-medium tabular-nums">
                        {plan.maxBranches === null ? 'Unlimited' : plan.maxBranches}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">Included Seats</span>
                      <span className="font-medium tabular-nums">
                        {plan.maxEmployees === null ? 'Unlimited' : plan.maxEmployees}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">Extra Outlet / Seat</span>
                      <span className="font-medium tabular-nums">
                        {plan.perBranchAddonInr === 0
                          ? 'Custom SLA'
                          : `${formatINR(plan.perBranchAddonInr)} / ${formatINR(plan.perSeatAddonInr)}`}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">AI Credits Included</span>
                      <span className="font-medium tabular-nums">
                        {plan.includedAiCredits} / mo
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--color-text-muted)]">Lago Plan Code</span>
                      <code className="font-mono text-[11px] text-[var(--color-text-subtle)]">
                        {plan.lagoPlanCode}
                      </code>
                    </div>
                  </div>
                </div>

                <div className="pt-4 mt-4 border-t border-[var(--color-border)]">
                  <Button
                    variant={isCurrent ? 'secondary' : 'primary'}
                    className="w-full justify-center"
                    disabled={!canManageBusiness}
                    onClick={() => openSwitchModal(plan)}
                  >
                    {isCurrent ? 'Update Cycle / Seats' : `Switch to ${plan.name}`}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* TAB 2: Centralized Entitlements Matrix */}
      {activeTab === 'entitlements' && (
        <div className="space-y-4">
          {rpcResult && (
            <Card className="p-3.5 border-[var(--color-primary-border)] bg-[var(--color-primary-soft)]/50 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-[var(--color-text)]">
                  Centralized Check Result ({rpcResult.source}):
                </span>{' '}
                <code className="font-mono">{rpcResult.featureKey}</code> →{' '}
                <Badge tone={rpcResult.allowed ? 'success' : 'warning'}>
                  {rpcResult.allowed ? 'ALLOWED' : 'DENIED'}
                </Badge>{' '}
                <span className="text-[var(--color-text-subtle)] ml-1">{rpcResult.reason}</span>
              </div>
              <button
                type="button"
                className="text-[11px] underline text-[var(--color-text-muted)] cursor-pointer"
                onClick={() => setRpcResult(null)}
              >
                Clear
              </button>
            </Card>
          )}

          <Card className="overflow-hidden">
            <CardHeader
              title="Centralized Plan Entitlements"
              subtitle="Evaluated via `evaluateBusinessEntitlement` / PostgreSQL `check_business_entitlement`. RBAC permissions remain enforced independently."
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Entitlement Capability</th>
                    <th className="py-2.5 px-3 font-medium">Current Status</th>
                    <th className="py-2.5 px-3 font-medium">Quota / Usage</th>
                    <th className="py-2.5 px-3 font-medium">Resolution Reason</th>
                    <th className="py-2.5 px-4 font-medium text-right">Verify RPC</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {ENTITLEMENT_KEYS.map((key) => {
                    const ev = evaluateEntitlement(key);
                    const meta = ENTITLEMENT_METADATA[key];
                    return (
                      <tr key={key} className="hover:bg-[var(--color-surface-subtle)]">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[var(--color-text)]">
                            {meta.label}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                            {key} · Min plan: {meta.minimumPlan}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={ev.allowed ? 'success' : 'warning'} dot>
                            {ev.allowed ? 'Allowed' : 'Upgrade Required'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 tabular-nums text-[var(--color-text-subtle)]">
                          {ev.currentUsage !== null
                            ? `${ev.currentUsage} / ${ev.limitValue ?? '∞'} used`
                            : ev.limitValue !== null
                              ? `Limit: ${ev.limitValue}`
                              : ev.isEnabled
                                ? 'Included'
                                : '—'}
                        </td>
                        <td className="py-3 px-3 text-[var(--color-text-subtle)] max-w-md">
                          {ev.reason}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={checkingKey === key}
                            onClick={() => void handleVerifyEntitlementRpc(key)}
                          >
                            {checkingKey === key ? 'Checking...' : 'Check'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: Prepaid Credit Wallet & Lago Metering */}
      {activeTab === 'wallet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Card className="p-5 lg:col-span-5 space-y-4">
            <CardHeader
              title="Prepaid Credit Wallet"
              subtitle="Supports metered AI assistant queries, SMS alerts, and promo packs."
              className="!p-0 !pb-3"
            />
            <div className="p-4 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--color-text-muted)]">Available Balance</span>
                <Wallet className="h-4 w-4 text-[var(--color-primary)]" />
              </div>
              <div className="text-[28px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
                {wallet?.balanceCredits ?? 0} <span className="text-xs font-normal">credits</span>
              </div>
            </div>

            <form onSubmit={handleTopUpWallet} className="space-y-3 pt-1">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Credits to Grant / Top Up (INR Credits)
                </label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={topUpCredits}
                  onChange={(e) => setTopUpCredits(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Ledger Memo
                </label>
                <input
                  type="text"
                  required
                  value={topUpReason}
                  onChange={(e) => setTopUpReason(e.target.value)}
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!canManageBusiness || submittingTopUp}
                className="w-full justify-center"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                {submittingTopUp ? 'Crediting Wallet...' : 'Record Credit Top-Up'}
              </Button>
            </form>
          </Card>

          <Card className="overflow-hidden lg:col-span-7">
            <CardHeader
              title="Wallet Transaction Ledger"
              subtitle="Append-only credit grants, manual top-ups & Lago metered settlements"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium">Description</th>
                    <th className="py-2.5 px-3 font-medium text-right">Credits</th>
                    <th className="py-2.5 px-4 font-medium text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {walletTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-[var(--color-text-muted)]">
                        No credit transactions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    walletTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[var(--color-surface-subtle)]">
                        <td className="py-2.5 px-4">
                          <Badge tone={tx.txType === 'usage_debit' ? 'warning' : 'success'}>
                            {tx.txType}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--color-text)]">
                          {tx.description}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-medium tabular-nums text-[var(--color-primary)]">
                          {tx.creditsDelta > 0 ? `+${tx.creditsDelta}` : tx.creditsDelta}
                        </td>
                        <td className="py-2.5 px-4 text-right text-[11px] text-[var(--color-text-muted)] tabular-nums">
                          {formatDateTimeShort(tx.createdAt)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: SaaS Invoices & Lago External Sync */}
      {activeTab === 'invoices' && (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <CardHeader
              title="SaaS Subscription Invoices (INR + 18% GST)"
              subtitle="Invoices calculated server-side or synchronized via signed `lago` webhooks"
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Invoice #</th>
                    <th className="py-2.5 px-3 font-medium">Provider</th>
                    <th className="py-2.5 px-3 font-medium text-right">Subtotal</th>
                    <th className="py-2.5 px-3 font-medium text-right">GST (18%)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Total</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {invoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[var(--color-text-muted)]">
                        No SaaS invoices generated yet. Switch plans or update cycle to generate an invoice.
                      </td>
                    </tr>
                  ) : (
                    invoices.map((inv) => {
                      const subtotal =
                        inv.baseAmountInr +
                        inv.branchAddonInr +
                        inv.seatAddonInr +
                        inv.usageAmountInr;
                      return (
                        <tr key={inv.id} className="hover:bg-[var(--color-surface-subtle)]">
                          <td className="py-3 px-4 font-mono font-medium text-[var(--color-text)]">
                            {inv.invoiceNumber}
                            <div className="text-[11px] font-sans text-[var(--color-text-muted)]">
                              {formatDateTimeShort(inv.issuedAt)}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <code className="font-mono text-[11px]">{inv.externalProvider}</code>
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {formatINR(subtotal, true)}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums text-[var(--color-text-muted)]">
                            {formatINR(inv.taxGstInr, true)}
                          </td>
                          <td className="py-3 px-3 text-right font-semibold tabular-nums text-[var(--color-text)]">
                            {formatINR(inv.totalInr, true)}
                          </td>
                          <td className="py-3 px-3">
                            <Badge tone={INV_STATUS_TONE[inv.status]} dot>
                              {inv.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setInspectInvoice(inv)}
                            >
                              Breakdown
                            </Button>
                            {inv.status !== 'paid' && dataMode === 'demo' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={simulatingLago}
                                onClick={() => void handleSimulateLagoPaidWebhook(inv)}
                              >
                                <Send className="h-3 w-3" />
                                Simulate Lago Paid
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-[var(--color-text)]">
                  Lago REST API Contract Preview (External Service / Edge Proxy Only)
                </h3>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Delivered cleanly from <code className="font-mono">supabase/functions/lago-billing-proxy</code> — zero AGPL code inside FOODOS.
                </p>
              </div>
              <Badge tone="neutral">GET/POST /api/v1/*</Badge>
            </div>
            <pre className="p-3 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[11px] font-mono overflow-x-auto max-h-60">
              {JSON.stringify(lagoPreviewPayloads, null, 2)}
            </pre>
          </Card>
        </div>
      )}

      {/* Plan Change Confirmation Modal */}
      <Modal
        open={Boolean(switchingPlan)}
        onClose={() => setSwitchingPlan(null)}
        title={`Configure ${switchingPlan?.name ?? ''} Subscription`}
        subtitle="Server-side GST calculation & entitlement sync preview"
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSwitchingPlan(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="switch-plan-form"
              variant="primary"
              disabled={submittingPlan}
            >
              {submittingPlan ? 'Updating Subscription...' : 'Confirm & Issue Invoice'}
            </Button>
          </>
        }
      >
        <form id="switch-plan-form" onSubmit={handleConfirmPlanChange} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--color-text)] mb-1">
                Billable Outlets (min {activeBranches})
              </label>
              <input
                type="number"
                min={activeBranches}
                max={1000}
                value={billableBranchesInput}
                onChange={(e) => setBillableBranchesInput(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--color-text)] mb-1">
                Billable Seats (min {allocatedSeats})
              </label>
              <input
                type="number"
                min={allocatedSeats}
                max={10000}
                value={billableSeatsInput}
                onChange={(e) => setBillableSeatsInput(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-[var(--color-text)] mb-1">
              Settlement Engine Mode
            </label>
            <select
              value={externalProvider}
              onChange={(e) =>
                setExternalProvider(e.target.value as 'manual_sandbox' | 'lago')
              }
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)]"
            >
              <option value="manual_sandbox">Supabase Native Sandbox (Pre-commercial)</option>
              <option value="lago">Lago External Microservice Adapter (REST + Webhook)</option>
            </select>
          </div>

          {modalEstimate && (
            <div className="p-3 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] space-y-1.5 tabular-nums">
              <div className="flex justify-between">
                <span className="text-[var(--color-text-muted)]">
                  Base Plan ({modalEstimate.months} mo{modalEstimate.billingCycle === 'annual' ? ' · 15% off' : ''})
                </span>
                <span>{formatINR(modalEstimate.baseAmountInr, true)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-text-muted)]">
                  Extra Outlets ({modalEstimate.extraBranches}) &amp; Seats ({modalEstimate.extraSeats})
                </span>
                <span>
                  {formatINR(modalEstimate.branchAddonInr + modalEstimate.seatAddonInr, true)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--color-text-muted)]">IGST / CGST+SGST (18%)</span>
                <span>{formatINR(modalEstimate.taxGstInr, true)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[var(--color-text)] border-t border-[var(--color-border)] pt-1.5">
                <span>Payable Total</span>
                <span>{formatINR(modalEstimate.totalInr, true)}</span>
              </div>
            </div>
          )}
        </form>
      </Modal>

      {/* Invoice Breakdown Modal */}
      <Modal
        open={Boolean(inspectInvoice)}
        onClose={() => setInspectInvoice(null)}
        title={`Invoice ${inspectInvoice?.invoiceNumber ?? ''}`}
        subtitle={`${selectedBusiness.legalName} · GSTIN: ${selectedBusiness.gstin || 'Unregistered'}`}
        maxWidthClass="max-w-md"
        footer={
          <Button variant="primary" onClick={() => setInspectInvoice(null)}>
            Close
          </Button>
        }
      >
        {inspectInvoice && (
          <div className="space-y-2 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-[var(--color-text-muted)]">Base Subscription</span>
              <span>{formatINR(inspectInvoice.baseAmountInr, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--color-text-muted)]">Per-Location Add-ons</span>
              <span>{formatINR(inspectInvoice.branchAddonInr, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--color-text-muted)]">Employee Seat Add-ons</span>
              <span>{formatINR(inspectInvoice.seatAddonInr, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--color-text-muted)]">Metered Usage Charges</span>
              <span>{formatINR(inspectInvoice.usageAmountInr, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--color-text-muted)]">GST (18%)</span>
              <span>{formatINR(inspectInvoice.taxGstInr, true)}</span>
            </div>
            <div className="flex justify-between font-semibold text-sm border-t border-[var(--color-border)] pt-2">
              <span>Total INR</span>
              <span>{formatINR(inspectInvoice.totalInr, true)}</span>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
