import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Boxes,
  CheckCircle2,
  Download,
  PackageX,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { Ingredient, StockMovementType } from '../../types/domain';
import {
  formatINR,
  formatQuantity,
  formatRelativeTime,
  getIngredientStatus,
  MOVEMENT_TYPE_LABELS,
} from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StockStatusBadge } from '../../components/ui/Badge';
import { AddIngredientModal } from './AddIngredientModal';
import { AdjustStockModal } from './AdjustStockModal';
import { StockMovementBadge } from './StockMovementBadge';

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function StockOverviewPage() {
  const {
    selectedBusiness,
    selectedBranch,
    allBranches,
    scopedIngredients,
    scopedStockMovements,
    businessRecipes,
    setNegativeStockPolicy,
  } = useFoodos();
  const { hasPermission } = useAuthorization();
  const branchScope = selectedBranch?.id ?? null;
  const canAdjustStock = hasPermission(
    selectedBusiness.id,
    branchScope,
    'inventory.adjust',
  );
  const canManageBusiness = hasPermission(
    selectedBusiness.id,
    branchScope,
    'business.manage',
  );

  const [addOpen, setAddOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<'All' | StockMovementType>('All');
  const [togglingPolicy, setTogglingPolicy] = useState(false);

  const branchNameMap = useMemo(
    () => new Map(allBranches.map((b) => [b.id, `${b.name} (${b.code})`])),
    [allBranches],
  );

  const stats = useMemo(() => {
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    let totalValuation = 0;

    const byCategory = new Map<
      string,
      { total: number; alerts: number; valuation: number }
    >();

    for (const ing of scopedIngredients) {
      const status = getIngredientStatus(ing);
      if (status === 'in_stock') inStock += 1;
      else if (status === 'low_stock') lowStock += 1;
      else outOfStock += 1;

      const value = ing.quantity * ing.unitCost;
      totalValuation += value;

      const cat = byCategory.get(ing.category) ?? {
        total: 0,
        alerts: 0,
        valuation: 0,
      };
      cat.total += 1;
      if (status !== 'in_stock') cat.alerts += 1;
      cat.valuation += value;
      byCategory.set(ing.category, cat);
    }

    return {
      total: scopedIngredients.length,
      inStock,
      lowStock,
      outOfStock,
      totalValuation: Math.round(totalValuation),
      categories: Array.from(byCategory.entries()).map(([name, info]) => ({
        name,
        ...info,
      })),
    };
  }, [scopedIngredients]);

  const criticalItems = useMemo(
    () =>
      scopedIngredients
        .filter((i) => getIngredientStatus(i) !== 'in_stock')
        .sort((a, b) => a.quantity - b.quantity),
    [scopedIngredients],
  );

  const wasteMovements = useMemo(
    () => scopedStockMovements.filter((m) => m.movementType === 'waste'),
    [scopedStockMovements],
  );

  const filteredMovements = useMemo(
    () =>
      ledgerFilter === 'All'
        ? scopedStockMovements
        : scopedStockMovements.filter((m) => m.movementType === ledgerFilter),
    [ledgerFilter, scopedStockMovements],
  );

  const exportValuationCsv = () => {
    const header = [
      'SKU',
      'Ingredient',
      'Category',
      'Outlet',
      'On Hand',
      'Unit',
      'Reorder Threshold',
      'Unit Cost (INR)',
      'Valuation (INR)',
      'Status',
    ];
    const rows = scopedIngredients.map((ing) => {
      const br = branchNameMap.get(ing.branchId) ?? ing.branchId;
      const val = Math.round(ing.quantity * ing.unitCost * 100) / 100;
      return [
        escapeCsvCell(ing.sku),
        escapeCsvCell(ing.name),
        escapeCsvCell(ing.category),
        escapeCsvCell(br),
        ing.quantity,
        escapeCsvCell(ing.unit),
        ing.reorderThreshold,
        ing.unitCost,
        val,
        escapeCsvCell(getIngredientStatus(ing)),
      ].join(',');
    });
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `foodos-inventory-valuation-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock Overview & Valuation"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        }`}
        demoBadgeLabel={`${scopedStockMovements.length} Ledger Entries · ${businessRecipes.length} BOM Recipes`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={exportValuationCsv}>
              <Download className="h-3.5 w-3.5" />
              Export Valuation CSV
            </Button>
            <Link to="/recipes">
              <Button variant="secondary" size="sm">
                <BookOpen className="h-3.5 w-3.5" />
                Recipes & Costing
              </Button>
            </Link>
            <Link to="/ingredients">
              <Button variant="secondary" size="sm">
                Ingredients & Ledger
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
            {canAdjustStock && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setAddOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Ingredient
              </Button>
            )}
          </div>
        }
      />

      {/* Stock Policy & Waste Audit Strip */}
      <Card className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--color-text)]">
            <ShieldAlert className="h-4 w-4 text-[var(--color-primary)]" />
            Negative Stock Policy:{' '}
            <strong
              className={
                selectedBusiness.negativeStockAllowed
                  ? 'text-[var(--color-warning-text)]'
                  : 'text-[var(--color-success)]'
              }
            >
              {selectedBusiness.negativeStockAllowed
                ? 'Permitted (Overdraft Allowed)'
                : 'Strict (Negative Deductions Blocked)'}
            </strong>
          </span>
          <span className="text-[var(--color-text-muted)]">
            Waste events recorded: <strong className="text-[var(--color-text)] tabular-nums">{wasteMovements.length}</strong>
          </span>
        </div>

        {canManageBusiness && (
          <Button
            size="sm"
            variant="secondary"
            disabled={togglingPolicy}
            onClick={() => {
              setTogglingPolicy(true);
              void setNegativeStockPolicy(!selectedBusiness.negativeStockAllowed).finally(() =>
                setTogglingPolicy(false),
              );
            }}
          >
            {selectedBusiness.negativeStockAllowed
              ? 'Enforce Strict Stock'
              : 'Allow Negative Stock'}
          </Button>
        )}
      </Card>

      {/* Inventory Health KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-text-muted)]">
              Stock Valuation
            </span>
            <Boxes className="h-4 w-4 text-[var(--color-primary)]" />
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] tabular-nums mt-2">
            {formatINR(stats.totalValuation)}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Across {stats.total} active SKUs
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-text-muted)]">
              In Stock
            </span>
            <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" />
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] tabular-nums mt-2">
            {stats.inStock}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Above reorder threshold
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-text-muted)]">
              Low Stock
            </span>
            <AlertTriangle className="h-4 w-4 text-[var(--color-warning)]" />
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-warning-text)] tabular-nums mt-2">
            {stats.lowStock}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            At or below reorder threshold
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--color-text-muted)]">
              Out of Stock
            </span>
            <PackageX className="h-4 w-4 text-[var(--color-danger)]" />
          </div>
          <div className="text-[22px] font-semibold text-[var(--color-danger)] tabular-nums mt-2">
            {stats.outOfStock}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Immediate replenishment needed
          </div>
        </Card>
      </div>

      {/* Category Breakdown + Restock Queue */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Card className="xl:col-span-7 overflow-hidden">
          <CardHeader
            title="Critical Restock Queue"
            subtitle="Items currently in Low Stock or Out of Stock state"
            action={
              <Link
                to="/ingredients"
                className="text-xs font-medium text-[var(--color-primary)] hover:underline"
              >
                View all ingredients
              </Link>
            }
          />
          {criticalItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
              All tracked ingredients are above reorder threshold.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                    <th className="py-2.5 px-4 font-medium">Ingredient</th>
                    <th className="py-2.5 px-3 font-medium">On Hand</th>
                    <th className="py-2.5 px-3 font-medium">Threshold</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {criticalItems.map((ing) => (
                    <tr
                      key={ing.id}
                      className="hover:bg-[var(--color-surface-subtle)]"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[var(--color-text)]">
                          {ing.name}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {ing.sku} · {branchNameMap.get(ing.branchId) ?? ing.branchId}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-semibold tabular-nums text-[var(--color-text)]">
                        {formatQuantity(ing.quantity, ing.unit)}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums text-[var(--color-text-muted)]">
                        {formatQuantity(ing.reorderThreshold, ing.unit)}
                      </td>
                      <td className="py-2.5 px-3">
                        <StockStatusBadge status={getIngredientStatus(ing)} />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        {canAdjustStock ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setAdjustTarget(ing)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Adjust
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[var(--color-text-muted)]">
                            Read-only
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card className="xl:col-span-5 flex flex-col">
          <CardHeader
            title="Category Stock Valuation"
            subtitle="Value on hand & alert count by category"
          />
          <div className="p-4 space-y-3 flex-1">
            {stats.categories.map((cat) => (
              <div
                key={cat.name}
                className="flex items-center justify-between text-xs border border-[var(--color-border)] rounded-[6px] px-3 py-2.5 bg-[var(--color-surface-subtle)]"
              >
                <div>
                  <div className="font-medium text-[var(--color-text)]">
                    {cat.name}
                  </div>
                  <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                    {cat.total} items ·{' '}
                    {cat.alerts > 0 ? (
                      <span className="text-[var(--color-warning-text)] font-medium">
                        {cat.alerts} alert{cat.alerts > 1 ? 's' : ''}
                      </span>
                    ) : (
                      'All healthy'
                    )}
                  </div>
                </div>
                <div className="font-semibold text-[var(--color-text)] tabular-nums">
                  {formatINR(cat.valuation)}
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Stock Movement Ledger */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Stock Movement Ledger"
          subtitle="Immutable audit trail of receipts, POS recipe deductions, waste & physical counts"
          action={
            <select
              aria-label="Filter ledger by movement type"
              value={ledgerFilter}
              onChange={(e) =>
                setLedgerFilter(e.target.value as 'All' | StockMovementType)
              }
              className="h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium"
            >
              <option value="All">All Movements ({scopedStockMovements.length})</option>
              {(Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]).map((key) => (
                <option key={key} value={key}>
                  {MOVEMENT_TYPE_LABELS[key]}
                </option>
              ))}
            </select>
          }
        />
        {filteredMovements.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--color-text-muted)]">
            No stock movements recorded for the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Ingredient</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Delta</th>
                  <th className="py-2.5 px-3 font-medium">Balance After</th>
                  <th className="py-2.5 px-3 font-medium">Notes / Ref</th>
                  <th className="py-2.5 px-4 font-medium">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredMovements.slice(0, 12).map((mov) => (
                  <tr key={mov.id} className="hover:bg-[var(--color-surface-subtle)]">
                    <td className="py-2.5 px-4 text-[var(--color-text-muted)] whitespace-nowrap">
                      {formatRelativeTime(mov.timestamp)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[var(--color-text)]">
                        {mov.ingredientName}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                        {mov.sku}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <StockMovementBadge type={mov.movementType} />
                    </td>
                    <td
                      className={`py-2.5 px-3 font-semibold tabular-nums whitespace-nowrap ${
                        mov.quantityDelta >= 0
                          ? 'text-[var(--color-success)]'
                          : 'text-[var(--color-danger)]'
                      }`}
                    >
                      {mov.quantityDelta >= 0 ? '+' : ''}
                      {formatQuantity(mov.quantityDelta, mov.unit)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--color-text)] whitespace-nowrap">
                      {formatQuantity(mov.balanceAfter, mov.unit)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-subtle)] max-w-[260px] truncate">
                      {mov.referenceId ? `[${mov.referenceId}] ` : ''}
                      {mov.notes || 'Recorded movement'}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--color-text-muted)] whitespace-nowrap">
                      {mov.actor}
                    </td>
                  </tr>
                ))}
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
