import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  ClipboardList,
  Edit3,
  Mail,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { Ingredient, Supplier, SupplierStatus } from '../../types/domain';
import type { SupplierUpsertInput } from '../../services/repositories/interfaces/IWorkspaceRepositories';
import { supplierUpsertSchema } from '../../services/validation/schemas';
import { formatDateTimeShort, formatINR } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { DataStateNotice } from '../../components/ui/DataStateNotice';

interface DraftSupplierItem {
  ingredientId: string;
  contractedUnitCost: string;
  leadTimeDays: string;
  supplierSku: string;
}

export function SuppliersPage() {
  const {
    dataMode,
    dataStatus,
    dataError,
    refreshWorkspace,
    selectedBusiness,
    selectedBranch,
    businessSuppliers,
    ingredients,
    upsertSupplier,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const canManageProcurement = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'procurement.manage',
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | SupplierStatus>('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [status, setStatus] = useState<SupplierStatus>('active');
  const [draftItems, setDraftItems] = useState<DraftSupplierItem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Deduplicate ingredients at business catalog level keyed by SKU / catalog ingredientId
  const catalogIngredients = useMemo(() => {
    const map = new Map<string, Ingredient>();
    for (const ing of ingredients) {
      const key = ing.ingredientId ?? ing.id;
      if (!map.has(key)) {
        map.set(key, ing);
      }
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [ingredients]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessSuppliers.filter((sup) => {
      if (statusFilter !== 'All' && sup.status !== statusFilter) return false;
      if (!q) return true;
      const itemHit = sup.items.some(
        (it) =>
          it.ingredientName.toLowerCase().includes(q) ||
          it.ingredientSku.toLowerCase().includes(q),
      );
      return (
        sup.name.toLowerCase().includes(q) ||
        (sup.contactName ?? '').toLowerCase().includes(q) ||
        (sup.phone ?? '').toLowerCase().includes(q) ||
        (sup.email ?? '').toLowerCase().includes(q) ||
        (sup.gstin ?? '').toLowerCase().includes(q) ||
        itemHit
      );
    });
  }, [businessSuppliers, search, statusFilter]);

  const metrics = useMemo(() => {
    const activeCount = businessSuppliers.filter((s) => s.status === 'active').length;
    const allItems = businessSuppliers.flatMap((s) => s.items);
    const avgLead =
      allItems.length > 0
        ? (
            allItems.reduce((sum, it) => sum + it.leadTimeDays, 0) / allItems.length
          ).toFixed(1)
        : '—';
    return {
      total: businessSuppliers.length,
      activeCount,
      inactiveCount: businessSuppliers.length - activeCount,
      contractedItems: allItems.length,
      avgLead,
    };
  }, [businessSuppliers]);

  const openCreateModal = () => {
    setEditingSupplier(null);
    setName('');
    setContactName('');
    setPhone('');
    setEmail('');
    setGstin('');
    setStatus('active');
    setDraftItems([]);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setName(supplier.name);
    setContactName(supplier.contactName ?? '');
    setPhone(supplier.phone ?? '');
    setEmail(supplier.email ?? '');
    setGstin(supplier.gstin ?? '');
    setStatus(supplier.status);
    setDraftItems(
      supplier.items.map((item) => ({
        ingredientId: item.ingredientId,
        contractedUnitCost: String(item.contractedUnitCost),
        leadTimeDays: String(item.leadTimeDays),
        supplierSku: item.supplierSku ?? '',
      })),
    );
    setFormError(null);
    setModalOpen(true);
  };

  const handleAddItemRow = () => {
    const usedIds = new Set(draftItems.map((d) => d.ingredientId));
    const nextIng =
      catalogIngredients.find((ing) => !usedIds.has(ing.ingredientId ?? ing.id)) ??
      catalogIngredients[0];
    if (!nextIng) return;
    setDraftItems((prev) => [
      ...prev,
      {
        ingredientId: nextIng.ingredientId ?? nextIng.id,
        contractedUnitCost: String(nextIng.unitCost),
        leadTimeDays: '2',
        supplierSku: '',
      },
    ]);
  };

  const handleItemChange = (
    idx: number,
    patch: Partial<DraftSupplierItem>,
  ) => {
    setDraftItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    );
  };

  const handleRemoveItemRow = (idx: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const seenIng = new Set<string>();
    const normalizedItems: SupplierUpsertInput['items'] = [];
    for (const row of draftItems) {
      if (seenIng.has(row.ingredientId)) {
        setFormError('Duplicate ingredient detected in contracted rate card.');
        return;
      }
      seenIng.add(row.ingredientId);
      normalizedItems.push({
        ingredientId: row.ingredientId,
        contractedUnitCost: Number(row.contractedUnitCost) || 0,
        leadTimeDays: Math.max(0, Math.round(Number(row.leadTimeDays) || 0)),
        supplierSku: row.supplierSku.trim() || undefined,
      });
    }

    const payload: SupplierUpsertInput = {
      id: editingSupplier?.id,
      name: name.trim(),
      contactName: contactName.trim() || undefined,
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      gstin: gstin.trim().toUpperCase() || undefined,
      status,
      items: normalizedItems,
    };

    const parsed = supplierUpsertSchema.safeParse(payload);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid supplier details.');
      return;
    }

    setSubmitting(true);
    const res = await upsertSupplier(parsed.data);
    setSubmitting(false);

    if (res.error) {
      setFormError(res.error.message);
      return;
    }

    setFeedback(
      editingSupplier
        ? `Updated supplier ${res.data?.name ?? name}.`
        : `Registered new supplier ${res.data?.name ?? name}.`,
    );
    setModalOpen(false);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Suppliers & Vendor Contracts"
        subtitle={`${selectedBusiness.name} · Vendor directory, GSTIN compliance & contracted ingredient rates`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Live Procurement'
            : 'Demonstration Data · INR'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/purchase-orders">
              <Button variant="secondary" size="sm">
                <ClipboardList className="h-3.5 w-3.5" />
                Purchase Orders
              </Button>
            </Link>
            {canManageProcurement && (
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                <Plus className="h-3.5 w-3.5" />
                Add Supplier
              </Button>
            )}
          </div>
        }
      />

      <DataStateNotice
        loading={dataStatus === 'loading'}
        error={dataError}
        onRetry={() => void refreshWorkspace()}
        loadingLabel="Loading suppliers and contracted items..."
      />

      {feedback && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--color-primary)]"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Registered Vendors</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {metrics.total}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            {metrics.activeCount} active · {metrics.inactiveCount} inactive
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Active Vendors</div>
          <div className="text-[22px] font-semibold text-[var(--color-success)] mt-1 tabular-nums">
            {metrics.activeCount}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Eligible for PO dispatch
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Contracted SKU Lines</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {metrics.contractedItems}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Mapped ingredient rate cards
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Mean Lead Time</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {metrics.avgLead} {metrics.avgLead === '—' ? '' : 'days'}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Across contracted items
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
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor name, GSTIN, contact, or supplied ingredient..."
            aria-label="Search suppliers"
            className="w-full h-9 pl-8.5 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs text-[var(--color-text)] placeholder:text-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-primary)]"
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {(['All', 'active', 'inactive'] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-[5px] text-xs font-medium capitalize transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {st}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Supplier Table */}
      <Card className="overflow-hidden">
        {filteredSuppliers.length === 0 ? (
          <EmptyState
            icon={Truck}
            title="No suppliers match the current filter"
            description="Adjust search criteria or register a vendor with contracted ingredient rates."
            action={
              canManageProcurement ? (
                <Button variant="primary" size="sm" onClick={openCreateModal}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Supplier
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Supplier</th>
                  <th className="py-2.5 px-3 font-medium">GSTIN</th>
                  <th className="py-2.5 px-3 font-medium">Contact Details</th>
                  <th className="py-2.5 px-3 font-medium">Contracted Ingredients</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Updated</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredSuppliers.map((sup) => (
                  <tr key={sup.id} className="hover:bg-[var(--color-surface-subtle)]">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="h-7 w-7 rounded-[6px] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] flex items-center justify-center shrink-0">
                          <Building2 className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                        </span>
                        <div>
                          <div className="font-semibold text-[var(--color-text)]">
                            {sup.name}
                          </div>
                          {sup.contactName && (
                            <div className="text-[11px] text-[var(--color-text-muted)]">
                              Attn: {sup.contactName}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text-subtle)] whitespace-nowrap">
                      {sup.gstin ?? '—'}
                    </td>
                    <td className="py-3 px-3">
                      <div className="space-y-0.5 text-[11px] text-[var(--color-text-subtle)]">
                        {sup.phone && (
                          <div className="flex items-center gap-1 tabular-nums">
                            <Phone className="h-3 w-3 text-[var(--color-text-muted)]" />
                            <span>{sup.phone}</span>
                          </div>
                        )}
                        {sup.email && (
                          <div className="flex items-center gap-1">
                            <Mail className="h-3 w-3 text-[var(--color-text-muted)]" />
                            <span>{sup.email}</span>
                          </div>
                        )}
                        {!sup.phone && !sup.email && (
                          <span className="text-[var(--color-text-muted)]">No contact</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 max-w-md">
                      {sup.items.length === 0 ? (
                        <span className="text-[11px] text-[var(--color-text-muted)]">
                          No contracted SKUs
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {sup.items.map((item) => (
                            <Badge key={item.ingredientId} tone="neutral">
                              <span>
                                {item.ingredientName}:{' '}
                                {formatINR(item.contractedUnitCost)}/{item.unit} ·{' '}
                                {item.leadTimeDays}d
                              </span>
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <Badge
                        tone={sup.status === 'active' ? 'success' : 'neutral'}
                        dot
                      >
                        {sup.status === 'active' ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 text-[11px] text-[var(--color-text-muted)] whitespace-nowrap tabular-nums">
                      {formatDateTimeShort(sup.updatedAt)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {sup.status === 'active' && canManageProcurement && (
                          <Link to={`/purchase-orders?supplierId=${encodeURIComponent(sup.id)}`}>
                            <Button variant="secondary" size="sm">
                              Issue PO
                            </Button>
                          </Link>
                        )}
                        {canManageProcurement && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(sup)}
                            aria-label={`Edit ${sup.name}`}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add / Edit Supplier Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingSupplier ? `Edit Supplier · ${editingSupplier.name}` : 'Add Supplier'}
        subtitle="Maintain vendor contact details, GSTIN, status, and contracted ingredient pricing."
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="supplier-upsert-form"
              disabled={submitting}
            >
              {submitting
                ? 'Saving...'
                : editingSupplier
                  ? 'Save Supplier'
                  : 'Create Supplier'}
            </Button>
          </>
        }
      >
        <form id="supplier-upsert-form" onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Supplier Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Nilgiri Estate Coffee Roasters"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Primary Contact Name
              </label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="e.g. Suresh Menon"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98450 11223"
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
                placeholder="orders@supplier.in"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                GSTIN
              </label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="29AABCN1234M1Z5"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                Vendor Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as SupplierStatus)}
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--color-border)] space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-[var(--color-text)]">
                  Contracted Ingredients &amp; Rate Card
                </h3>
                <p className="text-[11px] text-[var(--color-text-muted)]">
                  Used to pre-populate unit cost and lead times when raising purchase orders.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleAddItemRow}
                disabled={catalogIngredients.length === 0}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Rate Item
              </Button>
            </div>

            {draftItems.length === 0 ? (
              <div className="rounded-[6px] border border-dashed border-[var(--color-border)] px-3 py-4 text-center text-[11px] text-[var(--color-text-muted)]">
                No contracted items added yet. Click &ldquo;Add Rate Item&rdquo; to map vendor SKUs.
              </div>
            ) : (
              <div className="space-y-2">
                {draftItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5"
                  >
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Ingredient
                      </label>
                      <select
                        value={row.ingredientId}
                        onChange={(e) => {
                          const picked = catalogIngredients.find(
                            (ing) => (ing.ingredientId ?? ing.id) === e.target.value,
                          );
                          handleItemChange(idx, {
                            ingredientId: e.target.value,
                            contractedUnitCost: picked
                              ? String(picked.unitCost)
                              : row.contractedUnitCost,
                          });
                        }}
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                      >
                        {catalogIngredients.map((ing) => (
                          <option
                            key={ing.ingredientId ?? ing.id}
                            value={ing.ingredientId ?? ing.id}
                          >
                            {ing.name} ({ing.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Rate (INR)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.contractedUnitCost}
                        onChange={(e) =>
                          handleItemChange(idx, { contractedUnitCost: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Lead (days)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="90"
                        value={row.leadTimeDays}
                        onChange={(e) =>
                          handleItemChange(idx, { leadTimeDays: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                        Vendor SKU
                      </label>
                      <input
                        type="text"
                        value={row.supplierSku}
                        onChange={(e) =>
                          handleItemChange(idx, { supplierSku: e.target.value })
                        }
                        placeholder="Optional"
                        className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveItemRow(idx)}
                        aria-label="Remove item row"
                        className="h-8 w-8 rounded-[5px] inline-flex items-center justify-center text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}
