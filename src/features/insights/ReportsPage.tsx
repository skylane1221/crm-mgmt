import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { resolveAnalyticsDateWindow } from '../../services/analytics/analyticsReportService';
import { exportCsvRows } from '../../utils/csv';
import { formatDateTimeShort, formatINR, getIngredientStatus } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DataStateNotice } from '../../components/ui/DataStateNotice';
import { DateRangeFilterBar } from '../../components/ui/DateRangeFilterBar';
import { useAnalyticsReportData } from './useAnalyticsReportData';

type ReportPackId = 'daily_sales' | 'orders_register' | 'product_margin' | 'inventory_valuation';

const REPORT_PACKS: Array<{
  id: ReportPackId;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'daily_sales',
    title: 'Daily Sales & Tax Register',
    subtitle: 'Date-wise gross sales, ex-GST net revenue, and order counts',
  },
  {
    id: 'orders_register',
    title: 'Orders Settlement Register',
    subtitle: 'Order-level GST breakdown, payment method, and status audit',
  },
  {
    id: 'product_margin',
    title: 'Product Margin & Food Cost',
    subtitle: 'SKU units sold, COGS estimate, gross profit & food cost %',
  },
  {
    id: 'inventory_valuation',
    title: 'Inventory Valuation & Stock Register',
    subtitle: 'Scoped on-hand balances, unit costs, valuation & status',
  },
];

