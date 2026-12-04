import type { ReactNode } from 'react';
import { Badge } from './Badge';

export function PageHeader({
  title,
  subtitle,
  demoBadgeLabel = 'Demonstration Data · INR',
  actions,
}: {
  title: string;
  subtitle?: string;
  demoBadgeLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-[var(--color-text)]">
            {title}
          </h1>
          {demoBadgeLabel && (
            <Badge tone="neutral" className="font-normal">
              {demoBadgeLabel}
            </Badge>
          )}
        </div>
        {subtitle && (
          <p className="text-[13px] text-[var(--color-text-muted)] mt-0.5">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
}
