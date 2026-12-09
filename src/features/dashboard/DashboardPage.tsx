import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  ChefHat,
  CreditCard,
  IndianRupee,
  LayoutGrid,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import { ROLE_DEFINITIONS } from '../../services/auth/authorizationService';
import type { ReactNode } from 'react';
import { computeDashboardMetrics, type DashboardMetrics } from '../../services/dashboardAnalytics';
import { DataStateNotice } from '../../components/ui/DataStateNotice';
import { DateRangeFilterBar } from '../../components/ui/DateRangeFilterBar';
import { useAnalyticsReportData } from '../insights/useAnalyticsReportData';
import type { DatePreset } from '../../types/domain';
import {
  formatINR,
  formatQuantity,
  formatRelativeTime,
  formatTimeShort,
  getIngredientStatus,
} from '../../utils/format';
import { Card, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  Badge,
  KitchenStatusBadge,
  PaymentStatusBadge,
  StockStatusBadge,
} from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { RevenueTrendChart } from '../../components/charts/RevenueTrendChart';
import { ChannelSplitChart } from '../../components/charts/ChannelSplitChart';
import { TopProductsChart } from '../../components/charts/TopProductsChart';

const DATE_OPTIONS: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

export function DashboardPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    activeBranchIds,
    dateFilter,
    orders,
    businessProducts,
    ingredients,
  } = useFoodos();
  const { getPermissionsForScope, getRoleForScope } = useAuthorization();

  const branchScope = selectedBranch ? selectedBranch.id : null;
  const effectivePerms = getPermissionsForScope(selectedBusiness.id, branchScope);
  const activeRoleCode = getRoleForScope(selectedBusiness.id, branchScope);
  const canViewAnalytics = effectivePerms.has('analytics.read');

  if (!canViewAnalytics) {
    const roleLabel = activeRoleCode
      ? ROLE_DEFINITIONS[activeRoleCode].name
      : 'Team Member';

    return (
      <div className="space-y-5">
        <PageHeader
          title="Operations Workspace"
          subtitle={`${selectedBusiness.name} · ${
            selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'Assigned Branches'
          }`}
          demoBadgeLabel={`Role: ${roleLabel}`}
        />

        <Card className="p-6 max-w-2xl space-y-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--color-text)]">
              Quick Operational Launchpad
            </h2>
            <p className="text-xs text-[var(--color-text-muted)] mt-1">
              Executive financial KPIs require <code className="font-mono">analytics.read</code> permission. Use your authorized station tools below.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {effectivePerms.has('pos.operate') && (
              <Link to="/pos">
                <Button variant="primary" size="md">
                  <CreditCard className="h-4 w-4" />
                  Open POS Terminal
                </Button>
              </Link>
            )}
            {effectivePerms.has('orders.read') && (
              <Link to="/orders">
                <Button variant="secondary" size="md">
                  <ShoppingBag className="h-4 w-4" />
                  View Orders
                </Button>
              </Link>
            )}
            {effectivePerms.has('kds.read') && (
              <Link to="/kds">
                <Button variant="secondary" size="md">
                  <ChefHat className="h-4 w-4" />
                  Kitchen Display System
                </Button>
              </Link>
            )}
            {effectivePerms.has('inventory.read') && (
              <Link to="/ingredients">
                <Button variant="secondary" size="md">
                  <Package className="h-4 w-4" />
                  Ingredients &amp; Stock
                </Button>
              </Link>
            )}
          </div>
        </Card>
      </div>
    );
  }

  if (dataMode === 'supabase') {
    return <LiveSupabaseDashboard />;
  }

  const metrics = computeDashboardMetrics({
    branchIds: activeBranchIds,
    dateFilter,
    orders,
    products: businessProducts,
    ingredients,
  });

  return <DashboardMetricsContent metrics={metrics} liveMode={false} />;
}

