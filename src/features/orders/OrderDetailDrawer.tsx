import { useState } from 'react';
import {
  ChefHat,
  Clock,
  History,
  MapPin,
  Printer,
  RotateCcw,
  User,
} from 'lucide-react';
import type { KitchenStatus, Order, PaymentMethod } from '../../types/domain';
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
  canSettlePayment?: boolean;
  onClose: () => void;
  onUpdateKitchenStatus: (orderId: string, status: KitchenStatus) => void;
  onCancelOrder: (orderId: string, reason: string) => Promise<void> | void;
  onRefundOrder: (
    orderId: string,
    amount: number,
    reason: string,
  ) => Promise<void> | void;
  onSettlePayment: (
    orderId: string,
    paymentMethod: PaymentMethod,
  ) => Promise<void> | void;
  onViewReceipt: (order: Order) => void;
}

export function OrderDetailDrawer({
  order,
  branchLabel,
  canUpdateKitchen = true,
  canCancelOrder = true,
  canRefundOrder = true,
  canSettlePayment = true,
  onClose,
  onUpdateKitchenStatus,
  onCancelOrder,
  onRefundOrder,
  onSettlePayment,
  onViewReceipt,
}: OrderDetailDrawerProps) {
  const [actionPanel, setActionPanel] = useState<'none' | 'cancel' | 'refund'>('none');
  const [reasonInput, setReasonInput] = useState('');
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('upi');
  const [submitting, setSubmitting] = useState(false);

  if (!order) return null;

  const refundedSoFar = order.refundedAmount ?? 0;
  const remainingRefundable =
    Math.round((order.totalAmount - refundedSoFar) * 100) / 100;

  const canCancel =
    canCancelOrder &&
    order.kitchenStatus !== 'Completed' &&
    order.kitchenStatus !== 'Cancelled';

  const canRefund =
    canRefundOrder &&
    (order.paymentStatus === 'Paid' || order.paymentStatus === 'Partially_Paid') &&
    remainingRefundable > 0;

  const openCancelPanel = () => {
    setActionPanel('cancel');
    setReasonInput('Guest requested cancellation');
  };

  const openRefundPanel = () => {
    setActionPanel('refund');
    setRefundAmountInput(remainingRefundable.toFixed(2));
    setReasonInput('Customer refund requested');
  };

  const submitCancel = async () => {
    if (!reasonInput.trim() || submitting) return;
    setSubmitting(true);
    await onCancelOrder(order.id, reasonInput.trim());
    setSubmitting(false);
    setActionPanel('none');
  };

  const submitRefund = async () => {
    const parsedAmt = Number(refundAmountInput);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || !reasonInput.trim() || submitting) {
      return;
    }
    setSubmitting(true);
    await onRefundOrder(order.id, parsedAmt, reasonInput.trim());
    setSubmitting(false);
    setActionPanel('none');
  };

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
                onClick={openCancelPanel}
              >
                Cancel Order
              </Button>
            )}
            {canRefund && (
              <Button
                variant="secondary"
                size="sm"
                onClick={openRefundPanel}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Issue Refund
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onViewReceipt(order)}
            >
              <Printer className="h-3.5 w-3.5" />
              Receipt
            </Button>
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Independent Domain Status Strip */}
        <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="space-y-1">
            <div className="text-[11px] text-[var(--color-text-muted)]">
              Order Status
            </div>
            <Badge tone={order.orderStatus === 'cancelled' ? 'danger' : 'neutral'}>
              {order.orderStatus ?? (order.kitchenStatus === 'Completed' ? 'fulfilled' : order.kitchenStatus === 'Cancelled' ? 'cancelled' : 'confirmed')}
            </Badge>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-[var(--color-text-muted)]">
              Kitchen
            </div>
            <KitchenStatusBadge status={order.kitchenStatus} />
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-[var(--color-text-muted)]">
              Fulfillment
            </div>
            <Badge tone="neutral">
              {order.fulfillmentStatus ?? 'pending'}
            </Badge>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] text-[var(--color-text-muted)]">
              Payment ({(order.paymentMethod ?? 'cash').toUpperCase()})
            </div>
            <PaymentStatusBadge status={order.paymentStatus} />
          </div>
        </div>

        {/* Pending Payment Settlement Prompt */}
        {order.paymentStatus === 'Pending' && canSettlePayment && (
          <div className="rounded-[6px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--color-warning-text)] font-medium">
              Payment pending ({formatINR(order.totalAmount, true)})
            </span>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Settlement payment method"
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as PaymentMethod)}
                className="h-7 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[11px]"
              >
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
              </select>
              <Button
                size="sm"
                variant="primary"
                onClick={() => void onSettlePayment(order.id, settleMethod)}
              >
                Collect Payment
              </Button>
            </div>
          </div>
        )}

        {/* Cancel / Refund Interactive Action Form */}
        {actionPanel === 'cancel' && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] p-3.5 space-y-2.5 text-xs">
            <div className="font-semibold text-[var(--color-danger)]">
              Confirm Order Cancellation ({order.orderNumber})
            </div>
            <p className="text-[11px] text-[var(--color-text-subtle)]">
              Cancellation stops kitchen preparation without altering payment settlement automatically.
            </p>
            <input
              type="text"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="Cancellation reason (required)"
              aria-label="Cancellation reason"
              className="w-full h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="danger"
                disabled={!reasonInput.trim() || submitting}
                onClick={() => void submitCancel()}
              >
                {submitting ? 'Cancelling...' : 'Confirm Cancel'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setActionPanel('none')}
              >
                Back
              </Button>
            </div>
          </div>
        )}

        {actionPanel === 'refund' && (
          <div className="rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] p-3.5 space-y-2.5 text-xs">
            <div className="font-semibold text-[var(--color-text)]">
              Issue Refund ({order.orderNumber}) · Refundable: {formatINR(remainingRefundable, true)}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="number"
                min={0.01}
                max={remainingRefundable}
                step="0.50"
                value={refundAmountInput}
                onChange={(e) => setRefundAmountInput(e.target.value)}
                placeholder="Amount ₹"
                aria-label="Refund amount"
                className="h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
              />
              <input
                type="text"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                placeholder="Refund reason (required)"
                aria-label="Refund reason"
                className="sm:col-span-2 h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={
                  submitting ||
                  !reasonInput.trim() ||
                  !(Number(refundAmountInput) > 0 && Number(refundAmountInput) <= remainingRefundable)
                }
                onClick={() => void submitRefund()}
              >
                {submitting ? 'Processing...' : 'Process Refund'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setActionPanel('none')}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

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
          {refundedSoFar > 0 && (
            <div className="flex justify-between text-[var(--color-danger)] font-medium">
              <span>Total Refunded</span>
              <span className="tabular-nums">
                −{formatINR(refundedSoFar, true)}
              </span>
            </div>
          )}
        </div>

        {/* Auditable Status History */}
        {order.statusHistory && order.statusHistory.length > 0 && (
          <div className="rounded-[6px] border border-[var(--color-border)] overflow-hidden">
            <div className="px-3.5 py-2 bg-[var(--color-surface-subtle)] border-b border-[var(--color-border)] flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
              <History className="h-3.5 w-3.5" />
              <span>Audit Status Timeline</span>
            </div>
            <div className="divide-y divide-[var(--color-border)]">
              {order.statusHistory.map((entry) => (
                <div
                  key={entry.id}
                  className="px-3.5 py-2 flex items-start justify-between gap-2 text-[11px]"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Badge tone="neutral">{entry.domain.toUpperCase()}</Badge>
                      <span className="font-medium text-[var(--color-text)]">
                        {entry.fromStatus
                          ? `${entry.fromStatus} → ${entry.toStatus}`
                          : entry.toStatus}
                      </span>
                    </div>
                    {entry.reason && (
                      <div className="text-[var(--color-text-muted)]">
                        {entry.reason}
                      </div>
                    )}
                  </div>
                  <div className="text-[var(--color-text-muted)] tabular-nums shrink-0">
                    {formatDateTimeShort(entry.timestamp)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
