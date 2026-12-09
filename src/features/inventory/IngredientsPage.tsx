import { useMemo, useState } from 'react';
import { BookOpen, History, PackageCheck, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { Ingredient, StockMovementType, StockStatus } from '../../types/domain';
import {
  formatDateTimeShort,
  formatINR,
  formatQuantity,
  formatRelativeTime,
  getIngredientStatus,
  MOVEMENT_TYPE_LABELS,
} from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StockStatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PaginationBar } from '../../components/ui/PaginationBar';
import { AddIngredientModal } from './AddIngredientModal';
import { AdjustStockModal } from './AdjustStockModal';
import { StockMovementBadge } from './StockMovementBadge';

const PAGE_SIZE = 20;

export function IngredientsPage() {
  const {
    selectedBusiness,
    selectedBranch,
    allBranches,
    scopedIngredients,
    scopedStockMovements,
  } = useFoodos();
  const { hasPermission } = useAuthorization();
  const canAdjustStock = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'inventory.adjust',
  );

  const [viewTab, setViewTab] = useState<'balances' | 'ledger'>('balances');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [movementFilter, setMovementFilter] = useState<'All' | StockMovementType>('All');
  const [page, setPage] = useState(1);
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

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedStockMovements.filter((mov) => {
      if (movementFilter !== 'All' && mov.movementType !== movementFilter) {
        return false;
      }
      if (!q) return true;
      return (
        mov.ingredientName.toLowerCase().includes(q) ||
        mov.sku.toLowerCase().includes(q) ||
        (mov.notes ?? '').toLowerCase().includes(q) ||
        (mov.referenceId ?? '').toLowerCase().includes(q)
      );
    });
  }, [movementFilter, scopedStockMovements, search]);

  const activeTotalCount =
    viewTab === 'balances' ? filtered.length : filteredMovements.length;

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(activeTotalCount / PAGE_SIZE)),
  );
  const pagedIngredients = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const pagedMovements = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredMovements.slice(start, start + PAGE_SIZE);
  }, [filteredMovements, safePage]);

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
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/recipes">
              <Button variant="secondary" size="sm">
                <BookOpen className="h-3.5 w-3.5" />
                Recipes & Costing
              </Button>
            </Link>
            {canAdjustStock && (
              <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" />
                Add Ingredient
              </Button>
            )}
          </div>
        }
      />

      {/* Primary View Switcher: Stock Balances vs Immutable Movement Ledger */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setViewTab('balances');
            setPage(1);
          }}
          className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
            viewTab === 'balances'
              ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
              : 'bg-[var(--color-surface)] text-[var(--color-text-subtle)] border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]'
          }`}
        >
          <PackageCheck className="h-3.5 w-3.5" />
          Stock Balances ({scopedIngredients.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setViewTab('ledger');
            setPage(1);
          }}
          className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border ${
            viewTab === 'ledger'
              ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)]'
              : 'bg-[var(--color-surface)] text-[var(--color-text-subtle)] border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]'
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Movement Ledger ({scopedStockMovements.length})
        </button>
      </div>

      {/* Filter Toolbar */}
      <Card className="p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {viewTab === 'balances' ? (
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
                  onClick={() => {
                    setStatusFilter(tab.value);
                    setPage(1);
                  }}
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
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter stock ledger movement type"
              value={movementFilter}
              onChange={(e) => {
                setMovementFilter(e.target.value as 'All' | StockMovementType);
                setPage(1);
              }}
              className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium"
            >
              <option value="All">
                All Movement Types ({scopedStockMovements.length})
              </option>
              {(Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]).map(
                (k) => (
                  <option key={k} value={k}>
                    {MOVEMENT_TYPE_LABELS[k]}
                  </option>
                ),
              )}
            </select>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={
                viewTab === 'balances'
                  ? 'Search ingredient or SKU...'
                  : 'Search ingredient, SKU, ref, notes...'
              }
              aria-label="Search ingredients or ledger"
              className="w-full h-8.5 pl-8 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          {viewTab === 'balances' && (
            <select
              aria-label="Filter by ingredient category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c === 'All' ? 'All Categories' : c}
                </option>
              ))}
            </select>
          )}
        </div>
      </Card>

      {/* Main Content Table: Stock Balances OR Movement Ledger */}
      <Card className="overflow-hidden">
        {viewTab === 'ledger' ? (
          filteredMovements.length === 0 ? (
            <EmptyState
              icon={History}
              title="No stock movements recorded"
              description="POS recipe deductions, waste logs, receipts, and physical counts appear here in chronological order."
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                      <th className="py-2.5 px-4 font-medium">Timestamp</th>
                      <th className="py-2.5 px-3 font-medium">Ingredient</th>
                      <th className="py-2.5 px-3 font-medium">Outlet</th>
                      <th className="py-2.5 px-3 font-medium">Movement</th>
                      <th className="py-2.5 px-3 font-medium text-right">Qty Delta</th>
                      <th className="py-2.5 px-3 font-medium text-right">Balance After</th>
                      <th className="py-2.5 px-3 font-medium">Reference / Notes</th>
                      <th className="py-2.5 px-4 font-medium">Actor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {pagedMovements.map((mov) => {
                      const branch = branchMap.get(mov.branchId);
                      return (
                        <tr
                          key={mov.id}
                          className="hover:bg-[var(--color-surface-subtle)]"
                        >
                          <td className="py-3 px-4 whitespace-nowrap tabular-nums text-[var(--color-text-muted)]">
                            <div>{formatDateTimeShort(mov.timestamp)}</div>
                            <div className="text-[11px]">
                              {formatRelativeTime(mov.timestamp)}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-[var(--color-text)]">
                              {mov.ingredientName}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                              {mov.sku}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-[var(--color-text-muted)]">
                            {branch ? branch.code : mov.branchId}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <StockMovementBadge type={mov.movementType} />
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                              mov.quantityDelta >= 0
                                ? 'text-[var(--color-success)]'
                                : 'text-[var(--color-danger)]'
                            }`}
                          >
                            {mov.quantityDelta >= 0 ? '+' : ''}
                            {formatQuantity(mov.quantityDelta, mov.unit)}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums text-[var(--color-text)] whitespace-nowrap">
                            {formatQuantity(mov.balanceAfter, mov.unit)}
                          </td>
                          <td className="py-3 px-3 text-[var(--color-text-subtle)] max-w-[260px]">
                            {mov.referenceId && (
                              <span className="font-mono text-[11px] text-[var(--color-text)] mr-1.5">
                                {mov.referenceId}
                              </span>
                            )}
                            {mov.notes || 'Recorded stock event'}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap text-[var(--color-text-muted)]">
                            {mov.actor}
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
                totalCount={filteredMovements.length}
                onPageChange={setPage}
              />
            </>
          )
        ) : filtered.length === 0 ? (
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
          <>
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
                {pagedIngredients.map((ing) => {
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
          <PaginationBar
            page={safePage}
            pageSize={PAGE_SIZE}
            totalCount={filtered.length}
            onPageChange={setPage}
          />
          </>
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
