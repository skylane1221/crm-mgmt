import { Printer } from 'lucide-react';
import type { Order } from '../../types/domain';
import {
  computeOrderItemTotal,
  formatDateTimeShort,
  formatINR,
} from '../../utils/format';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { PaymentStatusBadge } from '../../components/ui/Badge';

interface ReceiptModalProps {
  order: Order | null;
  businessName: string;
  businessLegalName: string;
  gstin?: string;
  branchLabel: string;
  isDemoMode: boolean;
  onClose: () => void;
}

export function ReceiptModal({
  order,
  businessName,
  businessLegalName,
  gstin,
  branchLabel,
  isDemoMode,
  onClose,
}: ReceiptModalProps) {
  if (!order) return null;

  return (
    <Modal
      open={Boolean(order)}
      onClose={onClose}
      maxWidthClass="max-w-md"
      title={`Tax Invoice / Receipt · ${order.orderNumber}`}
      subtitle={`${businessName} · ${branchLabel}`}
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.print()}
          >
            <Printer className="h-3.5 w-3.5" />
            Print Receipt
          </Button>
        </div>
      }
    >
      <div className="rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4 space-y-3 text-xs">
        <div className="text-center border-b border-dashed border-[var(--color-border-strong)] pb-3 space-y-0.5">
          <div className="text-sm font-semibold text-[var(--color-text)]">
            {businessLegalName || businessName}
          </div>
          <div className="text-[11px] text-[var(--color-text-subtle)]">
            {branchLabel}
          </div>
          {gstin && (
            <div className="text-[11px] font-mono text-[var(--color-text-muted)]">
              GSTIN: {gstin}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-y-1 text-[11px] border-b border-dashed border-[var(--color-border-strong)] pb-3">
          <div className="text-[var(--color-text-muted)]">Order No.</div>
          <div className="text-right font-semibold tabular-nums">
            {order.orderNumber}
          </div>

          <div className="text-[var(--color-text-muted)]">Date & Time</div>
          <div className="text-right tabular-nums">
            {formatDateTimeShort(order.createdAt)}
          </div>

          <div className="text-[var(--color-text-muted)]">Channel</div>
          <div className="text-right">
            {order.orderType} ({order.channelLabel})
          </div>

          <div className="text-[var(--color-text-muted)]">Customer</div>
          <div className="text-right">{order.customerName || 'Walk-in Guest'}</div>

          <div className="text-[var(--color-text-muted)]">Payment</div>
          <div className="text-right inline-flex items-center justify-end gap-1.5">
            <span className="uppercase font-medium text-[var(--color-text-subtle)]">
              {order.paymentMethod ?? 'cash'}
            </span>
            <PaymentStatusBadge status={order.paymentStatus} />
          </div>
        </div>

        <div className="space-y-2 border-b border-dashed border-[var(--color-border-strong)] pb-3">
          <div className="flex justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
            <span>Item</span>
            <span>Amount</span>
          </div>
          {order.items.map((item) => (
            <div key={item.id} className="space-y-0.5">
              <div className="flex justify-between gap-2">
                <div className="text-[var(--color-text)]">
                  <span className="font-semibold tabular-nums">{item.quantity}×</span>{' '}
                  {item.productName}
                  {item.variantName ? ` (${item.variantName})` : ''}
                </div>
                <div className="font-medium tabular-nums shrink-0">
                  {formatINR(computeOrderItemTotal(item), true)}
                </div>
              </div>
              {item.addons.length > 0 && (
                <div className="pl-4 text-[11px] text-[var(--color-text-muted)]">
                  + {item.addons.map((a) => a.name).join(', ')}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-1 text-xs">
          <div className="flex justify-between text-[var(--color-text-subtle)]">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatINR(order.subtotal, true)}</span>
          </div>
          {order.discountAmount > 0 && (
            <div className="flex justify-between text-[var(--color-success)]">
              <span>Discount</span>
              <span className="tabular-nums">
                −{formatINR(order.discountAmount, true)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-[var(--color-text-subtle)]">
            <span>GST Total</span>
            <span className="tabular-nums">{formatINR(order.taxAmount, true)}</span>
          </div>
          <div className="pt-1.5 border-t border-[var(--color-border)] flex justify-between text-sm font-semibold text-[var(--color-text)]">
            <span>Grand Total</span>
            <span className="tabular-nums">
              {formatINR(order.totalAmount, true)}
            </span>
          </div>
          {(order.refundedAmount ?? 0) > 0 && (
            <div className="flex justify-between text-[11px] text-[var(--color-danger)] font-medium">
              <span>Refunded</span>
              <span className="tabular-nums">
                −{formatINR(order.refundedAmount ?? 0, true)}
              </span>
            </div>
          )}
        </div>

        {isDemoMode && (
          <div className="pt-2 border-t border-dashed border-[var(--color-border-strong)] text-center text-[11px] text-[var(--color-warning-text)]">
            Demonstration receipt — no real payment transaction occurred.
          </div>
        )}
      </div>
    </Modal>
  );
}
