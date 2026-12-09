import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChefHat, ClipboardList, CreditCard, Eye, Search } from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { KitchenStatus, Order, OrderType } from '../../types/domain';
import {
  formatINR,
  formatRelativeTime,
  formatTimeShort,
} from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import {
  KitchenStatusBadge,
  PaymentStatusBadge,
} from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PaginationBar } from '../../components/ui/PaginationBar';
import { OrderDetailDrawer } from './OrderDetailDrawer';
import { ReceiptModal } from './ReceiptModal';

const PAGE_SIZE = 20;

const STATUS_TABS: ('All' | KitchenStatus)[] = [
  'All',
  'New',
  'Preparing',
  'Ready',
  'Completed',
  'Cancelled',
];

function getNextStatusAction(status: KitchenStatus): {
  next: KitchenStatus;
  label: string;
} | null {
  switch (status) {
    case 'New':
      return { next: 'Preparing', label: 'Start Prep' };
    case 'Preparing':
      return { next: 'Ready', label: 'Mark Ready' };
    case 'Ready':
      return { next: 'Completed', label: 'Complete' };
    default:
      return null;
  }
}

export function OrdersPage() {
  const {
    dataMode,
    selectedBusiness,
    selectedBranch,
    allBranches,
    scopedOrders,
    updateOrderKitchenStatus,
    cancelOrder,
    refundOrder,
    settleOrderPayment,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const branchScope = selectedBranch ? selectedBranch.id : null;
  const canUpdateKitchen = hasPermission(
    selectedBusiness.id,
    branchScope,
    'kds.update',
  );
  const canCancelOrder = hasPermission(
    selectedBusiness.id,
    branchScope,
    'orders.cancel',
  );
  const canRefundOrder = hasPermission(
    selectedBusiness.id,
    branchScope,
    'orders.refund',
  );
  const canOperatePos = hasPermission(
    selectedBusiness.id,
    branchScope,
    'pos.operate',
  );

  const [statusFilter, setStatusFilter] = useState<'All' | KitchenStatus>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | OrderType>('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  const branchMap = useMemo(
    () => new Map(allBranches.map((b) => [b.id, `${b.name} (${b.code})`])),
    [allBranches],
  );

  const statusCounts = useMemo(() => {
    const map: Record<'All' | KitchenStatus, number> = {
      All: scopedOrders.length,
      New: 0,
      Preparing: 0,
      Ready: 0,
      Completed: 0,
      Cancelled: 0,
    };
    for (const o of scopedOrders) {
      map[o.kitchenStatus] += 1;
    }
    return map;
  }, [scopedOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedOrders.filter((ord) => {
      if (statusFilter !== 'All' && ord.kitchenStatus !== statusFilter) {
        return false;
      }
      if (typeFilter !== 'All' && ord.orderType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.channelLabel.toLowerCase().includes(q) ||
        (ord.customerName ?? '').toLowerCase().includes(q) ||
        ord.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    });
  }, [scopedOrders, search, statusFilter, typeFilter]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE)),
  );
  const pagedOrders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredOrders.slice(start, start + PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const selectedOrder: Order | null = useMemo(
    () => scopedOrders.find((o) => o.id === selectedOrderId) ?? null,
    [scopedOrders, selectedOrderId],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Orders Management"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        }`}
        demoBadgeLabel="Demonstration Data · Synced with POS & KDS"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/kds">
              <Button variant="secondary" size="sm">
                <ChefHat className="h-3.5 w-3.5" />
                Open KDS
              </Button>
            </Link>
            <Link to="/pos">
              <Button variant="primary" size="sm">
                <CreditCard className="h-3.5 w-3.5" />
                New POS Order
              </Button>
            </Link>
          </div>
        }
      />

      {/* Status Tabs & Search */}
      <Card className="p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_TABS.map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-subtle)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                }`}
              >
                {status} ({statusCounts[status]})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order ID, guest, item..."
              aria-label="Search orders"
              className="w-full h-8.5 pl-8 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          <select
            aria-label="Filter by order type"
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'All' | OrderType)
            }
            className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium"
          >
            <option value="All">All Order Types</option>
            <option value="Dine-In">Dine-In</option>
            <option value="Takeaway">Takeaway</option>
            <option value="Delivery">Delivery</option>
          </select>
        </div>
      </Card>

      {/* Orders Table */}
      <Card className="overflow-hidden">
        {filteredOrders.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No matching orders"
            description="Try selecting a different kitchen status tab or place a new demonstration order from POS."
            action={
              <Link to="/pos">
                <Button variant="primary" size="sm">
                  Open POS Terminal
                </Button>
              </Link>
            }
          />
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-3 font-medium">Order ID</th>
                  <th className="py-2.5 px-2.5 font-medium">Time</th>
                  <th className="py-2.5 px-2.5 font-medium">Order Type</th>
                  <th className="py-2.5 px-2.5 font-medium">Items</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-2.5 font-medium">Payment</th>
                  <th className="py-2.5 px-2.5 font-medium">Kitchen</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {pagedOrders.map((ord) => {
                  const nextAction = getNextStatusAction(ord.kitchenStatus);
                  return (
                    <tr
                      key={ord.id}
                      className="hover:bg-[var(--color-surface-subtle)]"
                    >
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(ord.id)}
                          className="font-semibold text-[var(--color-text)] hover:text-[var(--color-primary)] hover:underline tabular-nums cursor-pointer"
                        >
                          {ord.orderNumber}
                        </button>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {ord.customerName || 'Walk-in Guest'}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap tabular-nums">
                        <div className="text-[var(--color-text)]">
                          {formatTimeShort(ord.createdAt)}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {formatRelativeTime(ord.createdAt)}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <div className="font-medium text-[var(--color-text)]">
                          {ord.orderType}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {ord.channelLabel}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 min-w-[135px] max-w-[200px]">
                        <div className="text-[var(--color-text)] truncate">
                          {ord.items
                            .map((i) => `${i.quantity}× ${i.productName}`)
                            .join(', ')}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {ord.items.reduce((sum, i) => sum + i.quantity, 0)}{' '}
                          unit
                          {ord.items.reduce((sum, i) => sum + i.quantity, 0) ===
                          1
                            ? ''
                            : 's'}
                        </div>
                      </td>

                      <td className="py-3 px-2.5 text-right font-semibold tabular-nums text-[var(--color-text)] whitespace-nowrap">
                        {formatINR(ord.totalAmount, true)}
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <PaymentStatusBadge status={ord.paymentStatus} />
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <KitchenStatusBadge status={ord.kitchenStatus} />
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canUpdateKitchen && nextAction && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                updateOrderKitchenStatus(
                                  ord.id,
                                  nextAction.next,
                                )
                              }
                            >
                              {nextAction.label}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setSelectedOrderId(ord.id)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={safePage}
            pageSize={PAGE_SIZE}
            totalCount={filteredOrders.length}
            onPageChange={setPage}
          />
          </>
        )}
      </Card>

      <OrderDetailDrawer
        key={selectedOrder?.id ?? 'none'}
        order={selectedOrder}
        branchLabel={
          selectedOrder
            ? branchMap.get(selectedOrder.branchId) ?? selectedOrder.branchId
            : ''
        }
        canUpdateKitchen={canUpdateKitchen}
        canCancelOrder={canCancelOrder}
        canRefundOrder={canRefundOrder}
        canSettlePayment={canOperatePos || canRefundOrder}
        onClose={() => setSelectedOrderId(null)}
        onUpdateKitchenStatus={updateOrderKitchenStatus}
        onCancelOrder={async (orderId, reason) => {
          await cancelOrder(orderId, reason);
        }}
        onRefundOrder={async (orderId, amount, reason) => {
          await refundOrder(orderId, amount, reason);
        }}
        onSettlePayment={async (orderId, method) => {
          await settleOrderPayment(orderId, method);
        }}
        onViewReceipt={(order) => setReceiptOrder(order)}
      />

      <ReceiptModal
        order={receiptOrder}
        businessName={selectedBusiness.name}
        businessLegalName={selectedBusiness.legalName}
        gstin={selectedBusiness.gstin}
        branchLabel={
          receiptOrder
            ? branchMap.get(receiptOrder.branchId) ?? receiptOrder.branchId
            : ''
        }
        isDemoMode={dataMode === 'demo'}
        onClose={() => setReceiptOrder(null)}
      />
    </div>
  );
}