function LiveSupabaseDashboard() {
  const {
    selectedBusiness,
    selectedBranch,
    activeBranchIds,
    dateFilter,
    setDateFilter,
    scopedIngredients,
  } = useFoodos();
  const { loading, report, error, refresh } = useAnalyticsReportData(true);

  if (!report) {
    const branchScopeLabel = selectedBranch
      ? `${selectedBranch.name} (${selectedBranch.code})`
      : `All ${activeBranchIds.length} outlets`;
    return (
      <div className="space-y-5">
        <PageHeader
          title="Executive Operations Dashboard"
          subtitle={`${selectedBusiness.name} · ${branchScopeLabel}`}
          demoBadgeLabel="Supabase Live Telemetry · INR"
        />
        <DateRangeFilterBar
          dateFilter={dateFilter}
          onChange={setDateFilter}
          rightNote="Showing live database figures for this scope"
        />
        <DataStateNotice
          loading={loading}
          error={error}
          onRetry={refresh}
          loadingLabel="Loading live analytics metrics from Supabase..."
        />
      </div>
    );
  }

  const lowStockCount = scopedIngredients.filter(
    (i) => getIngredientStatus(i) === 'low_stock',
  ).length;
  const outOfStockCount = scopedIngredients.filter(
    (i) => getIngredientStatus(i) === 'out_of_stock',
  ).length;
  const totalProductRev = report.byProduct.reduce((sum, p) => sum + p.revenue, 0);

  const metrics: DashboardMetrics = {
    rangeLabel: report.rangeLabel,
    grossSales: report.summary.grossSales,
    netSales: report.summary.netSales,
    totalOrders: report.summary.totalOrders,
    avgOrderValue: report.summary.avgOrderValue,
    grossProfit: report.summary.grossProfit,
    grossMarginPct:
      report.summary.netSales > 0
        ? Math.round((report.summary.grossProfit / report.summary.netSales) * 1000) / 10
        : 0,
    lowStockCount,
    outOfStockCount,
    comparisonNote: `${report.summary.cancelledOrders} cancelled · ${report.rangeLabel}`,
    revenueTrend: report.dailyTrend.map((d) => ({
      label: d.date,
      grossSales: d.grossSales,
      netSales: d.netSales,
      orders: d.ordersCount,
    })),
    channelSplit: report.byChannel.map((c) => ({
      channel: c.orderType,
      orders: c.ordersCount,
      sales: c.grossSales,
      sharePct: c.sharePct,
    })),
    topProducts: report.byProduct.slice(0, 6).map((p) => ({
      productId: p.productId,
      name: p.productName,
      sku: p.sku,
      category: p.categoryName,
      unitsSold: p.unitsSold,
      revenue: p.revenue,
      sharePct:
        totalProductRev > 0
          ? Math.round((p.revenue / totalProductRev) * 1000) / 10
          : 0,
    })),
  };

  return (
    <DashboardMetricsContent
      metrics={metrics}
      liveMode
      notice={
        error ? (
          <DataStateNotice error={error} onRetry={refresh} />
        ) : undefined
      }
    />
  );
}