export function ReportsPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    businessBranches,
    scopedOrders,
    scopedIngredients,
    dateFilter,
    setDateFilter,
  } = useFoodos();

  const { loading, report, error, refresh } = useAnalyticsReportData(true);
  const [selectedPack, setSelectedPack] = useState<ReportPackId>('daily_sales');
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const branchNameMap = useMemo(
    () => new Map(businessBranches.map((b) => [b.id, `${b.name} (${b.code})`])),
    [businessBranches],
  );

  const windowOrders = useMemo(() => {
    const { startIso, endIso } = resolveAnalyticsDateWindow(dateFilter);
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    return scopedOrders.filter((o) => {
      const ts = new Date(o.createdAt).getTime();
      return ts >= startMs && ts <= endMs;
    });
  }, [dateFilter, scopedOrders]);

  const handleDownloadCsv = () => {
    const dateTag = new Date().toISOString().slice(0, 10);

    if (selectedPack === 'daily_sales') {
      const rows = (report?.dailyTrend ?? []).map((d) => [
        d.date,
        d.ordersCount,
        d.grossSales,
        d.netSales,
      ]);
      const filename = `foodos-daily-sales-${dateTag}.csv`;
      exportCsvRows(
        filename,
        ['Date', 'Orders Count', 'Gross Sales (INR)', 'Net Sales ex-GST (INR)'],
        rows,
      );
      setDownloadNotice(`Downloaded ${filename} (${rows.length} rows).`);
      return;
    }

    if (selectedPack === 'orders_register') {
      const rows = windowOrders.map((o) => [
        o.orderNumber,
        formatDateTimeShort(o.createdAt),
        branchNameMap.get(o.branchId) ?? o.branchId,
        o.orderType,
        o.paymentMethod,
        o.paymentStatus,
        o.kitchenStatus,
        o.subtotal,
        o.discountAmount,
        o.taxAmount,
        o.totalAmount,
        o.refundedAmount ?? 0,
      ]);
      const filename = `foodos-orders-register-${dateTag}.csv`;
      exportCsvRows(
        filename,
        [
          'Order Number',
          'Timestamp',
          'Outlet',
          'Channel',
          'Payment Method',
          'Payment Status',
          'Kitchen Status',
          'Subtotal (INR)',
          'Discount (INR)',
          'GST Tax (INR)',
          'Total (INR)',
          'Refunded (INR)',
        ],
        rows,
      );
      setDownloadNotice(`Downloaded ${filename} (${rows.length} orders).`);
      return;
    }

    if (selectedPack === 'product_margin') {
      const rows = (report?.byProduct ?? []).map((p) => [
        p.sku,
        p.productName,
        p.categoryName,
        p.unitsSold,
        p.revenue,
        p.cogs,
        p.grossProfit,
        p.foodCostPct,
      ]);
      const filename = `foodos-product-margins-${dateTag}.csv`;
      exportCsvRows(
        filename,
        [
          'SKU',
          'Product',
          'Category',
          'Units Sold',
          'Revenue (INR)',
          'COGS Estimate (INR)',
          'Gross Profit (INR)',
          'Food Cost %',
        ],
        rows,
      );
      setDownloadNotice(`Downloaded ${filename} (${rows.length} SKUs).`);
      return;
    }

    const invRows = scopedIngredients.map((ing) => [
      ing.sku,
      ing.name,
      ing.category,
      branchNameMap.get(ing.branchId) ?? ing.branchId,
      ing.quantity,
      ing.unit,
      ing.reorderThreshold,
      ing.unitCost,
      Math.round(ing.quantity * ing.unitCost * 100) / 100,
      getIngredientStatus(ing),
    ]);
    const filename = `foodos-inventory-register-${dateTag}.csv`;
    exportCsvRows(
      filename,
      [
        'SKU',
        'Ingredient',
        'Category',
        'Outlet',
        'On Hand',
        'Unit',
        'Reorder Threshold',
        'Unit Cost (INR)',
        'Valuation (INR)',
        'Stock Status',
      ],
      invRows,
    );
    setDownloadNotice(`Downloaded ${filename} (${invRows.length} items).`);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports & Accounting Exports"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        } · Audit-ready registers & sanitized CSV downloads`}
        demoBadgeLabel={
          dataMode === 'supabase'
            ? 'Supabase Live Reporting'
            : 'Computed Report Packs · CSV Safe'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/analytics">
              <Button variant="secondary" size="sm">
                <BarChart3 className="h-3.5 w-3.5" />
                Analytics View
              </Button>
            </Link>
            <Button variant="primary" size="sm" onClick={handleDownloadCsv}>
              <Download className="h-3.5 w-3.5" />
              Download CSV
            </Button>
          </div>
        }
      />

      <DateRangeFilterBar
        dateFilter={dateFilter}
        onChange={setDateFilter}
        rightNote={
          report
            ? `${report.rangeLabel} · ${report.summary.totalOrders} active orders`
            : undefined
        }
      />

      <DataStateNotice
        loading={loading && !report}
        error={error}
        onRetry={refresh}
        loadingLabel="Preparing downloadable report registers..."
      />

      {downloadNotice && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--color-primary)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {downloadNotice}
          </span>
          <button
            type="button"
            onClick={() => setDownloadNotice(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Report Pack Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {REPORT_PACKS.map((pack) => {
          const active = selectedPack === pack.id;
          return (
            <button
              key={pack.id}
              type="button"
              onClick={() => setSelectedPack(pack.id)}
              className={`text-left rounded-[8px] border p-3.5 transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]'
                  : 'border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <FileSpreadsheet
                  className={`h-4 w-4 ${
                    active ? 'text-[var(--color-primary)]' : 'text-[var(--color-text-muted)]'
                  }`}
                />
                {active && <Badge tone="primary">Selected</Badge>}
              </div>
              <div className="text-xs font-semibold text-[var(--color-text)] mt-2">
                {pack.title}
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5 leading-snug">
                {pack.subtitle}
              </div>
            </button>
          );
        })}
      </div>

      {/* Live Preview Table */}
      <Card className="overflow-hidden">
        <CardHeader
          title={REPORT_PACKS.find((p) => p.id === selectedPack)?.title ?? 'Report Preview'}
          subtitle="Formula-injection safe CSV export with exact decimal precision"
          action={
            <Button variant="secondary" size="sm" onClick={handleDownloadCsv}>
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          }
        />

        {selectedPack === 'daily_sales' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium text-right">Orders</th>
                  <th className="py-2.5 px-3 font-medium text-right">Gross Sales</th>
                  <th className="py-2.5 px-4 font-medium text-right">Net Sales (ex-GST)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {(report?.dailyTrend ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[var(--color-text-muted)]">
                      No daily sales entries in this date range.
                    </td>
                  </tr>
                ) : (
                  (report?.dailyTrend ?? []).map((d) => (
                    <tr key={d.date} className="hover:bg-[var(--color-surface-subtle)]">
                      <td className="py-2.5 px-4 font-medium text-[var(--color-text)] tabular-nums">
                        {d.date}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {d.ordersCount}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                        {formatINR(d.grossSales)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums text-[var(--color-text-subtle)]">
                        {formatINR(d.netSales)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {selectedPack === 'orders_register' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Order #</th>
                  <th className="py-2.5 px-3 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Outlet · Channel</th>
                  <th className="py-2.5 px-3 font-medium">Payment</th>
                  <th className="py-2.5 px-3 font-medium text-right">Discount</th>
                  <th className="py-2.5 px-3 font-medium text-right">Tax</th>
                  <th className="py-2.5 px-4 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {windowOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--color-text-muted)]">
                      No orders in selected date range.
                    </td>
                  </tr>
                ) : (
                  windowOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-[var(--color-surface-subtle)]">
                      <td className="py-2.5 px-4 font-semibold tabular-nums">
                        {ord.orderNumber}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                        {formatDateTimeShort(ord.createdAt)}
                      </td>
                      <td className="py-2.5 px-3">
                        {branchNameMap.get(ord.branchId) ?? ord.branchId} · {ord.orderType}
                      </td>
                      <td className="py-2.5 px-3 capitalize">
                        {ord.paymentMethod} ({ord.paymentStatus})
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatINR(ord.discountAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatINR(ord.taxAmount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                        {formatINR(ord.totalAmount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {selectedPack === 'product_margin' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">SKU · Product</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium text-right">Units</th>
                  <th className="py-2.5 px-3 font-medium text-right">Revenue</th>
                  <th className="py-2.5 px-3 font-medium text-right">COGS</th>
                  <th className="py-2.5 px-3 font-medium text-right">Gross Profit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Food Cost %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {(report?.byProduct ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--color-text-muted)]">
                      No SKU transactions in selected date window.
                    </td>
                  </tr>
                ) : (
                  (report?.byProduct ?? []).map((p) => (
                    <tr key={p.productId} className="hover:bg-[var(--color-surface-subtle)]">
                      <td className="py-2.5 px-4">
                        <span className="font-medium text-[var(--color-text)]">
                          {p.productName}
                        </span>{' '}
                        <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                          ({p.sku})
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--color-text-subtle)]">
                        {p.categoryName}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {p.unitsSold}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                        {formatINR(p.revenue)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatINR(p.cogs)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-[var(--color-primary)] tabular-nums">
                        {formatINR(p.grossProfit)}
                      </td>
                      <td className="py-2.5 px-4 text-right tabular-nums">
                        {p.foodCostPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {selectedPack === 'inventory_valuation' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">SKU · Ingredient</th>
                  <th className="py-2.5 px-3 font-medium">Outlet</th>
                  <th className="py-2.5 px-3 font-medium text-right">On Hand</th>
                  <th className="py-2.5 px-3 font-medium text-right">Unit Cost</th>
                  <th className="py-2.5 px-3 font-medium text-right">Valuation</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {scopedIngredients.map((ing) => (
                  <tr key={ing.id} className="hover:bg-[var(--color-surface-subtle)]">
                    <td className="py-2.5 px-4">
                      <span className="font-medium text-[var(--color-text)]">
                        {ing.name}
                      </span>{' '}
                      <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                        ({ing.sku})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-subtle)]">
                      {branchNameMap.get(ing.branchId) ?? ing.branchId}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {ing.quantity} {ing.unit}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatINR(ing.unitCost)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums">
                      {formatINR(ing.quantity * ing.unitCost)}
                    </td>
                    <td className="py-2.5 px-4 capitalize">
                      {getIngredientStatus(ing).replace('_', ' ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
