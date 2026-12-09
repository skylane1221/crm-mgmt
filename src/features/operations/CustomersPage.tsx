import { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit3,
  Mail,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type {
  Customer,
  CustomerSegment,
  LoyaltyTier,
} from '../../types/domain';
import {
  customerUpsertSchema,
  loyaltyAdjustSchema,
} from '../../services/validation/schemas';
import { formatDateTimeShort, formatINR } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { DataStateNotice } from '../../components/ui/DataStateNotice';
import { PaginationBar } from '../../components/ui/PaginationBar';

const SEGMENT_META: Record<
  CustomerSegment,
  { label: string; tone: BadgeTone }
> = {
  vip: { label: 'VIP', tone: 'primary' },
  regular: { label: 'Regular', tone: 'info' },
  new: { label: 'New Guest', tone: 'success' },
  at_risk: { label: 'At Risk', tone: 'warning' },
};

const TIER_META: Record<LoyaltyTier, { label: string; tone: BadgeTone }> = {
  gold: { label: 'Gold Tier', tone: 'warning' },
  silver: { label: 'Silver Tier', tone: 'neutral' },
  bronze: { label: 'Bronze Tier', tone: 'neutral' },
};

const PAGE_SIZE = 10;

export function CustomersPage() {
  const {
    dataMode,
    dataStatus,
    dataError,
    refreshWorkspace,
    selectedBusiness,
    selectedBranch,
    businessBranches,
    businessCustomers,
    scopedOrders,
    upsertCustomer,
    adjustCustomerLoyalty,
    anonymizeCustomer,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const canManageCustomers = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'customers.manage',
  );

  const [search, setSearch] = useState('');
  const [segmentFilter, setSegmentFilter] = useState<'All' | CustomerSegment>('All');
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add / Edit Customer Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [segment, setSegment] = useState<CustomerSegment>('regular');
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Customer Profile Drawer + Loyalty adjustment
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [pointsDelta, setPointsDelta] = useState('100');
  const [pointsReason, setPointsReason] = useState('');
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [adjustingPoints, setAdjustingPoints] = useState(false);

  // PII Anonymize Confirmation Modal
  const [anonymizingTarget, setAnonymizingTarget] = useState<Customer | null>(null);
  const [eraseReason, setEraseReason] = useState('Guest privacy / erasure request');
  const [anonymizingBusy, setAnonymizingBusy] = useState(false);

  const branchNameMap = useMemo(
    () => new Map(businessBranches.map((b) => [b.id, `${b.name} (${b.code})`])),
    [businessBranches],
  );

  const selectedCustomer = useMemo(
    () => businessCustomers.find((c) => c.id === selectedCustomerId) ?? null,
    [businessCustomers, selectedCustomerId],
  );

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessCustomers.filter((c) => {
      if (segmentFilter !== 'All' && c.segment !== segmentFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.notes ?? '').toLowerCase().includes(q)
      );
    });
  }, [businessCustomers, search, segmentFilter]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredCustomers.length / PAGE_SIZE)),
  );
  const paginatedCustomers = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredCustomers.slice(start, start + PAGE_SIZE);
  }, [filteredCustomers, safePage]);

  const kpis = useMemo(() => {
    const vipCount = businessCustomers.filter((c) => c.segment === 'vip').length;
    const optedIn = businessCustomers.filter((c) => c.marketingOptIn).length;
    const totalPoints = businessCustomers.reduce(
      (sum, c) => sum + c.pointsBalance,
      0,
    );
    return {
      total: businessCustomers.length,
      vipCount,
      optedIn,
      totalPoints,
    };
  }, [businessCustomers]);

  const matchedCustomerOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    const targetName = selectedCustomer.fullName.trim().toLowerCase();
    if (!targetName) return [];
    return scopedOrders.filter(
      (ord) => (ord.customerName ?? '').trim().toLowerCase() === targetName,
    );
  }, [scopedOrders, selectedCustomer]);

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFullName('');
    setPhone('');
    setEmail('');
    setSegment('regular');
    setMarketingOptIn(false);
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setFullName(customer.fullName);
    setPhone(customer.phone ?? '');
    setEmail(customer.email ?? '');
    setSegment(customer.segment);
    setMarketingOptIn(customer.marketingOptIn);
    setNotes(customer.notes ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = {
      id: editingCustomer?.id,
      fullName: fullName.trim(),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      segment,
      marketingOptIn,
      notes: notes.trim() || undefined,
    };

    const parsed = customerUpsertSchema.safeParse(payload);
    if (!parsed.success) {
      setFormError(
        parsed.error.issues[0]?.message ?? 'Please review customer fields.',
      );
      return;
    }

    setSavingForm(true);
    const res = await upsertCustomer(parsed.data);
    setSavingForm(false);

    if (res.error) {
      setFormError(res.error.message);
      return;
    }

    setFeedback(
      editingCustomer
        ? `Updated guest profile for ${res.data?.fullName ?? fullName}.`
        : `Created guest profile for ${res.data?.fullName ?? fullName}.`,
    );
    setFormOpen(false);
  };

  const handleAdjustPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    setLoyaltyError(null);

    const parsed = loyaltyAdjustSchema.safeParse({
      customerId: selectedCustomer.id,
      pointsDelta: Number(pointsDelta),
      reason: pointsReason.trim(),
    });
    if (!parsed.success) {
      setLoyaltyError(
        parsed.error.issues[0]?.message ?? 'Enter a valid points adjustment.',
      );
      return;
    }

    setAdjustingPoints(true);
    const res = await adjustCustomerLoyalty(parsed.data);
    setAdjustingPoints(false);

    if (res.error) {
      setLoyaltyError(res.error.message);
      return;
    }

    setPointsReason('');
    setFeedback(
      `Adjusted loyalty points for ${selectedCustomer.fullName} (new balance: ${res.data?.pointsBalance ?? 0} pts).`,
    );
  };

  const handleConfirmAnonymize = async () => {
    if (!anonymizingTarget) return;
    setAnonymizingBusy(true);
    const res = await anonymizeCustomer(anonymizingTarget.id, eraseReason.trim());
    setAnonymizingBusy(false);

    if (res.error) {
      setFeedback(`Error anonymizing guest: ${res.error.message}`);
    } else {
      setFeedback(
        `Anonymized PII and revoked marketing consent for guest record.`,
      );
    }
    setAnonymizingTarget(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers & Loyalty CRM"
        subtitle={`${selectedBusiness.name} · Guest directory, loyalty tiers, visit logs & consent governance`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Consent-Audited CRM'
            : 'Demonstration Data · INR'
        }
        actions={
          canManageCustomers ? (
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              Add Customer
            </Button>
          ) : null
        }
      />

      <DataStateNotice
        loading={dataStatus === 'loading'}
        error={dataError}
        onRetry={() => void refreshWorkspace()}
        loadingLabel="Loading customer profiles and loyalty balances..."
      />

      {feedback && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--color-primary)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* CRM KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Guest Directory</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {kpis.total}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Registered CRM profiles
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">VIP Cohort</div>
          <div className="text-[22px] font-semibold text-[var(--color-primary)] mt-1 tabular-nums">
            {kpis.vipCount}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            High-frequency patrons
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Marketing Opt-In</div>
          <div className="text-[22px] font-semibold text-[var(--color-success)] mt-1 tabular-nums">
            {kpis.optedIn}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Explicit consent recorded
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Loyalty Points Liability</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {kpis.totalPoints.toLocaleString('en-IN')} pts
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Redeemable across outlets
          </div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search guest name, phone, email, or notes..."
            aria-label="Search customers"
            className="w-full h-9 pl-8.5 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(['All', 'vip', 'regular', 'new', 'at_risk'] as const).map((seg) => {
            const active = segmentFilter === seg;
            return (
              <button
                key={seg}
                type="button"
                onClick={() => {
                  setSegmentFilter(seg);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-[5px] text-xs font-medium cursor-pointer ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {seg === 'All' ? 'All Segments' : SEGMENT_META[seg].label}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Customer Table */}
      <Card className="overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No customer profiles found"
            description="Add guest contact details, segment tags, and consent preferences to build repeat visit tracking."
            action={
              canManageCustomers ? (
                <Button variant="primary" size="sm" onClick={openCreateModal}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Customer
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Guest</th>
                    <th className="py-2.5 px-3 font-medium">Contact</th>
                    <th className="py-2.5 px-3 font-medium">Segment</th>
                    <th className="py-2.5 px-3 font-medium">Loyalty</th>
                    <th className="py-2.5 px-3 font-medium text-right">Visits · Spend</th>
                    <th className="py-2.5 px-3 font-medium">Consent</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {paginatedCustomers.map((customer) => {
                    const seg = SEGMENT_META[customer.segment];
                    const tier = TIER_META[customer.loyaltyTier];
                    const isAnonymized = customer.fullName.startsWith('Anonymized Guest');
                    return (
                      <tr
                        key={customer.id}
                        className="hover:bg-[var(--color-surface-subtle)]"
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[var(--color-text)]">
                            {customer.fullName}
                          </div>
                          {customer.notes && (
                            <div className="text-[11px] text-[var(--color-text-muted)] max-w-xs truncate">
                              {customer.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="space-y-0.5 text-[11px] text-[var(--color-text-subtle)]">
                            {customer.phone && (
                              <div className="flex items-center gap-1 tabular-nums">
                                <Phone className="h-3 w-3 text-[var(--color-text-muted)]" />
                                <span>{customer.phone}</span>
                              </div>
                            )}
                            {customer.email && (
                              <div className="flex items-center gap-1">
                                <Mail className="h-3 w-3 text-[var(--color-text-muted)]" />
                                <span>{customer.email}</span>
                              </div>
                            )}
                            {!customer.phone && !customer.email && (
                              <span className="text-[var(--color-text-muted)]">
                                {isAnonymized ? 'PII Redacted' : 'No contact'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={seg.tone}>{seg.label}</Badge>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5">
                            <Badge tone={tier.tone}>{tier.label}</Badge>
                            <span className="font-semibold text-[var(--color-text)] tabular-nums">
                              {customer.pointsBalance.toLocaleString('en-IN')} pts
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <div className="font-semibold text-[var(--color-text)]">
                            {formatINR(customer.lifetimeSpend)}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {customer.visitsCount} visits
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            tone={customer.marketingOptIn ? 'success' : 'neutral'}
                            dot
                          >
                            {customer.marketingOptIn ? 'Opted In' : 'Opted Out'}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setSelectedCustomerId(customer.id);
                                setLoyaltyError(null);
                              }}
                            >
                              Profile &amp; Loyalty
                            </Button>
                            {canManageCustomers && !isAnonymized && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => openEditModal(customer)}
                                aria-label={`Edit ${customer.fullName}`}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              page={safePage}
              pageSize={PAGE_SIZE}
              totalCount={filteredCustomers.length}
              onPageChange={setPage}
            />
          </>
        )}
      </Card>

      {/* Add / Edit Customer Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          editingCustomer
            ? `Edit Guest · ${editingCustomer.fullName}`
            : 'Add Customer Profile'
        }
        subtitle="Record guest identity, segmentation tag, and explicit marketing opt-in consent."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="customer-upsert-form"
              disabled={savingForm}
            >
              {savingForm ? 'Saving...' : editingCustomer ? 'Save Profile' : 'Create Guest'}
            </Button>
          </>
        }
      >
        <form id="customer-upsert-form" onSubmit={handleSaveCustomer} className="space-y-3.5">
          {formError && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]"
            >
              {formError}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
              Full Name *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Ananya Deshmukh"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98451 22019"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guest@example.in"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
              CRM Segment
            </label>
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value as CustomerSegment)}
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            >
              <option value="vip">VIP</option>
              <option value="regular">Regular</option>
              <option value="new">New Guest</option>
              <option value="at_risk">At Risk</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
              Preference Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Prefers oat milk flat white; seated near window"
              className="w-full p-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-0.5 rounded border-[var(--color-border-strong)]"
            />
            <div>
              <div className="font-medium text-[var(--color-text)]">
                Guest opted in to promotional SMS / email updates
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Consent state updates record an auditable UTC timestamp (`consent_updated_at`).
              </div>
            </div>
          </label>
        </form>
      </Modal>

      {/* Customer Profile & Loyalty Drawer */}
      <Modal
        open={Boolean(selectedCustomer)}
        onClose={() => setSelectedCustomerId(null)}
        variant="drawer"
        maxWidthClass="max-w-xl"
        title={selectedCustomer ? selectedCustomer.fullName : 'Guest Profile'}
        subtitle={
          selectedCustomer
            ? `${SEGMENT_META[selectedCustomer.segment].label} · ${TIER_META[selectedCustomer.loyaltyTier].label}`
            : undefined
        }
      >
        {selectedCustomer && (
          <div className="space-y-5">
            {/* Summary Metrics */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                <div className="text-[11px] text-[var(--color-text-muted)]">Loyalty Balance</div>
                <div className="text-base font-semibold text-[var(--color-primary)] tabular-nums mt-0.5">
                  {selectedCustomer.pointsBalance.toLocaleString('en-IN')} pts
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                <div className="text-[11px] text-[var(--color-text-muted)]">Visits</div>
                <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                  {selectedCustomer.visitsCount}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
                <div className="text-[11px] text-[var(--color-text-muted)]">Lifetime Spend</div>
                <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                  {formatINR(selectedCustomer.lifetimeSpend)}
                </div>
              </div>
            </div>

            {/* Consent & Contact */}
            <div className="rounded-[6px] border border-[var(--color-border)] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  Contact &amp; Consent Governance
                </span>
                <Badge tone={selectedCustomer.marketingOptIn ? 'success' : 'neutral'}>
                  {selectedCustomer.marketingOptIn ? 'Opted In' : 'Opted Out'}
                </Badge>
              </div>
              <div className="text-[11px] text-[var(--color-text-subtle)]">
                Phone: <span className="font-medium">{selectedCustomer.phone ?? '—'}</span> ·
                Email: <span className="font-medium">{selectedCustomer.email ?? '—'}</span>
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                Consent timestamp:{' '}
                {selectedCustomer.consentUpdatedAt
                  ? formatDateTimeShort(selectedCustomer.consentUpdatedAt)
                  : 'Not yet confirmed'}
              </div>
              {selectedCustomer.notes && (
                <div className="pt-1 text-[11px] text-[var(--color-text-subtle)] border-t border-[var(--color-border)]">
                  Notes: {selectedCustomer.notes}
                </div>
              )}
            </div>

            {/* Loyalty Adjustment Form */}
            {canManageCustomers &&
              !selectedCustomer.fullName.startsWith('Anonymized Guest') && (
                <form
                  onSubmit={handleAdjustPoints}
                  className="rounded-[6px] border border-[var(--color-border)] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                      <Award className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                      Adjust Loyalty Wallet
                    </span>
                    <span className="text-[11px] text-[var(--color-text-muted)]">
                      Silver &ge; 500 · Gold &ge; 1,500
                    </span>
                  </div>

                  {loyaltyError && (
                    <div
                      role="alert"
                      className="rounded-[5px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-2.5 py-1.5 text-[11px] text-[var(--color-danger)]"
                    >
                      {loyaltyError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="number"
                      step="1"
                      value={pointsDelta}
                      onChange={(e) => setPointsDelta(e.target.value)}
                      placeholder="+100 or -50"
                      aria-label="Points delta"
                      className="h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      value={pointsReason}
                      onChange={(e) => setPointsReason(e.target.value)}
                      placeholder="Reason (e.g. Birthday bonus)"
                      aria-label="Points adjustment reason"
                      className="sm:col-span-2 h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="primary"
                      type="submit"
                      disabled={adjustingPoints}
                    >
                      {adjustingPoints ? 'Updating...' : 'Apply Points Adjustment'}
                    </Button>
                  </div>
                </form>
              )}

            {/* Visit & Matched Orders History */}
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--color-text)]">
                Visit &amp; Order History
              </h3>
              <div className="rounded-[6px] border border-[var(--color-border)] divide-y divide-[var(--color-border)] text-xs">
                {(selectedCustomer.visits ?? []).length === 0 &&
                matchedCustomerOrders.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-[var(--color-text-muted)]">
                    No recorded branch visits or linked POS orders in this scope yet.
                  </div>
                ) : (
                  <>
                    {(selectedCustomer.visits ?? []).map((visit) => (
                      <div
                        key={visit.id}
                        className="px-3 py-2 flex items-center justify-between"
                      >
                        <div>
                          <div className="font-medium text-[var(--color-text)]">
                            {branchNameMap.get(visit.branchId) ?? visit.branchId}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {formatDateTimeShort(visit.visitedAt)}
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums">
                          {formatINR(visit.spendAmount)}
                        </span>
                      </div>
                    ))}
                    {matchedCustomerOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="px-3 py-2 flex items-center justify-between bg-[var(--color-surface-subtle)]/50"
                      >
                        <div>
                          <div className="font-medium text-[var(--color-text)]">
                            POS Order {ord.orderNumber} ({ord.orderType})
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {formatDateTimeShort(ord.createdAt)} ·{' '}
                            {ord.items.map((i) => `${i.quantity}× ${i.productName}`).join(', ')}
                          </div>
                        </div>
                        <span className="font-semibold tabular-nums">
                          {formatINR(ord.totalAmount)}
                        </span>
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* Loyalty History */}
            {(selectedCustomer.loyaltyHistory ?? []).length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[var(--color-text)]">
                  Loyalty Ledger
                </h3>
                <div className="rounded-[6px] border border-[var(--color-border)] divide-y divide-[var(--color-border)] text-xs">
                  {(selectedCustomer.loyaltyHistory ?? []).map((tx) => (
                    <div
                      key={tx.id}
                      className="px-3 py-2 flex items-center justify-between"
                    >
                      <div>
                        <div className="text-[var(--color-text)]">{tx.reason}</div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {formatDateTimeShort(tx.timestamp)}
                        </div>
                      </div>
                      <span
                        className={`font-semibold tabular-nums ${
                          tx.pointsDelta >= 0
                            ? 'text-[var(--color-success)]'
                            : 'text-[var(--color-danger)]'
                        }`}
                      >
                        {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} pts
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Privacy / Retention Erasure */}
            {canManageCustomers &&
              !selectedCustomer.fullName.startsWith('Anonymized Guest') && (
                <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)]/50 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[var(--color-danger)] flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Data Privacy &amp; Retention Erasure
                    </div>
                    <p className="text-[11px] text-[var(--color-text-subtle)] mt-0.5">
                      Anonymize name, phone, email, and notes while keeping aggregated financial integrity.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setAnonymizingTarget(selectedCustomer)}
                  >
                    Anonymize PII
                  </Button>
                </div>
              )}
          </div>
        )}
      </Modal>

      {/* Anonymize Confirmation Modal */}
      <Modal
        open={Boolean(anonymizingTarget)}
        onClose={() => setAnonymizingTarget(null)}
        title="Confirm Guest PII Anonymization"
        subtitle="This operation redacts personal contact details and revokes marketing consent."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAnonymizingTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={anonymizingBusy}
              onClick={() => void handleConfirmAnonymize()}
            >
              {anonymizingBusy ? 'Anonymizing...' : 'Confirm Anonymize PII'}
            </Button>
          </>
        }
      >
        {anonymizingTarget && (
          <div className="space-y-3 text-xs">
            <p className="text-[var(--color-text-subtle)]">
              Guest record <strong>{anonymizingTarget.fullName}</strong> will be replaced with{' '}
              <code>Anonymized Guest</code>, contact fields cleared, and marketing consent set to
              Opted Out.
            </p>
            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Retention / Audit Reason
              </label>
              <input
                type="text"
                value={eraseReason}
                onChange={(e) => setEraseReason(e.target.value)}
                className="w-full h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
