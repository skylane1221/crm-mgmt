import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  PackageCheck,
  Plus,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { PurchaseOrder, PurchaseOrderStatus } from '../../types/domain';
import {
  grnReceiveSchema,
  purchaseOrderCreateSchema,
} from '../../services/validation/schemas';
import { formatDateTimeShort, formatINR, formatQuantity } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { DataStateNotice } from '../../components/ui/DataStateNotice';

interface DraftPoLine {
  ingredientId: string;
  orderedQty: string;
  unitCost: string;
}

const PO_STATUS_META: Record<
  PurchaseOrderStatus,
  { label: string; tone: BadgeTone }
> = {
  draft: { label: 'Draft', tone: 'neutral' },
  submitted: { label: 'Submitted', tone: 'info' },
  partially_received: { label: 'Partial GRN', tone: 'warning' },
  received: { label: 'Received', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export function PurchaseOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSupplierParam = searchParams.get('supplierId') ?? '';

  const {
    dataMode,
    dataStatus,
    dataError,
    refreshWorkspace,
    selectedBusiness,
    selectedBranch,
    businessBranches,
    operationalBranch,
    businessSuppliers,
    ingredients,
    scopedPurchaseOrders,
    scopedGrns,
    createPurchaseOrder,
    receivePurchaseOrderGrn,
    cancelPurchaseOrder,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const canManageProcurement = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'procurement.manage',
  );

  const [activeTab, setActiveTab] = useState<'pos' | 'grns'>('pos');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | PurchaseOrderStatus>('All');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create PO Modal state
  const [createOpen, setCreateOpen] = useState(Boolean(initialSupplierParam));
  const [poBranchId, setPoBranchId] = useState(operationalBranch.id);
  const [poSupplierId, setPoSupplierId] = useState(initialSupplierParam);
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poTaxAmount, setPoTaxAmount] = useState('0');
  const [poLines, setPoLines] = useState<DraftPoLine[]>(() => {
    const firstIng = ingredients[0];
    return firstIng
      ? [
          {
            ingredientId: firstIng.ingredientId ?? firstIng.id,
            orderedQty: '5',
            unitCost: String(firstIng.unitCost),
          },
        ]
      : [];
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [creatingPo, setCreatingPo] = useState(false);

  // GRN Receive Modal state
  const [receivingPo, setReceivingPo] = useState<PurchaseOrder | null>(null);
  const [grnInvoiceRef, setGrnInvoiceRef] = useState('');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnQtyByItem, setGrnQtyByItem] = useState<Record<string, string>>({});
  const [grnError, setGrnError] = useState<string | null>(null);
  const [submittingGrn, setSubmittingGrn] = useState(false);

  // Cancel PO confirm Modal state
  const [cancellingPo, setCancellingPo] = useState<PurchaseOrder | null>(null);
  const [cancellingBusy, setCancellingBusy] = useState(false);

  const activeSuppliers = useMemo(
    () => businessSuppliers.filter((s) => s.status === 'active'),
    [businessSuppliers],
  );

  const branchNameMap = useMemo(
    () => new Map(businessBranches.map((b) => [b.id, `${b.name} (${b.code})`])),
    [businessBranches],
  );

  // Ingredients selectable for the chosen PO branch (falls back to deduplicated business list)
  const poBranchIngredients = useMemo(() => {
    const branchFiltered = ingredients.filter((i) => i.branchId === poBranchId);
    const source = branchFiltered.length > 0 ? branchFiltered : ingredients;
    const seen = new Map<string, (typeof ingredients)[number]>();
    for (const ing of source) {
      const key = ing.ingredientId ?? ing.id;
      if (!seen.has(key)) seen.set(key, ing);
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [ingredients, poBranchId]);

  const filteredPos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedPurchaseOrders.filter((po) => {
      if (statusFilter !== 'All' && po.status !== statusFilter) return false;
      if (!q) return true;
      return (
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.items.some((it) => it.ingredientName.toLowerCase().includes(q))
      );
    });
  }, [scopedPurchaseOrders, search, statusFilter]);

  const filteredGrns = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return scopedGrns;
    return scopedGrns.filter(
      (g) =>
        g.grnNumber.toLowerCase().includes(q) ||
        g.poNumber.toLowerCase().includes(q) ||
        g.supplierName.toLowerCase().includes(q) ||
        (g.supplierInvoiceRef ?? '').toLowerCase().includes(q),
    );
  }, [scopedGrns, search]);

  const kpis = useMemo(() => {
    const openPos = scopedPurchaseOrders.filter(
      (p) => p.status === 'submitted' || p.status === 'partially_received',
    );
    const openCommitment = openPos.reduce((sum, p) => sum + p.totalAmount, 0);
    const receivedValue = scopedPurchaseOrders
      .filter((p) => p.status === 'received')
      .reduce((sum, p) => sum + p.totalAmount, 0);
    return {
      openCount: openPos.length,
      openCommitment,
      grnCount: scopedGrns.length,
      receivedValue,
    };
  }, [scopedPurchaseOrders, scopedGrns]);

  const resolveUnitCostForSupplier = (supplierId: string, ingredientId: string) => {
    const sup = businessSuppliers.find((s) => s.id === supplierId);
    const mapped = sup?.items.find((it) => it.ingredientId === ingredientId);
    if (mapped) return mapped.contractedUnitCost;
    const ing = poBranchIngredients.find(
      (i) => (i.ingredientId ?? i.id) === ingredientId,
    );
    return ing?.unitCost ?? 0;
  };

  const openCreateModal = () => {
    const defaultSupplierId = activeSuppliers[0]?.id ?? '';
    const defaultIng = poBranchIngredients[0];
    setPoBranchId(operationalBranch.id);
    setPoSupplierId(defaultSupplierId);
    setPoExpectedDate('');
    setPoTaxAmount('0');
    setPoLines(
      defaultIng
        ? [
            {
              ingredientId: defaultIng.ingredientId ?? defaultIng.id,
              orderedQty: '5',
              unitCost: String(
                resolveUnitCostForSupplier(
                  defaultSupplierId,
                  defaultIng.ingredientId ?? defaultIng.id,
                ),
              ),
            },
          ]
        : [],
    );
    setCreateError(null);
    setCreateOpen(true);
  };

  const handleCloseCreateModal = () => {
    setCreateOpen(false);
    if (searchParams.has('supplierId')) {
      setSearchParams({}, { replace: true });
    }
  };

  const handleSupplierSelect = (nextSupplierId: string) => {
    setPoSupplierId(nextSupplierId);
    setPoLines((prev) =>
      prev.map((line) => ({
        ...line,
        unitCost: String(
          resolveUnitCostForSupplier(nextSupplierId, line.ingredientId),
        ),
      })),
    );
  };

  const handleAddPoLine = () => {
    const used = new Set(poLines.map((l) => l.ingredientId));
    const nextIng =
      poBranchIngredients.find((i) => !used.has(i.ingredientId ?? i.id)) ??
      poBranchIngredients[0];
    if (!nextIng) return;
    const ingId = nextIng.ingredientId ?? nextIng.id;
    setPoLines((prev) => [
      ...prev,
      {
        ingredientId: ingId,
        orderedQty: '5',
        unitCost: String(resolveUnitCostForSupplier(poSupplierId, ingId)),
      },
    ]);
  };

  const poSubtotalPreview = useMemo(
    () =>
      Math.round(
        poLines.reduce(
          (sum, l) => sum + (Number(l.orderedQty) || 0) * (Number(l.unitCost) || 0),
          0,
        ) * 100,
      ) / 100,
    [poLines],
  );

  const poTotalPreview = useMemo(
    () => Math.round((poSubtotalPreview + (Number(poTaxAmount) || 0)) * 100) / 100,
    [poSubtotalPreview, poTaxAmount],
  );

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    const payload = {
      branchId: poBranchId,
      supplierId: poSupplierId,
      expectedDate: poExpectedDate || undefined,
      taxAmount: Math.max(0, Number(poTaxAmount) || 0),
      items: poLines.map((l) => ({
        ingredientId: l.ingredientId,
        orderedQty: Number(l.orderedQty) || 0,
        unitCost: Number(l.unitCost) || 0,
      })),
    };

    const parsed = purchaseOrderCreateSchema.safeParse(payload);
    if (!parsed.success) {
      setCreateError(
        parsed.error.issues[0]?.message ?? 'Please review PO line items.',
      );
      return;
    }

    setCreatingPo(true);
    const res = await createPurchaseOrder(parsed.data);
    setCreatingPo(false);

    if (res.error) {
      setCreateError(res.error.message);
      return;
    }

    setFeedback(`Issued purchase order ${res.data?.poNumber ?? ''}.`);
    handleCloseCreateModal();
  };

  const openReceiveModal = (po: PurchaseOrder) => {
    setReceivingPo(po);
    setGrnInvoiceRef('');
    setGrnNotes('');
    const initialQty: Record<string, string> = {};
    for (const item of po.items) {
      const rem = Math.max(
        0,
        Math.round((item.orderedQty - item.receivedQty) * 1000) / 1000,
      );
      initialQty[item.id] = rem > 0 ? String(rem) : '0';
    }
    setGrnQtyByItem(initialQty);
    setGrnError(null);
  };

  const handleSubmitGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPo) return;
    setGrnError(null);

    const payload = {
      purchaseOrderId: receivingPo.id,
      supplierInvoiceRef: grnInvoiceRef.trim() || undefined,
      notes: grnNotes.trim() || undefined,
      receipts: receivingPo.items.map((item) => ({
        poItemId: item.id,
        receivedQty: Math.max(0, Number(grnQtyByItem[item.id]) || 0),
      })),
    };

    const parsed = grnReceiveSchema.safeParse(payload);
    if (!parsed.success) {
      setGrnError(
        parsed.error.issues[0]?.message ?? 'Enter valid received quantities.',
      );
      return;
    }

    setSubmittingGrn(true);
    const res = await receivePurchaseOrderGrn(parsed.data);
    setSubmittingGrn(false);

    if (res.error) {
      setGrnError(res.error.message);
      return;
    }

    setFeedback(
      `Posted ${res.data?.grnNumber ?? 'GRN'} for ${receivingPo.poNumber}. Stock balances and ledger updated.`,
    );
    setReceivingPo(null);
  };

  const handleConfirmCancelPo = async () => {
    if (!cancellingPo) return;
    setCancellingBusy(true);
    const res = await cancelPurchaseOrder(cancellingPo.id);
    setCancellingBusy(false);
    if (res.error) {
      setFeedback(`Error cancelling PO: ${res.error.message}`);
    } else {
      setFeedback(`Cancelled ${cancellingPo.poNumber}.`);
    }
    setCancellingPo(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Orders & Goods Received Notes"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        }`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Atomic GRN -> Stock Ledger'
            : 'Demonstration Data · Ledger Synced'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/suppliers">
              <Button variant="secondary" size="sm">
                <Truck className="h-3.5 w-3.5" />
                Suppliers
              </Button>
            </Link>
            <Link to="/ingredients">
              <Button variant="secondary" size="sm">
                Ingredients &amp; Ledger
              </Button>
            </Link>
            {canManageProcurement && (
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                <Plus className="h-3.5 w-3.5" />
                Create PO
              </Button>
            )}
          </div>
        }
      />

      <DataStateNotice
        loading={dataStatus === 'loading'}
        error={dataError}
        onRetry={() => void refreshWorkspace()}
        loadingLabel="Loading purchase orders and GRNs..."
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

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Open Purchase Orders</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {kpis.openCount}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Awaiting full GRN delivery
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Open PO Commitment</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {formatINR(kpis.openCommitment)}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Incl. procurement GST
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">GRNs Received</div>
          <div className="text-[22px] font-semibold text-[var(--color-primary)] mt-1 tabular-nums">
            {kpis.grnCount}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Credited to stock ledger
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Fulfilled PO Value</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {formatINR(kpis.receivedValue)}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Closed goods receipts
          </div>
        </Card>
      </div>

      {/* Tabs + Filters */}
      <Card className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('pos')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-medium cursor-pointer transition-colors ${
                activeTab === 'pos'
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)]'
              }`}
            >
              Purchase Orders ({scopedPurchaseOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('grns')}
              className={`px-3 py-1.5 rounded-[6px] text-xs font-medium cursor-pointer transition-colors ${
                activeTab === 'grns'
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)]'
              }`}
            >
              Goods Received Notes ({scopedGrns.length})
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'pos'
                  ? 'Search PO#, supplier, or ingredient...'
                  : 'Search GRN#, PO#, supplier, or invoice...'
              }
              aria-label="Search procurement records"
              className="w-full h-8.5 pl-8.5 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>
        </div>

        {activeTab === 'pos' && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--color-border)]">
            {(['All', 'submitted', 'partially_received', 'received', 'cancelled'] as const).map(
              (st) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-[5px] text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] border border-[var(--color-primary-border)]'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] border border-[var(--color-border)]'
                    }`}
                  >
                    {st === 'All' ? 'All Statuses' : PO_STATUS_META[st].label}
                  </button>
                );
              },
            )}
          </div>
        )}
      </Card>

      {/* Main Table */}
      <Card className="overflow-hidden">
        {activeTab === 'pos' ? (
          filteredPos.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No purchase orders match this view"
              description="Issue a new purchase order to restock ingredients and generate GRNs upon delivery."
              action={
                canManageProcurement ? (
                  <Button variant="primary" size="sm" onClick={openCreateModal}>
                    <Plus className="h-3.5 w-3.5" />
                    Create Purchase Order
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">PO Number</th>
                    <th className="py-2.5 px-3 font-medium">Receiving Outlet</th>
                    <th className="py-2.5 px-3 font-medium">Supplier</th>
                    <th className="py-2.5 px-3 font-medium">Line Items &amp; Receipt Progress</th>
                    <th className="py-2.5 px-3 font-medium">Expected</th>
                    <th className="py-2.5 px-3 font-medium text-right">Total</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {filteredPos.map((po) => {
                    const meta = PO_STATUS_META[po.status];
                    const canReceive =
                      canManageProcurement &&
                      (po.status === 'submitted' || po.status === 'partially_received');
                    const canCancel =
                      canManageProcurement &&
                      (po.status === 'draft' || po.status === 'submitted');
                    return (
                      <tr key={po.id} className="hover:bg-[var(--color-surface-subtle)]">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-semibold text-[var(--color-text)] tabular-nums">
                            {po.poNumber}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {formatDateTimeShort(po.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[var(--color-text-subtle)] whitespace-nowrap">
                          {branchNameMap.get(po.branchId) ?? po.branchId}
                        </td>
                        <td className="py-3 px-3 font-medium text-[var(--color-text)]">
                          {po.supplierName}
                        </td>
                        <td className="py-3 px-3 max-w-sm">
                          <div className="space-y-0.5">
                            {po.items.map((item) => (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-2 text-[11px] tabular-nums"
                              >
                                <span className="text-[var(--color-text)] truncate">
                                  {item.ingredientName}
                                </span>
                                <span className="text-[var(--color-text-muted)] shrink-0">
                                  {formatQuantity(item.receivedQty, item.unit)} /{' '}
                                  {formatQuantity(item.orderedQty, item.unit)} ·{' '}
                                  {formatINR(item.unitCost)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[11px] text-[var(--color-text-muted)] whitespace-nowrap tabular-nums">
                          {po.expectedDate ?? '—'}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap tabular-nums">
                          <div className="font-semibold text-[var(--color-text)]">
                            {formatINR(po.totalAmount)}
                          </div>
                          {po.taxAmount > 0 && (
                            <div className="text-[10px] text-[var(--color-text-muted)]">
                              Incl. {formatINR(po.taxAmount)} GST
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={meta.tone} dot>
                            {meta.label}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canReceive && (
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => openReceiveModal(po)}
                              >
                                <PackageCheck className="h-3.5 w-3.5" />
                                Receive GRN
                              </Button>
                            )}
                            {canCancel && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setCancellingPo(po)}
                                aria-label={`Cancel ${po.poNumber}`}
                              >
                                <Ban className="h-3.5 w-3.5 text-[var(--color-danger)]" />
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
          )
        ) : filteredGrns.length === 0 ? (
          <EmptyState
            icon={PackageCheck}
            title="No Goods Received Notes recorded"
            description="Post a GRN on any submitted purchase order to log vendor invoices and credit inventory."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">GRN Number</th>
                  <th className="py-2.5 px-3 font-medium">PO Reference</th>
                  <th className="py-2.5 px-3 font-medium">Supplier</th>
                  <th className="py-2.5 px-3 font-medium">Outlet</th>
                  <th className="py-2.5 px-3 font-medium">Supplier Invoice</th>
                  <th className="py-2.5 px-3 font-medium">Notes</th>
                  <th className="py-2.5 px-3 font-medium">Received By</th>
                  <th className="py-2.5 px-4 font-medium text-right">Received At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredGrns.map((grn) => (
                  <tr key={grn.id} className="hover:bg-[var(--color-surface-subtle)]">
                    <td className="py-3 px-4 font-semibold text-[var(--color-primary)] tabular-nums">
                      {grn.grnNumber}
                    </td>
                    <td className="py-3 px-3 font-medium text-[var(--color-text)] tabular-nums">
                      {grn.poNumber}
                    </td>
                    <td className="py-3 px-3 text-[var(--color-text)]">
                      {grn.supplierName}
                    </td>
                    <td className="py-3 px-3 text-[var(--color-text-subtle)]">
                      {branchNameMap.get(grn.branchId) ?? grn.branchId}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text-subtle)]">
                      {grn.supplierInvoiceRef ?? '—'}
                    </td>
                    <td className="py-3 px-3 text-[11px] text-[var(--color-text-muted)] max-w-xs truncate">
                      {grn.notes ?? '—'}
                    </td>
                    <td className="py-3 px-3 text-[var(--color-text-subtle)]">
                      {grn.receivedBy}
                    </td>
                    <td className="py-3 px-4 text-right text-[11px] text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                      {formatDateTimeShort(grn.receivedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create PO Modal */}
      <Modal
        open={createOpen}
        onClose={handleCloseCreateModal}
        title="Create Purchase Order"
        subtitle="Issue a supplier purchase order. Contracted supplier unit rates prefill automatically."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={handleCloseCreateModal}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="create-po-form"
              disabled={creatingPo || activeSuppliers.length === 0}
            >
              {creatingPo ? 'Issuing PO...' : 'Issue Purchase Order'}
            </Button>
          </>
        }
      >
        <form id="create-po-form" onSubmit={handleCreatePo} className="space-y-4">
          {createError && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]"
            >
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Receiving Outlet *
              </label>
              <select
                value={poBranchId}
                onChange={(e) => setPoBranchId(e.target.value)}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              >
                {businessBranches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name} ({br.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Supplier *
              </label>
              <select
                value={poSupplierId}
                onChange={(e) => handleSupplierSelect(e.target.value)}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              >
                <option value="">Select active supplier...</option>
                {activeSuppliers.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name} ({sup.items.length} contracted)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Expected Delivery Date
              </label>
              <input
                type="date"
                value={poExpectedDate}
                onChange={(e) => setPoExpectedDate(e.target.value)}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Tax / Freight GST (INR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={poTaxAmount}
                onChange={(e) => setPoTaxAmount(e.target.value)}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--color-border)] space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--color-text)]">
                PO Line Items
              </h3>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleAddPoLine}
                disabled={poBranchIngredients.length === 0}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Line
              </Button>
            </div>

            <div className="space-y-2">
              {poLines.map((line, idx) => {
                const pickedIng = poBranchIngredients.find(
                  (i) => (i.ingredientId ?? i.id) === line.ingredientId,
                );
                const lineTotal =
                  Math.round(
                    (Number(line.orderedQty) || 0) * (Number(line.unitCost) || 0) * 100,
                  ) / 100;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5"
                  >
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Ingredient
                      </label>
                      <select
                        value={line.ingredientId}
                        onChange={(e) => {
                          const nextCost = resolveUnitCostForSupplier(
                            poSupplierId,
                            e.target.value,
                          );
                          setPoLines((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? {
                                    ...row,
                                    ingredientId: e.target.value,
                                    unitCost: String(nextCost),
                                  }
                                : row,
                            ),
                          );
                        }}
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                      >
                        {poBranchIngredients.map((ing) => (
                          <option
                            key={ing.ingredientId ?? ing.id}
                            value={ing.ingredientId ?? ing.id}
                          >
                            {ing.name} ({ing.unit} · on hand {ing.quantity})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Qty ({pickedIng?.unit ?? 'unit'})
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={line.orderedQty}
                        onChange={(e) =>
                          setPoLines((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, orderedQty: e.target.value } : row,
                            ),
                          )
                        }
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Unit Cost (INR)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unitCost}
                        onChange={(e) =>
                          setPoLines((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, unitCost: e.target.value } : row,
                            ),
                          )
                        }
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2 text-right">
                      <div className="text-[11px] text-[var(--color-text-muted)]">Line Total</div>
                      <div className="h-8 flex items-center justify-end text-xs font-semibold tabular-nums text-[var(--color-text)]">
                        {formatINR(lineTotal)}
                      </div>
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={poLines.length <= 1}
                        onClick={() =>
                          setPoLines((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove PO line"
                        className="h-8 w-8 rounded-[5px] inline-flex items-center justify-center text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3.5 py-2.5 flex items-center justify-between text-xs tabular-nums">
              <span className="text-[var(--color-text-muted)]">
                Subtotal: {formatINR(poSubtotalPreview)} · Tax:{' '}
                {formatINR(Number(poTaxAmount) || 0)}
              </span>
              <span className="font-semibold text-[var(--color-text)]">
                PO Grand Total: {formatINR(poTotalPreview)}
              </span>
            </div>
          </div>
        </form>
      </Modal>

      {/* Receive GRN Modal */}
      <Modal
        open={Boolean(receivingPo)}
        onClose={() => setReceivingPo(null)}
        title={
          receivingPo
            ? `Receive Goods (GRN) · ${receivingPo.poNumber}`
            : 'Receive Goods'
        }
        subtitle={
          receivingPo
            ? `${receivingPo.supplierName} · Outlet ${branchNameMap.get(receivingPo.branchId) ?? receivingPo.branchId}`
            : undefined
        }
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReceivingPo(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="receive-grn-form"
              disabled={submittingGrn}
            >
              {submittingGrn ? 'Posting GRN...' : 'Post GRN & Credit Stock'}
            </Button>
          </>
        }
      >
        {receivingPo && (
          <form id="receive-grn-form" onSubmit={handleSubmitGrn} className="space-y-4">
            <div className="rounded-[6px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] px-3 py-2 text-[11px] text-[var(--color-primary)]">
              Posting a Goods Received Note atomically increments branch stock balances and appends a{' '}
              <code>purchase_received</code> ledger audit movement.
            </div>

            {grnError && (
              <div
                role="alert"
                className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]"
              >
                {grnError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Supplier Invoice Reference
                </label>
                <input
                  type="text"
                  value={grnInvoiceRef}
                  onChange={(e) => setGrnInvoiceRef(e.target.value)}
                  placeholder="e.g. INV/26-27/0419"
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Inspection / Delivery Notes
                </label>
                <input
                  type="text"
                  value={grnNotes}
                  onChange={(e) => setGrnNotes(e.target.value)}
                  placeholder="e.g. Seal intact, quality verified"
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-[6px] border border-[var(--color-border)]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2 px-3 font-medium">Ingredient</th>
                    <th className="py-2 px-3 font-medium text-right">Ordered</th>
                    <th className="py-2 px-3 font-medium text-right">Received</th>
                    <th className="py-2 px-3 font-medium text-right">Remaining</th>
                    <th className="py-2 px-3 font-medium text-right">Receive Now</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {receivingPo.items.map((item) => {
                    const remaining = Math.max(
                      0,
                      Math.round((item.orderedQty - item.receivedQty) * 1000) / 1000,
                    );
                    return (
                      <tr key={item.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[var(--color-text)]">
                            {item.ingredientName}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            {formatINR(item.unitCost)} / {item.unit}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {formatQuantity(item.orderedQty, item.unit)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--color-text-muted)]">
                          {formatQuantity(item.receivedQty, item.unit)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums font-medium">
                          {formatQuantity(remaining, item.unit)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={remaining}
                            disabled={remaining <= 0}
                            value={grnQtyByItem[item.id] ?? '0'}
                            onChange={(e) =>
                              setGrnQtyByItem((prev) => ({
                                ...prev,
                                [item.id]: e.target.value,
                              }))
                            }
                            aria-label={`Receive quantity for ${item.ingredientName}`}
                            className="w-24 h-8 px-2 text-right rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </form>
        )}
      </Modal>

      {/* Cancel PO Confirmation Modal */}
      <Modal
        open={Boolean(cancellingPo)}
        onClose={() => setCancellingPo(null)}
        title={
          cancellingPo ? `Cancel ${cancellingPo.poNumber}?` : 'Cancel Purchase Order'
        }
        subtitle="Cancelled purchase orders remain in the audit log and can no longer receive goods."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancellingPo(null)}>
              Keep PO
            </Button>
            <Button
              variant="danger"
              disabled={cancellingBusy}
              onClick={() => void handleConfirmCancelPo()}
            >
              {cancellingBusy ? 'Cancelling...' : 'Confirm Cancel PO'}
            </Button>
          </>
        }
      >
        {cancellingPo && (
          <p className="text-xs text-[var(--color-text-subtle)]">
            This will mark <strong>{cancellingPo.poNumber}</strong> for{' '}
            <strong>{cancellingPo.supplierName}</strong> ({formatINR(cancellingPo.totalAmount)}) as
            cancelled.
          </p>
        )}
      </Modal>
    </div>
  );
}
