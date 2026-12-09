import { describe, expect, it } from 'vitest';
import {
  computeCartItemUnitTotal,
  computeCartTotals,
  formatINR,
  getIngredientStatus,
  getTaxRate,
} from '../format';
import type { PosCartItem } from '../../types/domain';

describe('format & financial calculations', () => {
  it('resolves GST tax rates accurately', () => {
    expect(getTaxRate('GST_5')).toBe(0.05);
    expect(getTaxRate('GST_12')).toBe(0.12);
    expect(getTaxRate('GST_18')).toBe(0.18);
    expect(getTaxRate('EXEMPT')).toBe(0);
  });

  it('calculates POS cart unit totals and slab-mixed GST accurately', () => {
    const items: PosCartItem[] = [
      {
        cartKey: 'cap',
        productId: 'p1',
        productName: 'Cappuccino',
        sku: 'RH-BEV-001',
        station: 'Hot Bar',
        basePrice: 210,
        taxRate: 0.05,
        quantity: 1,
        variantDelta: 50,
        addons: [{ id: 'a1', name: 'Extra Shot', price: 45 }],
      },
      {
        cartKey: 'croissant',
        productId: 'p2',
        productName: 'Butter Croissant',
        sku: 'RH-BAK-007',
        station: 'Grill & Bakery',
        basePrice: 195,
        taxRate: 0.12,
        quantity: 2,
        variantDelta: 0,
        addons: [],
      },
    ];

    expect(computeCartItemUnitTotal(items[0])).toBe(305);
    const totals = computeCartTotals(items);
    // 305 * 1 + 195 * 2 = 695 subtotal
    // tax = 305 * 0.05 (15.25) + 390 * 0.12 (46.80) = 62.05
    expect(totals).toEqual({
      subtotal: 695,
      discountAmount: 0,
      taxAmount: 62.05,
      totalAmount: 757.05,
      itemCount: 3,
    });
  });

  it('classifies ingredient stock status boundaries accurately', () => {
    expect(getIngredientStatus({ quantity: 0, reorderThreshold: 5 })).toBe('out_of_stock');
    expect(getIngredientStatus({ quantity: 5, reorderThreshold: 5 })).toBe('low_stock');
    expect(getIngredientStatus({ quantity: 5.1, reorderThreshold: 5 })).toBe('in_stock');
  });

  it('formats INR safely even for non-finite values', () => {
    expect(formatINR(1250)).toBe('₹1,250');
    expect(formatINR(Number.NaN)).toBe('₹0');
  });
});
