import { ChefHat, Clock, MapPin, User } from 'lucide-react';
import type { KitchenStatus, Order, PaymentStatus } from '../../types/domain';
import {
  computeOrderItemTotal,
  formatDateTimeShort,
  formatINR,
} from '../../utils/format';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import {
  Badge,
  KitchenStatusBadge,
  PaymentStatusBadge,
} from '../../components/ui/Badge';

interface OrderDetailDrawerProps {
  order: Order | null;
  branchLabel: string;
  canUpdateKitchen?: boolean;
  canCancelOrder?: boolean;
  canRefundOrder?: boolean;
  onClose: () => void;
  onUpdateKitchenStatus: (orderId: string, status: KitchenStatus) => void;
  onUpdatePaymentStatus: (orderId: string, status: PaymentStatus) => void;
}

export function OrderDetailDrawer({
  order,
  branchLabel,
  canUpdateKitchen = true,
  canCancelOrder = true,
  canRefundOrder = true,
  onClose,
  onUpdateKitchenStatus,
  onUpdatePaymentStatus,
}: OrderDetailDrawerProps) {
  if (!order) return null;

  const canCancel =
    canCancelOrder &&
    order.kitchenStatus !== 'Completed' &&
    order.kitchenStatus !== 'Cancelled';

  return (
    <Modal
      open={Boolean(order)}
      onClose={onClose}
      variant="drawer"
      maxWidthClass="max-w-lg"
      title={`Order ${order.orderNumber}`}
      subtitle={`${order.orderType} · ${order.channelLabel} · ${branchLabel}`}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {canUpdateKitchen && order.kitchenStatus === 'New' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onUpdateKitchenStatus(order.id, 'Preparing')}
              >
                Start Preparing
              </Button>
            )}
            {canUpdateKitchen && order.kitchenStatus === 'Preparing' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onUpdateKitchenStatus(order.id, 'Ready')}
              >
                Mark Ready
              </Button>
            )}
            {canUpdateKitchen && order.kitchenStatus === 'Ready' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onUpdateKitchenStatus(order.id, 'Completed')}
              >
                Mark Completed
              </Button>
            )}
            {canCancel && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => onUpdateKitchenStatus(order.id, 'Cancelled')}
              >
                Cancel Order
              </Button>
            )}
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Status strip */}
        <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] text-[var(--color-text-muted)]">
              Kitchen Status
            </div>
            <KitchenStatusBadge status={order.kitchenStatus} />
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-[var(--color-text-muted)]">
              Payment Status (Demo)
            </div>
            <div className="flex items-center gap-2">
              <PaymentStatusBadge status={order.paymentStatus} />
              {canRefundOrder && (
                <select
                  aria-label="Update payment status"
                  value={order.paymentStatus}
                  onChange={(e) =>
                    onUpdatePaymentStatus(
                      order.id,
                      e.target.value as PaymentStatus,
                    )
                  }
                  className="h-7 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[11px]"
                >
                  <option value="Paid">Paid</option>
                  <option value="Pending">Pending</option>
                  <option value="Refunded">Refunded</option>
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Metadata */}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-[6px] border border-[var(--color-border)] p-3">
            <div className="flex items-center gap-1.5 text-[var(--color-text-muted)] mb-1">
              <User className="h-3.5 w-3.5" />
              <span>Customer / Guest</span>
            </div>
            <div className="font-medium text-[var(--color-text)]">
              {order.customerName || 'Walk-in Guest'}
            </div>
          </div>

          <div className="rounded-[6px] border border-[var(--color-border)] p-3">
            <div className="flex items-center gap-1.5 text-[var(--color-text-muted)] mb-1">
              <Clock className="h-3.5 w-3.5" />
              <span>Order Timestamp</span>
            </div>
            <div className="font-medium text-[var(--color-text)] tabular-nums">
              {formatDateTimeShort(order.createdAt)}
            </div>
          </div>

          <div className="rounded-[6px] border border-[var(--color-border)] p-3 col-span-2">
            <div className="flex items-center gap-1.5 text-[var(--color-text-muted)] mb-1">
              <MapPin className="h-3.5 w-3.5" />
              <span>Outlet &amp; Channel Reference</span>
            </div>
            <div className="font-medium text-[var(--color-text)]">
              {branchLabel} · {order.channelLabel}
              {order.tableOrRef ? ` (${order.tableOrRef})` : ''}
            </div>
          </div>
        </div>

        {/* Itemized breakdown */}
        <div>
          <h3 className="text-xs font-semibold text-[var(--color-text)] mb-2">
            Order Items ({order.items.length})
          </h3>
          <div className="rounded-[6px] border border-[var(--color-border)] divide-y divide-[var(--color-border)]">
            {order.items.map((item) => (
              <div key={item.id} className="p-3 text-xs space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--color-text)] tabular-nums mr-1.5">
                      {item.quantity}×
                    </span>
                    <span className="font-semibold text-[var(--color-text)]">
                      {item.productName}
                    </span>
                    {item.variantName && (
                      <span className="text-[11px] text-[var(--color-text-muted)] ml-1.5">
                        ({item.variantName})
                      </span>
                    )}
                  </div>
                  <span className="font-semibold text-[var(--color-text)] tabular-nums shrink-0">
                    {formatINR(computeOrderItemTotal(item), true)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone="neutral">
                    <ChefHat className="h-3 w-3" />
                    {item.station}
                  </Badge>
                  {item.addons.map((addon) => (
                    <Badge key={addon.name} tone="info">
                      + {addon.name} ({formatINR(addon.price)})
                    </Badge>
                  ))}
                </div>

                {item.specialInstructions && (
                  <div className="mt-1 rounded-[4px] bg-[var(--color-warning-soft)] border border-[var(--color-warning-border)] px-2 py-1 text-[11px] text-[var(--color-warning-text)]">
                    Note: {item.specialInstructions}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Financial summary */}
        <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 space-y-1.5 text-xs">
          <div className="flex justify-between text-[var(--color-text-subtle)]">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatINR(order.subtotal, true)}</span>
          </div>
          <div className="flex justify-between text-[var(--color-text-subtle)]">
            <span>GST Taxes</span>
            <span className="tabular-nums">{formatINR(order.taxAmount, true)}</span>
          </div>
          {order.discountAmount > 0 && (
            <div className="flex justify-between text-[var(--color-success)]">
              <span>Discount</span>
              <span className="tabular-nums">
                −{formatINR(order.discountAmount, true)}
              </span>
            </div>
          )}
          <div className="pt-2 border-t border-[var(--color-border)] flex justify-between text-sm font-semibold text-[var(--color-text)]">
            <span>Total Bill</span>
            <span className="tabular-nums">
              {formatINR(order.totalAmount, true)}
            </span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
