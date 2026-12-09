import { useMemo, useState } from 'react';
import { PackageCheck, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { Ingredient, StockStatus } from '../../types/domain';
import {
  formatINR,
  formatQuantity,
  formatRelativeTime,
  getIngredientStatus,
} from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StockStatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { AddIngredientModal } from './AddIngredientModal';
import { AdjustStockModal } from './AdjustStockModal';

export function IngredientsPage() {
  const {
    selectedBusiness,
    selectedBranch,
    allBranches,
    scopedIngredients,
  } = useFoodos();
  const { hasPermission } = useAuthorization();
  const canAdjustStock = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'inventory.adjust',
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [addOpen, setAddOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);

  const branchMap = useMemo(
    () => new Map(allBranches.map((b) => [b.id, b])),
    [allBranches],
  );

  const categories = useMemo(
    () => [
      'All',
      ...Array.from(new Set(scopedIngredients.map((i) => i.category))),
    ],
    [scopedIngredients],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedIngredients.filter((ing) => {
      const status = getIngredientStatus(ing);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (categoryFilter !== 'All' && ing.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ing.name.toLowerCase().includes(q) ||
        ing.sku.toLowerCase().includes(q) ||
        ing.category.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, scopedIngredients, search, statusFilter]);

  const counts = useMemo(() => {
    let inStock = 0;
    let low = 0;
    let oos = 0;
    for (const ing of scopedIngredients) {
      const s = getIngredientStatus(ing);
      if (s === 'in_stock') inStock += 1;
      else if (s === 'low_stock') low += 1;
      else oos += 1;
    }
    return { all: scopedIngredients.length, inStock, low, oos };
  }, [scopedIngredients]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ingredients & Stock Ledger"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        }`}
        demoBadgeLabel="Demonstration Data · Live Stock Control"
        actions={
          canAdjustStock ? (
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Ingredient
            </Button>
          ) : null
        }
      />

      {/* Filter Toolbar */}
      <Card className="p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { value: 'all', label: `All (${counts.all})` },
              { value: 'in_stock', label: `In Stock (${counts.inStock})` },
              { value: 'low_stock', label: `Low Stock (${counts.low})` },
              { value: 'out_of_stock', label: `Out of Stock (${counts.oos})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={`px-2.5 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ingredient or SKU..."
              aria-label="Search ingredients"
              className="w-full h-8.5 pl-8 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          <select
            aria-label="Filter by ingredient category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {/* Ingredient Table */}
      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          <EmptyState
            icon={PackageCheck}
            title="No matching ingredients"
            description="Adjust filters or register a new ingredient SKU for this branch."
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Ingredient
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Ingredient</th>
                  <th className="py-2.5 px-3 font-medium">SKU</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Outlet</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    Stock Qty
                  </th>
                  <th className="py-2.5 px-3 font-medium">Unit</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    Reorder Threshold
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    Unit Cost
                  </th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">
                    Adjustment
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filtered.map((ing) => {
                  const status = getIngredientStatus(ing);
                  const branch = branchMap.get(ing.branchId);
                  return (
                    <tr
                      key={ing.id}
                      className="hover:bg-[var(--color-surface-subtle)]"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--color-text)]">
                          {ing.name}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          Updated {formatRelativeTime(ing.lastRestockedAt)}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-[var(--color-text-subtle)] whitespace-nowrap">
                        {ing.sku}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-[var(--color-text)]">
                        {ing.category}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-[var(--color-text-muted)]">
                        {branch ? branch.code : ing.branchId}
                      </td>
                      <td className="py-3 px-3 text-right font-semibold tabular-nums text-[var(--color-text)] whitespace-nowrap">
                        {Number.isInteger(ing.quantity)
                          ? ing.quantity
                          : ing.quantity.toFixed(2).replace(/\.?0+$/, '')}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-[var(--color-text-subtle)]">
                        {ing.unit}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--color-text-muted)] whitespace-nowrap">
                        {formatQuantity(ing.reorderThreshold, ing.unit)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--color-text-subtle)] whitespace-nowrap">
                        {formatINR(ing.unitCost)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <StockStatusBadge status={status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canAdjustStock ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setAdjustTarget(ing)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Adjust Stock
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            Read-only
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {addOpen && (
        <AddIngredientModal open={addOpen} onClose={() => setAddOpen(false)} />
      )}
      {adjustTarget && (
        <AdjustStockModal
          key={adjustTarget.id}
          ingredient={adjustTarget}
          onClose={() => setAdjustTarget(null)}
        />
      )}
    </div>
  );
}
