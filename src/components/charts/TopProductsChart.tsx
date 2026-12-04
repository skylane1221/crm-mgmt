import type { TopProductMetric } from '../../services/dashboardAnalytics';
import { formatINR } from '../../utils/format';

export function TopProductsChart({
  items,
}: {
  items: TopProductMetric[];
}) {
  if (items.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-[var(--color-text-muted)]">
        No product sales recorded for this selection.
      </div>
    );
  }

  const maxRev = Math.max(1, ...items.map((i) => i.revenue));

  return (
    <div className="space-y-3">
      {items.map((item, idx) => {
        const widthPct = Math.max(4, (item.revenue / maxRev) * 100);
        return (
          <div key={item.productId} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-4 text-[11px] font-semibold text-[var(--color-text-muted)] tabular-nums">
                  {idx + 1}.
                </span>
                <span className="font-medium text-[var(--color-text)] truncate">
                  {item.name}
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                <span className="text-[11px] text-[var(--color-text-muted)]">
                  {item.unitsSold} sold
                </span>
                <span className="font-semibold text-[var(--color-text)]">
                  {formatINR(item.revenue)}
                </span>
              </div>
            </div>

            <div className="pl-6">
              <div className="h-2 w-full rounded-[3px] bg-[var(--color-surface-subtle)] border border-[var(--color-border)] overflow-hidden">
                <div
                  className="h-full rounded-[2px] bg-[var(--color-primary)]"
                  style={{
                    width: `${widthPct}%`,
                    opacity: idx === 0 ? 1 : Math.max(0.45, 0.9 - idx * 0.1),
                  }}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
