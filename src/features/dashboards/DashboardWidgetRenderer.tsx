import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ChefHat,
  IndianRupee,
  ShoppingBag,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { DashboardWidgetBlock } from '../../types/dashboard';
import type {
  BusinessAnalyticsReport,
  Customer,
  Ingredient,
  Order,
} from '../../types/domain';
import { formatINR, formatQuantity, getIngredientStatus } from '../../utils/format';
import { Card, CardHeader } from '../../components/ui/Card';
import { Badge, StockStatusBadge } from '../../components/ui/Badge';
import { RevenueTrendChart } from '../../components/charts/RevenueTrendChart';
import { ChannelSplitChart } from '../../components/charts/ChannelSplitChart';
import { TopProductsChart } from '../../components/charts/TopProductsChart';

export interface DashboardWidgetDataContext {
  report: BusinessAnalyticsReport;
  orders: Order[];
  ingredients: Ingredient[];
  customers: Customer[];
}

/**
 * Trusted component renderer strictly keyed by whitelisted DashboardWidgetType.
 * Never evaluates user-supplied code, formulas, or raw HTML.
 */
export function DashboardWidgetRenderer({
  block,
  data,
}: {
  block: DashboardWidgetBlock;
  data: DashboardWidgetDataContext;
}) {
  const { report, orders, ingredients, customers } = data;
  const { props } = block;

  switch (block.type) {
    case 'RevenueOverview': {
      const points = report.dailyTrend.map((d) => ({
        label: d.date,
        grossSales: d.grossSales,
        netSales: d.netSales,
        orders: d.ordersCount,
      }));
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? report.rangeLabel}
            action={<Badge tone="primary">{report.rangeLabel}</Badge>}
          />
          <div className="p-4 space-y-4 flex-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)] flex items-center gap-1">
                  <IndianRupee className="h-3 w-3 text-[var(--color-primary)]" />
                  Gross Sales
                </div>
                <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                  {formatINR(report.summary.grossSales)}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  Net Sales (ex-GST)
                </div>
                <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                  {formatINR(report.summary.netSales)}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  Taxes Collected
                </div>
                <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                  {formatINR(report.summary.taxes)}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  Discounts &amp; Refunds
                </div>
                <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                  {formatINR(report.summary.discounts + report.summary.refunds)}
                </div>
              </div>
            </div>
            <RevenueTrendChart points={points} />
          </div>
        </Card>
      );
    }

    case 'OrderVolume': {
      const channels = report.byChannel.map((c) => ({
        channel: c.orderType,
        orders: c.ordersCount,
        sales: c.grossSales,
        sharePct: c.sharePct,
      }));
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? report.rangeLabel}
            action={
              <Badge tone="neutral">
                <ShoppingBag className="h-3 w-3 mr-1" />
                {report.summary.totalOrders} Active
              </Badge>
            }
          />
          <div className="p-4 space-y-4 flex-1">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)]">Active Orders</div>
                <div className="text-base font-semibold tabular-nums mt-0.5">
                  {report.summary.totalOrders}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)]">Avg Order Value</div>
                <div className="text-base font-semibold tabular-nums mt-0.5">
                  {formatINR(report.summary.avgOrderValue)}
                </div>
              </div>
              <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
                <div className="text-[11px] text-[var(--color-text-muted)]">Cancelled</div>
                <div className="text-base font-semibold tabular-nums mt-0.5">
                  {report.summary.cancelledOrders}
                </div>
              </div>
            </div>
            {props.showChannelMix !== false && <ChannelSplitChart channels={channels} />}
          </div>
        </Card>
      );
    }

    case 'TopProducts': {
      const maxItems = props.limit ?? 5;
      const totalRev = report.byProduct.reduce((sum, p) => sum + p.revenue, 0);
      const items = report.byProduct.slice(0, maxItems).map((p) => ({
        productId: p.productId,
        name: p.productName,
        sku: p.sku,
        category: p.categoryName,
        unitsSold: p.unitsSold,
        revenue: p.revenue,
        sharePct: totalRev > 0 ? Math.round((p.revenue / totalRev) * 1000) / 10 : 0,
      }));
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? `Top ${maxItems} SKUs by revenue`}
            action={
              <Link to="/analytics" className="text-xs font-medium text-[var(--color-primary)] hover:underline">
                Full Analytics
              </Link>
            }
          />
          <div className="p-4 flex-1">
            <TopProductsChart items={items} />
          </div>
        </Card>
      );
    }

    case 'LowStockAlerts': {
      const maxAlerts = props.limit ?? 6;
      const shortages = ingredients
        .filter((ing) => getIngredientStatus(ing) !== 'in_stock')
        .sort((a, b) => a.quantity - b.quantity)
        .slice(0, maxAlerts);
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? `${shortages.length} flagged ingredient(s)`}
            action={
              <Link to="/ingredients" className="text-xs font-medium text-[var(--color-primary)] hover:underline">
                Open Stock
              </Link>
            }
          />
          <div className="divide-y divide-[var(--color-border)] flex-1">
            {shortages.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
                All scoped ingredients are above reorder thresholds.
              </div>
            ) : (
              shortages.map((ing) => (
                <div
                  key={ing.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--color-text)] truncate flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--color-warning-text)] shrink-0" />
                      {ing.name}
                    </div>
                    <div className="text-[11px] text-[var(--color-text-muted)] tabular-nums">
                      On hand: {formatQuantity(ing.quantity, ing.unit)} · Reorder:{' '}
                      {formatQuantity(ing.reorderThreshold, ing.unit)}
                    </div>
                  </div>
                  <StockStatusBadge status={getIngredientStatus(ing)} />
                </div>
              ))
            )}
          </div>
        </Card>
      );
    }

    case 'BranchComparison': {
      const totalGross = report.byBranch.reduce((s, b) => s + b.grossSales, 0);
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? report.rangeLabel}
          />
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2 px-4 font-medium">Outlet</th>
                  <th className="py-2 px-3 font-medium text-right">Orders</th>
                  <th className="py-2 px-3 font-medium text-right">Gross Sales</th>
                  <th className="py-2 px-4 font-medium text-right">Mix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {report.byBranch.map((br) => {
                  const pct =
                    totalGross > 0 ? (br.grossSales / totalGross) * 100 : 0;
                  return (
                    <tr key={br.branchId} className="hover:bg-[var(--color-surface-subtle)]">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[var(--color-text)]">
                          {br.branchName}
                        </div>
                        <div className="text-[10px] font-mono text-[var(--color-text-muted)]">
                          {br.branchCode}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {br.ordersCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                        {formatINR(br.grossSales)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-[var(--color-text-muted)]">
                        {pct.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      );
    }

    case 'ProfitTrends': {
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? 'BOM COGS & profit performance'}
            action={
              <Badge tone="primary">
                <TrendingUp className="h-3 w-3 mr-1" />
                Food Cost {report.summary.foodCostPct.toFixed(1)}%
              </Badge>
            }
          />
          <div className="p-4 grid grid-cols-2 gap-3 flex-1">
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">Gross Profit</div>
              <div className="text-lg font-semibold text-[var(--color-primary)] tabular-nums mt-0.5">
                {formatINR(report.summary.grossProfit)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Net Sales - Refunds - COGS
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">COGS Estimate</div>
              <div className="text-lg font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                {formatINR(report.summary.cogsEstimate)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Recipe BOM weighted
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">Inventory Valuation</div>
              <div className="text-base font-semibold text-[var(--color-text)] tabular-nums mt-0.5">
                {formatINR(report.summary.inventoryValuation)}
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">Stock Wastage Cost</div>
              <div className="text-base font-semibold text-[var(--color-warning-text)] tabular-nums mt-0.5">
                {formatINR(report.summary.stockWastageValue)}
              </div>
            </div>
          </div>
        </Card>
      );
    }

    case 'KitchenPerformance': {
      const activeKds = orders.filter(
        (o) =>
          o.kitchenStatus === 'New' ||
          o.kitchenStatus === 'Preparing' ||
          o.kitchenStatus === 'Ready',
      );
      const countNew = activeKds.filter((o) => o.kitchenStatus === 'New').length;
      const countPrep = activeKds.filter((o) => o.kitchenStatus === 'Preparing').length;
      const countReady = activeKds.filter((o) => o.kitchenStatus === 'Ready').length;
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? 'Live kitchen ticket distribution'}
            action={
              <Link to="/kds" className="text-xs font-medium text-[var(--color-primary)] hover:underline flex items-center gap-1">
                <ChefHat className="h-3.5 w-3.5" />
                Open KDS
              </Link>
            }
          />
          <div className="p-4 grid grid-cols-3 gap-3 flex-1">
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">New Tickets</div>
              <div className="text-xl font-semibold text-[var(--color-info)] tabular-nums mt-0.5">
                {countNew}
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">Preparing</div>
              <div className="text-xl font-semibold text-[var(--color-warning-text)] tabular-nums mt-0.5">
                {countPrep}
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] text-[var(--color-text-muted)]">Ready / Expo</div>
              <div className="text-xl font-semibold text-[var(--color-primary)] tabular-nums mt-0.5">
                {countReady}
              </div>
            </div>
          </div>
        </Card>
      );
    }

    case 'CustomerMetrics': {
      const vipCount = customers.filter((c) => c.segment === 'vip').length;
      const optInCount = customers.filter((c) => c.marketingOptIn).length;
      const totalPts = customers.reduce((s, c) => s + c.pointsBalance, 0);
      return (
        <Card className="overflow-hidden h-full flex flex-col">
          <CardHeader
            title={props.title}
            subtitle={props.subtitle ?? 'Guest loyalty & consent'}
            action={
              <Link to="/customers" className="text-xs font-medium text-[var(--color-primary)] hover:underline flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                CRM Directory
              </Link>
            }
          />
          <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1">
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Guests</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {customers.length}
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">VIPs</div>
              <div className="text-base font-semibold text-[var(--color-primary)] tabular-nums mt-0.5">
                {vipCount}
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Opted In</div>
              <div className="text-base font-semibold text-[var(--color-success)] tabular-nums mt-0.5">
                {optInCount}
              </div>
            </div>
            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-2.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Loyalty Pts</div>
              <div className="text-base font-semibold tabular-nums mt-0.5">
                {totalPts.toLocaleString('en-IN')}
              </div>
            </div>
          </div>
        </Card>
      );
    }
  }
}
