import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../repositoryFactory';
import { computeCartTotals } from '../../../utils/format';
import { refundOrderSchema } from '../../validation/schemas';

describe('Phase 5 transactional POS, idempotency, cancellation & refunds', () => {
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
      },
      configurable: true,
    });
    demoRepository.resetSnapshot();
  });

  it('prorates discounts proportionally before GST calculation matching RPC math', () => {
    const sampleCart = [
      {
        cartKey: 'p1::v1::m1::',
        productId: 'prod-cap',
        productName: 'Artisanal Cappuccino',
        sku: 'POS-CAP-01',
        station: 'Hot Bar' as const,
        basePrice: 200,
        taxRate: 0.05,
        quantity: 2,
        variantName: 'Large',
        variantDelta: 40,
        addons: [{ id: 'a1', name: 'Oat Milk', price: 30 }],
      },
    ];

    const percentTotals = computeCartTotals(sampleCart, {
      type: 'percent',
      value: 10,
    });
    expect(percentTotals.subtotal).toBe(540);
    expect(percentTotals.discountAmount).toBe(54);
    expect(percentTotals.taxAmount).toBe(24.3);
    expect(percentTotals.totalAmount).toBe(510.3);

    const flatTotals = computeCartTotals(sampleCart, {
      type: 'flat',
      value: 90,
    });
    expect(flatTotals.discountAmount).toBe(90);
    expect(flatTotals.taxAmount).toBe(22.5);
    expect(flatTotals.totalAmount).toBe(472.5);
  });

  it('enforces idempotency deduplication on duplicate POS submissions', async () => {
    const repos = getWorkspaceRepositories('demo');
    const payload = {
      orderType: 'Dine-In' as const,
      channelLabel: 'Table T-04',
      tableOrRef: 'Table T-04',
      customerName: 'Ananya',
      idempotencyKey: 'pos-idem-001',
      paymentMethod: 'upi' as const,
      paymentCollected: true,
      discountType: 'percent' as const,
      discountValue: 10,
      items: [
        {
          cartKey: 'p1::base::::',
          productId: 'prod-1',
          productName: 'Cappuccino',
          sku: 'RH-BEV-001',
          station: 'Hot Bar' as const,
          basePrice: 200,
          taxRate: 0.05,
          quantity: 1,
          variantDelta: 0,
          addons: [],
        },
      ],
    };

    const first = await repos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'Cashier One',
      payload,
    );
    expect(first.error).toBeNull();
    expect(first.data?.totalAmount).toBe(189);
    expect(first.data?.statusHistory?.length).toBe(4);

    // Retry with identical idempotencyKey returns existing order without creating a second one
    const second = await repos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'Cashier One',
      payload,
    );
    expect(second.error).toBeNull();
    expect(second.data?.id).toBe(first.data?.id);
    expect(second.data?.orderNumber).toBe(first.data?.orderNumber);
  });

  it('cancels orders without clobbering payment state and processes partial/full refunds', async () => {
    const repos = getWorkspaceRepositories('demo');
    const placed = await repos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'Cashier One',
      {
        orderType: 'Takeaway',
        channelLabel: 'Counter Takeaway',
        idempotencyKey: 'pos-idem-refund-01',
        paymentMethod: 'card',
        paymentCollected: true,
        items: [
          {
            cartKey: 'p1::base::::',
            productId: 'prod-1',
            productName: 'Cappuccino',
            sku: 'RH-BEV-001',
            station: 'Hot Bar',
            basePrice: 200,
            taxRate: 0.05,
            quantity: 1,
            variantDelta: 0,
            addons: [],
          },
        ],
      },
    );
    expect(placed.data).not.toBeNull();
    const orderId = placed.data!.id;
    expect(placed.data?.totalAmount).toBe(210);

    // Cancellation stops kitchen/order lifecycle without conflating payment settlement
    const cancelled = await repos.orders.cancelOrder(
      orderId,
      'Branch Manager',
      'Guest cancelled before prep',
    );
    expect(cancelled.error).toBeNull();
    expect(cancelled.data?.kitchenStatus).toBe('Cancelled');
    expect(cancelled.data?.orderStatus).toBe('cancelled');
    expect(cancelled.data?.paymentStatus).toBe('Paid');

    // Partial refund transitions paymentStatus to Partially_Paid
    const partRefund = await repos.orders.refundOrder('Branch Manager', {
      orderId,
      amount: 100,
      reason: 'Partial adjustment',
    });
    expect(partRefund.error).toBeNull();
    expect(partRefund.data?.paymentStatus).toBe('Partially_Paid');
    expect(partRefund.data?.refundedAmount).toBe(100);

    // Over-refund must be rejected cleanly
    const overRefund = await repos.orders.refundOrder('Branch Manager', {
      orderId,
      amount: 120,
      reason: 'Exceeds balance',
    });
    expect(overRefund.error?.code).toBe('VALIDATION_ERROR');

    // Remaining ₹110 completes full refund
    const fullRefund = await repos.orders.refundOrder('Branch Manager', {
      orderId,
      amount: 110,
      reason: 'Remaining balance',
    });
    expect(fullRefund.error).toBeNull();
    expect(fullRefund.data?.paymentStatus).toBe('Refunded');
    expect(fullRefund.data?.refundedAmount).toBe(210);
  });

  it('validates refund payloads and pending payment settlement', async () => {
    expect(
      refundOrderSchema.safeParse({
        orderId: 'ord-1',
        amount: -10,
        reason: 'Bad amount',
      }).success,
    ).toBe(false);

    const repos = getWorkspaceRepositories('demo');
    const tabOrder = await repos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'Cashier One',
      {
        orderType: 'Dine-In',
        channelLabel: 'Table T-09',
        idempotencyKey: 'pos-idem-settle-01',
        paymentMethod: 'cash',
        paymentCollected: false,
        items: [
          {
            cartKey: 'p1::base::::',
            productId: 'prod-1',
            productName: 'Cappuccino',
            sku: 'RH-BEV-001',
            station: 'Hot Bar',
            basePrice: 100,
            taxRate: 0.05,
            quantity: 1,
            variantDelta: 0,
            addons: [],
          },
        ],
      },
    );
    expect(tabOrder.data?.paymentStatus).toBe('Pending');

    const settled = await repos.orders.settlePayment(
      tabOrder.data!.id,
      'upi',
      'Cashier One',
    );
    expect(settled.error).toBeNull();
    expect(settled.data?.paymentStatus).toBe('Paid');
    expect(settled.data?.paymentMethod).toBe('upi');
  });
});
