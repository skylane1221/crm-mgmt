import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Order } from '../../../types/domain';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../../repositories/repositoryFactory';
import {
  BoundedEventDeduplicator,
  isOrderInAuthorizedScope,
  mergeRealtimeOrderUpdate,
  subscribeToKdsUpdates,
} from '../kdsRealtimeService';

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: 'ord-1',
    orderNumber: 'ORD-2001',
    businessId: 'biz-a',
    branchId: 'br-a1',
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt: '2026-12-09T10:00:00.000Z',
    orderType: 'Dine-In',
    channelLabel: 'Table T-01',
    items: [],
    subtotal: 200,
    taxAmount: 10,
    discountAmount: 0,
    totalAmount: 210,
    paymentStatus: 'Paid',
    kitchenStatus: 'New',
    ...overrides,
  };
}

describe('Phase 6 Realtime KDS synchronization & deduplication', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
    });
    demoRepository.resetSnapshot();
  });

  it('deduplicates repeated Realtime event keys while bounding cache size', () => {
    const dedup = new BoundedEventDeduplicator(10);
    expect(dedup.markIfNew('orders:ord-1:INSERT:t1')).toBe(true);
    expect(dedup.markIfNew('orders:ord-1:INSERT:t1')).toBe(false);
    expect(dedup.markIfNew('orders:ord-1:UPDATE:t2')).toBe(true);

    for (let i = 0; i < 15; i += 1) {
      dedup.markIfNew(`orders:bulk-${i}`);
    }
    expect(dedup.size).toBe(10);
  });

  it('rejects cross-business and cross-branch order payloads cleanly', () => {
    const allowedBiz = 'biz-a';
    const allowedBranches = ['br-a1', 'br-a2'];

    expect(
      isOrderInAuthorizedScope(
        makeOrder({ businessId: 'biz-b', branchId: 'br-a1' }),
        allowedBiz,
        allowedBranches,
      ),
    ).toBe(false);

    expect(
      isOrderInAuthorizedScope(
        makeOrder({ businessId: 'biz-a', branchId: 'br-a3' }),
        allowedBiz,
        allowedBranches,
      ),
    ).toBe(false);

    expect(
      isOrderInAuthorizedScope(
        makeOrder({ businessId: 'biz-a', branchId: 'br-a2' }),
        allowedBiz,
        allowedBranches,
      ),
    ).toBe(true);
  });

  it('merges Realtime updates idempotently and ignores stale out-of-order deliveries', () => {
    const initial = [
      makeOrder({
        id: 'ord-1',
        kitchenStatus: 'Preparing',
        updatedAt: '2026-12-09T10:05:00.000Z',
      }),
    ];

    // Cross-tenant order must be ignored completely
    const afterRogue = mergeRealtimeOrderUpdate(
      initial,
      makeOrder({ id: 'ord-rogue', businessId: 'biz-other', branchId: 'br-a1' }),
      'biz-a',
      ['br-a1'],
    );
    expect(afterRogue).toHaveLength(1);

    // Stale delivery with older updatedAt must NOT regress status from Preparing back to New
    const afterStale = mergeRealtimeOrderUpdate(
      initial,
      makeOrder({
        id: 'ord-1',
        kitchenStatus: 'New',
        updatedAt: '2026-12-09T10:02:00.000Z',
      }),
      'biz-a',
      ['br-a1'],
    );
    expect(afterStale[0].kitchenStatus).toBe('Preparing');

    // Newer delivery updates cleanly without duplicating
    const afterFresh = mergeRealtimeOrderUpdate(
      initial,
      makeOrder({
        id: 'ord-1',
        kitchenStatus: 'Ready',
        updatedAt: '2026-12-09T10:08:00.000Z',
      }),
      'biz-a',
      ['br-a1'],
    );
    expect(afterFresh).toHaveLength(1);
    expect(afterFresh[0].kitchenStatus).toBe('Ready');

    // New authorized order prepends cleanly
    const afterInsert = mergeRealtimeOrderUpdate(
      afterFresh,
      makeOrder({ id: 'ord-2', orderNumber: 'ORD-2002', branchId: 'br-a1' }),
      'biz-a',
      ['br-a1'],
    );
    expect(afterInsert).toHaveLength(2);
    expect(afterInsert.map((o) => o.id)).toEqual(['ord-2', 'ord-1']);
  });

  it('emits demo_sync and triggers clean reconnect & unsubscribe in demo mode', () => {
    const statuses: string[] = [];
    const onSyncRequested = vi.fn();

    const handle = subscribeToKdsUpdates({
      mode: 'demo',
      businessId: 'biz-a',
      branchIds: ['br-a1'],
      onStatusChange: (s) => statuses.push(s),
      onOrderEvent: vi.fn(),
      onSyncRequested,
    });

    expect(statuses).toEqual(['demo_sync']);
    handle.reconnect();
    expect(onSyncRequested).toHaveBeenCalledWith('manual');
    handle.unsubscribe();
  });

  it('updates item-level kitchen status independently and auto-advances New orders to Preparing', async () => {
    const repos = getWorkspaceRepositories('demo');
    const created = await repos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'POS Tester',
      {
        orderType: 'Dine-In',
        channelLabel: 'Table T-11',
        idempotencyKey: 'kds-item-toggle-01',
        paymentMethod: 'upi',
        paymentCollected: true,
        items: [
          {
            cartKey: 'c1',
            productId: 'prod-1',
            productName: 'Cappuccino',
            sku: 'RH-BEV-001',
            station: 'Hot Bar',
            basePrice: 210,
            taxRate: 0.05,
            quantity: 1,
            variantDelta: 0,
            addons: [],
          },
          {
            cartKey: 'c2',
            productId: 'prod-2',
            productName: 'Cold Brew',
            sku: 'RH-BEV-005',
            station: 'Cold Bar',
            basePrice: 230,
            taxRate: 0.05,
            quantity: 1,
            variantDelta: 0,
            addons: [],
          },
        ],
      },
    );

    expect(created.error).toBeNull();
    const order = created.data!;
    expect(order.kitchenStatus).toBe('New');

    const hotUpdate = await repos.orders.updateOrderItemKitchenStatus(
      order.id,
      order.items[0].id,
      'Preparing',
      'Chef KDS',
    );
    expect(hotUpdate.error).toBeNull();
    expect(hotUpdate.data?.kitchenStatus).toBe('Preparing');
    expect(hotUpdate.data?.items[0].itemKitchenStatus).toBe('Preparing');
    expect(hotUpdate.data?.items[1].itemKitchenStatus).toBe('New');

    const cancelled = await repos.orders.cancelOrder(
      order.id,
      'Manager',
      'Guest left',
    );
    expect(cancelled.error).toBeNull();

    const blockedItemUpdate = await repos.orders.updateOrderItemKitchenStatus(
      order.id,
      order.items[1].id,
      'Ready',
      'Chef KDS',
    );
    expect(blockedItemUpdate.error?.code).toBe('CONFLICT');
  });
});
