import type { ChannelMetric } from '../../services/dashboardAnalytics';
import type { OrderType } from '../../types/domain';
import { formatINR } from '../../utils/format';

const CHANNEL_COLORS: Record<OrderType, string> = {
  'Dine-In': '#315B45',
  Delivery: '#D9A441',
  Takeaway: '#5B7F6B',
};

export function ChannelSplitChart({
  channels,
}: {
  channels: ChannelMetric[];
}) {
  const totalSales = channels.reduce((sum, c) => sum + c.sales, 0);

  return (
    <div className="space-y-4">
      {/* Stacked proportional bar */}
      <div>
        <div className="flex h-3 w-full overflow-hidden rounded-[4px] bg-[var(--color-surface-subtle)] border border-[var(--color-border)]">
          {channels.map((ch) => {
            const widthPct = totalSales > 0 ? (ch.sales / totalSales) * 100 : 0;
            if (widthPct <= 0) return null;
            return (
              <div
                key={ch.channel}
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: CHANNEL_COLORS[ch.channel],
                }}
                title={`${ch.channel}: ${formatINR(ch.sales)} (${ch.sharePct}%)`}
              />
            );
          })}
        </div>
      </div>

      {/* Detailed channel rows */}
      <div className="space-y-3">
        {channels.map((ch) => (
          <div key={ch.channel} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-[2px] shrink-0"
                  style={{ backgroundColor: CHANNEL_COLORS[ch.channel] }}
                />
                <span className="font-medium text-[var(--color-text)]">
                  {ch.channel}
                </span>
                <span className="text-[11px] text-[var(--color-text-muted)] tabular-nums">
                  ({ch.orders} orders)
                </span>
              </div>
              <div className="flex items-center gap-2 tabular-nums">
                <span className="font-semibold text-[var(--color-text)]">
                  {formatINR(ch.sales)}
                </span>
                <span className="w-11 text-right text-[11px] text-[var(--color-text-muted)]">
                  {ch.sharePct.toFixed(1)}%
                </span>
              </div>
            </div>

            <div className="h-1.5 w-full rounded-[3px] bg-[var(--color-surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-[3px]"
                style={{
                  width: `${Math.min(100, ch.sharePct)}%`,
                  backgroundColor: CHANNEL_COLORS[ch.channel],
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
