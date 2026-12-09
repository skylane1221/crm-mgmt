import type { ReactNode } from 'react';
import type { KitchenStatus, PaymentStatus, StockStatus } from '../../types/domain';

export type BadgeTone =
  | 'neutral'
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral:
    'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border-[var(--color-border)]',
  primary:
    'bg-[var(--color-primary-soft)] text-[var(--color-primary)] border-[var(--color-primary-border)]',
  success:
    'bg-[var(--color-success-soft)] text-[var(--color-success)] border-[var(--color-success-border)]',
  warning:
    'bg-[var(--color-warning-soft)] text-[var(--color-warning-text)] border-[var(--color-warning-border)]',
  danger:
    'bg-[var(--color-danger-soft)] text-[var(--color-danger)] border-[var(--color-danger-border)]',
  info:
    'bg-[var(--color-info-soft)] text-[var(--color-info)] border-[var(--color-info-border)]',
};

export function Badge({
  children,
  tone = 'neutral',
  className = '',
  dot = false,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${TONE_STYLES[tone]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-current opacity-85"
        />
      )}
      {children}
    </span>
  );
}

export function StockStatusBadge({ status }: { status: StockStatus }) {
  if (status === 'out_of_stock') {
    return (
      <Badge tone="danger" dot>
        Out of Stock
      </Badge>
    );
  }
  if (status === 'low_stock') {
    return (
      <Badge tone="warning" dot>
        Low Stock
      </Badge>
    );
  }
  return (
    <Badge tone="success" dot>
      In Stock
    </Badge>
  );
}

export function KitchenStatusBadge({ status }: { status: KitchenStatus }) {
  switch (status) {
    case 'New':
      return (
        <Badge tone="info" dot>
          New
        </Badge>
      );
    case 'Preparing':
      return (
        <Badge tone="warning" dot>
          Preparing
        </Badge>
      );
    case 'Ready':
      return (
        <Badge tone="primary" dot>
          Ready
        </Badge>
      );
    case 'Completed':
      return (
        <Badge tone="success" dot>
          Completed
        </Badge>
      );
    case 'Cancelled':
      return (
        <Badge tone="danger" dot>
          Cancelled
        </Badge>
      );
  }
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  switch (status) {
    case 'Paid':
      return <Badge tone="success">Paid</Badge>;
    case 'Pending':
      return <Badge tone="warning">Pending</Badge>;
    case 'Partially_Paid':
      return <Badge tone="warning" dot>Part Refunded</Badge>;
    case 'Refunded':
      return <Badge tone="neutral">Refunded</Badge>;
    case 'Failed':
      return <Badge tone="danger" dot>Failed</Badge>;
  }
}
