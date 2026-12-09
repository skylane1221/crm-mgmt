import type { DateFilterState } from '../../types/domain';
import { Card } from './Card';

const DATE_OPTIONS: Array<{ value: DateFilterState['preset']; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

export function DateRangeFilterBar({
  dateFilter,
  onChange,
  rightNote,
}: {
  dateFilter: DateFilterState;
  onChange: (next: DateFilterState) => void;
  rightNote?: string;
}) {
  return (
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
              onClick={() => onChange({ ...dateFilter, preset: opt.value })}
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
                onChange({ ...dateFilter, customStart: e.target.value })
              }
              className="h-7.5 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
            <span className="text-[var(--color-text-muted)]">to</span>
            <input
              type="date"
              aria-label="Custom end date"
              value={dateFilter.customEnd}
              onChange={(e) =>
                onChange({ ...dateFilter, customEnd: e.target.value })
              }
              className="h-7.5 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>
        )}
        {rightNote && (
          <span className="text-[11px] text-[var(--color-text-muted)]">
            {rightNote}
          </span>
        )}
      </div>
    </Card>
  );
}