function DashboardMetricsContent({
  metrics,
  liveMode,
  notice,
}: {
  metrics: DashboardMetrics;
  liveMode: boolean;
  notice?: ReactNode;
}) {
  const {
    selectedBusiness,
    selectedBranch,
    activeBranchIds,
    dateFilter,
    setDateFilter,
    scopedIngredients,
    scopedOrders,
    scopedActivities,
  } = useFoodos();

  const lowStockItems = scopedIngredients
    .filter((ing) => getIngredientStatus(ing) !== 'in_stock')
    .sort((a, b) => a.quantity - b.quantity)
    .slice(0, 6);

  const recentOrders = scopedOrders.slice(0, 6);
  const recentActivities = scopedActivities.slice(0, 6);

  const branchScopeLabel = selectedBranch
    ? `${selectedBranch.name} (${selectedBranch.code})`
    : `All ${activeBranchIds.length} outlets`;

  const kpiCards = [
    {
      label: 'Gross Sales',
      value: formatINR(metrics.grossSales),
      note: `${metrics.rangeLabel} · Incl. GST`,
      icon: IndianRupee,
      tone: 'primary' as const,
    },
    {
      label: 'Net Sales',
      value: formatINR(metrics.netSales),
      note: 'After taxes & discounts',
      icon: Banknote,
      tone: 'neutral' as const,
    },
    {
      label: 'Total Orders',
      value: metrics.totalOrders.toLocaleString('en-IN'),
      note: metrics.comparisonNote,
      icon: ShoppingBag,
      tone: 'neutral' as const,
    },
    {
      label: 'Average Order Value',
      value: formatINR(metrics.avgOrderValue),
      note: 'Per active/paid ticket',
      icon: CreditCard,
      tone: 'neutral' as const,
    },
    {
      label: 'Gross Profit',
      value: formatINR(metrics.grossProfit),
      note: `${metrics.grossMarginPct}% estimated margin`,
      icon: TrendingUp,
      tone: 'primary' as const,
    },
    {
      label: 'Low Stock Items',
      value: String(metrics.lowStockCount + metrics.outOfStockCount),
      note: `${metrics.outOfStockCount} out · ${metrics.lowStockCount} low`,
      icon: AlertTriangle,
      tone:
        metrics.lowStockCount + metrics.outOfStockCount > 0
          ? ('warning' as const)
          : ('neutral' as const),
      linkTo: '/ingredients',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Executive Operations Dashboard"
        subtitle={`${selectedBusiness.name} · ${branchScopeLabel}`}
        demoBadgeLabel={
          liveMode
            ? 'Supabase Live Telemetry · INR'
            : 'Demonstration Data · Sample INR Metrics'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/pos">
              <Button variant="primary" size="sm">
                <CreditCard className="h-3.5 w-3.5" />
                Open POS
              </Button>
            </Link>
            <Link to="/kds">
              <Button variant="secondary" size="sm">
                <ChefHat className="h-3.5 w-3.5" />
                Kitchen Display
              </Button>
            </Link>
            <Link to="/custom-dashboard">
              <Button variant="secondary" size="sm">
                <LayoutGrid className="h-3.5 w-3.5" />
                Custom View
              </Button>
            </Link>
          </div>
        }
      />

      {/* Date Filter Bar */}
      <Card className="px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-[var(--color-text-muted)] mr-1.5">
            Period:
          </span>
          {DATE_OPTIONS.map((opt) => {
            const active = dateFilter.preset === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setDateFilter({ ...dateFilter, preset: opt.value })
                }
                className={`px-2.5 py-1 rounded-[5px] text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {dateFilter.preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Custom start date"
                value={dateFilter.customStart}
                onChange={(e) =>
                  setDateFilter({ ...dateFilter, customStart: e.target.value })
                }
                className="h-7.5 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
              <span className="text-[var(--color-text-muted)]">to</span>
              <input
                type="date"
                aria-label="Custom end date"
                value={dateFilter.customEnd}
                onChange={(e) =>
                  setDateFilter({ ...dateFilter, customEnd: e.target.value })
                }
                className="h-7.5 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>
          )}
          <span className="text-[11px] text-[var(--color-text-muted)]">
            {liveMode
              ? 'Showing live database figures for this business & branch scope'
              : 'Showing sample business figures for demonstration'}
          </span>
        </div>
      </Card>

      {notice}

      {/* 6 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3.5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          const cardBody = (
            <Card className="p-4 h-full flex flex-col justify-between hover:border-[var(--color-border-strong)] transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--color-text-muted)]">
                  {kpi.label}
                </span>
                <span
                  className={`h-7 w-7 rounded-[6px] flex items-center justify-center border ${
                    kpi.tone === 'warning'
                      ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning-text)] border-[var(--color-warning-border)]'
                      : kpi.tone === 'primary'
                        ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] border-[var(--color-primary-border)]'
                        : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)] border-[var(--color-border)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
              </div>

              <div className="mt-2.5">
                <div className="text-[22px] font-semibold tracking-tight text-[var(--color-text)] tabular-nums leading-7">
                  {kpi.value}
                </div>
                <div className="text-[11px] text-[var(--color-text-muted)] mt-1 leading-snug">
                  {kpi.note}
                </div>
              </div>
            </Card>
          );

          return kpi.linkTo ? (
            <Link key={kpi.label} to={kpi.linkTo} className="block">
              {cardBody}
            </Link>
          ) : (
            <div key={kpi.label}>{cardBody}</div>
          );
        })}
      </div>

      {/* Charts Row: Revenue Trend + Sales by Channel + Top Products */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Card className="xl:col-span-7 flex flex-col">
          <CardHeader
            title="Revenue Trend"
            subtitle={`${metrics.rangeLabel} · Gross vs Net Sales (INR)`}
            action={<Badge tone="primary">{metrics.rangeLabel}</Badge>}
          />
          <div className="p-4 flex-1">
            <RevenueTrendChart points={metrics.revenueTrend} />
          </div>
        </Card>

        <Card className="xl:col-span-5 flex flex-col">
          <CardHeader
            title="Sales by Order Channel"
            subtitle="Dine-In, Delivery & Takeaway mix"
          />
          <div className="p-4 flex-1 flex flex-col justify-between gap-5">
            <ChannelSplitChart channels={metrics.channelSplit} />
            <div className="pt-3 border-t border-[var(--color-border)]">
              <h3 className="text-xs font-semibold text-[var(--color-text)] mb-2.5">
                Top-Selling Products (Revenue)
              </h3>
              <TopProductsChart items={metrics.topProducts.slice(0, 4)} />
            </div>
          </div>
        </Card>
      </div>

      {/* Operational Tables & Panels Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Recent Orders Table */}
        <Card className="xl:col-span-7 overflow-hidden">
          <CardHeader
            title="Recent Orders"
            subtitle={
              liveMode
                ? 'Live orders synced via Supabase'
                : 'Live demo orders synced with POS and KDS'
            }
            action={
              <Link
                to="/orders"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-primary)] hover:underline"
              >
                View all orders
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Order ID</th>
                  <th className="py-2.5 px-3 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Channel</th>
                  <th className="py-2.5 px-3 font-medium">Items</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-3 font-medium">Payment</th>
                  <th className="py-2.5 px-4 font-medium">Kitchen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {recentOrders.map((ord) => (
                  <tr
                    key={ord.id}
                    className="hover:bg-[var(--color-surface-subtle)]"
                  >
                    <td className="py-2.5 px-4 font-semibold text-[var(--color-text)] tabular-nums whitespace-nowrap">
                      <Link
                        to="/orders"
                        className="hover:text-[var(--color-primary)] hover:underline"
                      >
                        {ord.orderNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                      {formatTimeShort(ord.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text)] whitespace-nowrap">
                      <div>{ord.orderType}</div>
                      <div className="text-[11px] text-[var(--color-text-muted)]">
                        {ord.channelLabel}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-subtle)] max-w-[200px] truncate">
                      {ord.items
                        .map((i) => `${i.quantity}× ${i.productName}`)
                        .join(', ')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[var(--color-text)] tabular-nums whitespace-nowrap">
                      {formatINR(ord.totalAmount)}
                    </td>
                    <td className="py-2.5 px-3">
                      <PaymentStatusBadge status={ord.paymentStatus} />
                    </td>
                    <td className="py-2.5 px-4">
                      <KitchenStatusBadge status={ord.kitchenStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Low-Stock Alerts Panel */}
        <Card className="xl:col-span-5 flex flex-col">
          <CardHeader
            title="Low-Stock Alerts"
            subtitle="Live branch ingredient threshold monitor"
            action={
              <Link
                to="/ingredients"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-primary)] hover:underline"
              >
                Manage stock
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="divide-y divide-[var(--color-border)] flex-1">
            {lowStockItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
                All ingredients in this scope are adequately stocked.
              </div>
            ) : (
              lowStockItems.map((ing) => {
                const status = getIngredientStatus(ing);
                return (
                  <div
                    key={ing.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Package className="h-3.5 w-3.5 text-[var(--color-text-muted)] shrink-0" />
                        <span className="text-xs font-medium text-[var(--color-text)] truncate">
                          {ing.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 pl-5.5 tabular-nums">
                        On hand:{' '}
                        <span className="font-medium text-[var(--color-text)]">
                          {formatQuantity(ing.quantity, ing.unit)}
                        </span>{' '}
                        · Reorder at{' '}
                        {formatQuantity(ing.reorderThreshold, ing.unit)}
                      </div>
                    </div>
                    <StockStatusBadge status={status} />
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Bottom Row: Top Products Table + Recent Business Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Card className="xl:col-span-6 overflow-hidden">
          <CardHeader
            title="Top Products Breakdown"
            subtitle={`Ranked by revenue · ${metrics.rangeLabel}`}
            action={
              <Link
                to="/menu"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-primary)] hover:underline"
              >
                Open menu
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Product</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium text-right">Units</th>
                  <th className="py-2.5 px-3 font-medium text-right">Revenue</th>
                  <th className="py-2.5 px-4 font-medium text-right">Mix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {metrics.topProducts.map((item) => (
                  <tr
                    key={item.productId}
                    className="hover:bg-[var(--color-surface-subtle)]"
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-[var(--color-text)]">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[var(--color-text-muted)]">
                        {item.sku}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-subtle)]">
                      {item.category}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-[var(--color-text)]">
                      {item.unitsSold}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-[var(--color-text)]">
                      {formatINR(item.revenue)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-[var(--color-text-muted)]">
                      {item.sharePct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="xl:col-span-6 flex flex-col">
          <CardHeader
            title="Recent Business Activity"
            subtitle="Real-time operational log across POS, Kitchen, Menu & Stock"
          />
          <div className="divide-y divide-[var(--color-border)] flex-1">
            {recentActivities.map((act) => (
              <div
                key={act.id}
                className="px-4 py-2.5 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge
                      tone={
                        act.category === 'order'
                          ? 'primary'
                          : act.category === 'kitchen'
                            ? 'info'
                            : act.category === 'inventory'
                              ? 'warning'
                              : 'neutral'
                      }
                    >
                      {act.category}
                    </Badge>
                    <span className="text-xs font-medium text-[var(--color-text)] truncate">
                      {act.title}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
                    {act.detail} · by {act.actor}
                  </div>
                </div>
                <span className="text-[11px] text-[var(--color-text-muted)] shrink-0 tabular-nums">
                  {formatRelativeTime(act.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
