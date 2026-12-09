import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  FileBarChart,
  HelpCircle,
  Search,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { METRIC_DEFINITIONS } from '../../services/analytics/analyticsReportService';
import { formatINR } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataStateNotice } from '../../components/ui/DataStateNotice';
import { DateRangeFilterBar } from '../../components/ui/DateRangeFilterBar';
import { RevenueTrendChart } from '../../components/charts/RevenueTrendChart';
import { ChannelSplitChart } from '../../components/charts/ChannelSplitChart';
import { TopProductsChart } from '../../components/charts/TopProductsChart';
import { useAnalyticsReportData } from './useAnalyticsReportData';

export function AnalyticsPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    activeBranchIds,
    dateFilter,
    setDateFilter,
  } = useFoodos();

  const { loading, report, error, refresh } = useAnalyticsReportData(true);
  const [productSearch, setProductSearch] = useState('');
  const [definitionsOpen, setDefinitionsOpen] = useState(false);

  const branchLabel = selectedBranch
    ? `${selectedBranch.name} (${selectedBranch.code})`
    : `All ${activeBranchIds.length} outlets`;

  const trendPoints = useMemo(
    () =>
      (report?.dailyTrend ?? []).map((row) => ({
        label: row.date,
        grossSales: row.grossSales,
        netSales: row.netSales,
        orders: row.ordersCount,
      })),
    [report],
  );

  const channelPoints = useMemo(
    () =>
      (report?.byChannel ?? []).map((c) => ({
        channel: c.orderType,
        orders: c.ordersCount,
        sales: c.grossSales,
        sharePct: c.sharePct,
      })),
    [report],
  );

  const topProductPoints = useMemo(() => {
    const list = report?.byProduct ?? [];
    const totalRev = list.reduce((sum, p) => sum + p.revenue, 0);
    return list.slice(0, 6).map((p) => ({
      productId: p.productId,
      name: p.productName,
      sku: p.sku,
      category: p.categoryName,
      unitsSold: p.unitsSold,
      revenue: p.revenue,
      sharePct: totalRev > 0 ? Math.round((p.revenue / totalRev) * 1000) / 10 : 0,
    }));
  }, [report]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const rows = report?.byProduct ?? [];
    if (!q) return rows;
    return rows.filter(
      (p) =>
        p.productName.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q),
    );
  }, [productSearch, report]);

  const totalBranchGross = useMemo(
    () => (report?.byBranch ?? []).reduce((sum, b) => sum + b.grossSales, 0),
    [report],
  );

  const summary = report?.summary;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Analytics & Unit Economics"
        subtitle={`${selectedBusiness.name} · ${branchLabel}`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Live RPC Analytics'
            : 'Computed From Live Workspace Records'
        }
        actions={
          <Link to="/reports">
            <Button variant="primary" size="sm">
              <FileBarChart className="h-3.5 w-3.5" />
              Export CSV Reports
            </Button>
          </Link>
        }
      />

      <DateRangeFilterBar
        dateFilter={dateFilter}
        onChange={setDateFilter}
        rightNote={
          report
            ? `${report.rangeLabel} · Source: ${
                report.source === 'supabase_rpc'
                  ? 'PostgreSQL RPC'
                  : 'Deterministic Ledger Calculator'
              }`
            : undefined
        }
      />

      <DataStateNotice
        loading={loading && !report}
        error={error}
        onRetry={refresh}
        loadingLabel="Calculating business performance analytics..."
      />

      {summary && (
        <>
          {/* Section 10.4 Comprehensive KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Gross Sales</div>
              <div className="text-[20px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.grossSales)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 tabular-nums">
                {summary.totalOrders} orders ({summary.cancelledOrders} cancelled)
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Net Sales</div>
              <div className="text-[20px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.netSales)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Excl. GST &amp; discounts
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Taxes Collected</div>
              <div className="text-[20px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.taxes)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 tabular-nums">
                Discounts: {formatINR(summary.discounts)}
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Refunds Issued</div>
              <div className="text-[20px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.refunds)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 tabular-nums">
                AOV: {formatINR(summary.avgOrderValue)}
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Gross Profit</div>
              <div className="text-[20px] font-semibold text-[var(--color-primary)] tabular-nums mt-1">
                {formatINR(summary.grossProfit)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 tabular-nums">
                Food Cost: {summary.foodCostPct.toFixed(1)}%
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">COGS Estimate</div>
              <div className="text-[18px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.cogsEstimate)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Recipe BOM + catalog cost
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Food Cost %</div>
              <div className="text-[18px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {summary.foodCostPct.toFixed(1)}%
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                COGS / Net Sales
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Average Order Value</div>
              <div className="text-[18px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.avgOrderValue)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Gross Sales / Active Orders
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Inventory Valuation</div>
              <div className="text-[18px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                {formatINR(summary.inventoryValuation)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Scoped on-hand stock
              </div>
            </Card>
            <Card className="p-3.5">
              <div className="text-[11px] text-[var(--color-text-muted)]">Stock Wastage Cost</div>
              <div className="text-[18px] font-semibold text-[var(--color-warning-text)] tabular-nums mt-1">
                {formatINR(summary.stockWastageValue)}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Spoilage / waste in range
              </div>
            </Card>
          </div>

          {/* Charts Row */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <Card className="xl:col-span-7 flex flex-col">
              <CardHeader
                title="Revenue Trend"
                subtitle={`${report.rangeLabel} · Daily Gross vs Net Sales (INR)`}
                action={<Badge tone="primary">{report.rangeLabel}</Badge>}
              />
              <div className="p-4 flex-1">
                <RevenueTrendChart points={trendPoints} />
              </div>
            </Card>

            <Card className="xl:col-span-5 flex flex-col">
              <CardHeader
                title="Order Channel Mix & Top SKUs"
                subtitle="Channel revenue share and top performers"
              />
              <div className="p-4 flex-1 flex flex-col justify-between gap-5">
                <ChannelSplitChart channels={channelPoints} />
                <div className="pt-3 border-t border-[var(--color-border)]">
                  <h3 className="text-xs font-semibold text-[var(--color-text)] mb-2.5">
                    Top Revenue Drivers
                  </h3>
                  <TopProductsChart items={topProductPoints.slice(0, 4)} />
                </div>
              </div>
            </Card>
          </div>

          {/* Orders per Branch + Category Performance */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <Card className="xl:col-span-6 overflow-hidden">
              <CardHeader
                title="Orders & Revenue per Branch"
                subtitle={`Multi-outlet performance · ${report.rangeLabel}`}
              />
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                      <th className="py-2.5 px-4 font-medium">Outlet</th>
                      <th className="py-2.5 px-3 font-medium text-right">Orders</th>
                      <th className="py-2.5 px-3 font-medium text-right">Gross Sales</th>
                      <th className="py-2.5 px-3 font-medium text-right">Net Sales</th>
                      <th className="py-2.5 px-4 font-medium text-right">Mix</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {report.byBranch.map((br) => {
                      const share =
                        totalBranchGross > 0
                          ? (br.grossSales / totalBranchGross) * 100
                          : 0;
                      return (
                        <tr
                          key={br.branchId}
                          className="hover:bg-[var(--color-surface-subtle)]"
                        >
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-[var(--color-text)]">
                              {br.branchName}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                              {br.branchCode}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {br.ordersCount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                            {formatINR(br.grossSales)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-[var(--color-text-subtle)]">
                            {formatINR(br.netSales)}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-[var(--color-text-muted)]">
                            {share.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="xl:col-span-6 overflow-hidden">
              <CardHeader
                title="Category Performance"
                subtitle="Revenue distribution across menu categories"
              />
              {report.byCategory.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
                  No category sales recorded in the selected date window.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                        <th className="py-2.5 px-4 font-medium">Category</th>
                        <th className="py-2.5 px-3 font-medium text-right">Units Sold</th>
                        <th className="py-2.5 px-3 font-medium text-right">Revenue</th>
                        <th className="py-2.5 px-4 font-medium text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border)]">
                      {report.byCategory.map((cat) => (
                        <tr
                          key={cat.categoryName}
                          className="hover:bg-[var(--color-surface-subtle)]"
                        >
                          <td className="py-2.5 px-4 font-medium text-[var(--color-text)]">
                            {cat.categoryName}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums">
                            {cat.unitsSold}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                            {formatINR(cat.revenue)}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-[var(--color-text-muted)]">
                            {cat.sharePct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {/* Product Performance & Food Cost Matrix */}
          <Card className="overflow-hidden">
            <CardHeader
              title="Product Performance & Gross Margin"
              subtitle="Item-level revenue, BOM/cost COGS, gross profit & food cost percentage"
              action={
                <div className="relative w-56">
                  <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Filter products..."
                    aria-label="Filter product analytics"
                    className="w-full h-8 pl-8 pr-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                  />
                </div>
              }
            />
            {filteredProducts.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--color-text-muted)]">
                No product sales recorded in this date filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                      <th className="py-2.5 px-4 font-medium">Product</th>
                      <th className="py-2.5 px-3 font-medium">Category</th>
                      <th className="py-2.5 px-3 font-medium text-right">Units</th>
                      <th className="py-2.5 px-3 font-medium text-right">Revenue</th>
                      <th className="py-2.5 px-3 font-medium text-right">Est. COGS</th>
                      <th className="py-2.5 px-3 font-medium text-right">Gross Profit</th>
                      <th className="py-2.5 px-4 font-medium text-right">Food Cost %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {filteredProducts.map((item) => (
                      <tr
                        key={item.productId}
                        className="hover:bg-[var(--color-surface-subtle)]"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-[var(--color-text)]">
                            {item.productName}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
                            {item.sku}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--color-text-subtle)]">
                          {item.categoryName}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums">
                          {item.unitsSold}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                          {formatINR(item.revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--color-text-subtle)]">
                          {formatINR(item.cogs)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-[var(--color-primary)] tabular-nums">
                          {formatINR(item.grossProfit)}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          <Badge
                            tone={
                              item.foodCostPct > 40
                                ? 'warning'
                                : item.foodCostPct > 0
                                  ? 'success'
                                  : 'neutral'
                            }
                          >
                            {item.foodCostPct.toFixed(1)}%
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Metric Formula Definitions Panel */}
          <Card className="overflow-hidden">
            <button
              type="button"
              onClick={() => setDefinitionsOpen((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[var(--color-surface-subtle)] cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text)]">
                <HelpCircle className="h-4 w-4 text-[var(--color-primary)]" />
                <span>Metric Calculation Definitions &amp; Audit Formulas</span>
              </div>
              {definitionsOpen ? (
                <ChevronUp className="h-4 w-4 text-[var(--color-text-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[var(--color-text-muted)]" />
              )}
            </button>

            {definitionsOpen && (
              <div className="border-t border-[var(--color-border)] divide-y divide-[var(--color-border)] text-xs">
                {METRIC_DEFINITIONS.map((def) => (
                  <div
                    key={def.metric}
                    className="px-4 py-2.5 grid grid-cols-1 md:grid-cols-12 gap-2"
                  >
                    <div className="md:col-span-3 font-semibold text-[var(--color-text)]">
                      {def.metric}
                    </div>
                    <div className="md:col-span-6 font-mono text-[11px] text-[var(--color-text-subtle)]">
                      {def.formula}
                    </div>
                    <div className="md:col-span-3 text-[11px] text-[var(--color-text-muted)] md:text-right">
                      Source: {def.source}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
