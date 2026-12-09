import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  PackageX,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { Ingredient } from '../../types/domain';
import {
  formatINR,
  formatQuantity,
  formatRelativeTime,
  getIngredientStatus,
} from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StockStatusBadge } from '../../components/ui/Badge';
import { AddIngredientModal } from './AddIngredientModal';
import { AdjustStockModal } from './AdjustStockModal';

export function StockOverviewPage() {
  const {
    selectedBusiness,
    selectedBranch,
    allBranches,
    scopedIngredients,
    scopedStockAdjustments,
  } = useFoodos();
  const { hasPermission } = useAuthorization();
  const canAdjustStock = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'inventory.adjust',
  );

  const [addOpen, setAddOpen] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<Ingredient | null>(null);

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

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock Overview"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        }`}
        demoBadgeLabel="Demonstration Data · Live Branch Stock"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/ingredients">
              <Button variant="secondary" size="sm">
                Full Ingredient Table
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

      {/* Recent Adjustments Log */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Recent Stock Adjustments"
          subtitle="Audit history of restocks, deductions & physical counts"
        />
        {scopedStockAdjustments.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--color-text-muted)]">
            No manual stock adjustments recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Ingredient</th>
                  <th className="py-2.5 px-3 font-medium">Change</th>
                  <th className="py-2.5 px-3 font-medium">New Balance</th>
                  <th className="py-2.5 px-3 font-medium">Reason</th>
                  <th className="py-2.5 px-4 font-medium">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {scopedStockAdjustments.slice(0, 8).map((adj) => (
                  <tr key={adj.id}>
                    <td className="py-2.5 px-4 text-[var(--color-text-muted)] whitespace-nowrap">
                      {formatRelativeTime(adj.timestamp)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-[var(--color-text)]">
                      {adj.ingredientName}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-semibold tabular-nums whitespace-nowrap ${
                        adj.deltaQty >= 0
                          ? 'text-[var(--color-success)]'
                          : 'text-[var(--color-danger)]'
                      }`}
                    >
                      {adj.deltaQty >= 0 ? '+' : ''}
                      {formatQuantity(adj.deltaQty, adj.unit)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[var(--color-text)] whitespace-nowrap">
                      {formatQuantity(adj.newQty, adj.unit)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-subtle)]">
                      {adj.reason}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--color-text-muted)] whitespace-nowrap">
                      {adj.actor}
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
