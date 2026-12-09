import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../repositoryFactory';
import {
  ingredientInputSchema,
  placeOrderSchema,
  productInputSchema,
} from '../../validation/schemas';

describe('Phase 4 repository layer & validation schemas', () => {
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

  it('rejects unsafe image URLs and invalid prices in productInputSchema', () => {
    expect(
      productInputSchema.safeParse({
        name: 'Cortado',
        description: 'Espresso with warm milk',
        category: 'Hot Beverages',
        sku: 'RH-BEV-99',
        price: 190,
        costPrice: 45,
        taxCategory: 'GST_5',
        available: true,
        station: 'Hot Bar',
        imageUrl: 'javascript:alert(1)',
        imagePreset: 'coffee',
        variants: [],
        addons: [],
      }).success,
    ).toBe(false);

    expect(
      productInputSchema.safeParse({
        name: 'Cortado',
        description: 'Espresso with warm milk',
        category: 'Hot Beverages',
        sku: 'RH-BEV-99',
        price: 0,
        costPrice: 45,
        taxCategory: 'GST_5',
        available: true,
        station: 'Hot Bar',
        imagePreset: 'coffee',
        variants: [],
        addons: [],
      }).success,
    ).toBe(false);
  });

  it('validates ingredient and order schemas', () => {
    expect(
      ingredientInputSchema.safeParse({
        name: 'Oat Milk',
        sku: 'INV-OAT-01',
        category: 'Dairy',
        quantity: 5,
        unit: 'L',
        reorderThreshold: 3,
        unitCost: 260,
      }).success,
    ).toBe(true);

    expect(
      placeOrderSchema.safeParse({
        orderType: 'Dine-In',
        channelLabel: 'Table T-01',
        items: [],
      }).success,
    ).toBe(false);
  });

  it('performs menu CRUD, conflict checks, and pagination via demoWorkspaceRepositories', async () => {
    const repos = getWorkspaceRepositories('demo');
    expect(repos.mode).toBe('demo');

    const page1 = await repos.menu.listProducts('biz-roast-hearth', {
      page: 1,
      pageSize: 5,
    });
    expect(page1.error).toBeNull();
    expect(page1.data?.items.length).toBe(5);
    expect(page1.data?.totalCount).toBeGreaterThanOrEqual(11);

    const created = await repos.menu.createProduct(
      'biz-roast-hearth',
      'br-blr-ind',
      'Tester',
      {
        name: 'Flat White',
        description: 'Velvety microfoam espresso',
        category: 'Hot Beverages',
        sku: 'rh-bev-777',
        price: 225,
        costPrice: 55,
        taxCategory: 'GST_5',
        available: true,
        station: 'Hot Bar',
        imagePreset: 'coffee',
        variants: [],
        addons: [],
      },
    );
    expect(created.error).toBeNull();
    expect(created.data?.sku).toBe('RH-BEV-777');

    // Duplicate SKU must return CONFLICT
    const dup = await repos.menu.createProduct(
      'biz-roast-hearth',
      'br-blr-ind',
      'Tester',
      {
        name: 'Duplicate Flat White',
        description: 'Duplicate SKU test',
        category: 'Hot Beverages',
        sku: 'RH-BEV-777',
        price: 225,
        costPrice: 55,
        taxCategory: 'GST_5',
        available: true,
        station: 'Hot Bar',
        imagePreset: 'coffee',
        variants: [],
        addons: [],
      },
    );
    expect(dup.error?.code).toBe('CONFLICT');
  });

  it('adjusts stock, blocks empty recipe sale when strict, creates order, and never falls back to demo in supabase mode', async () => {
    const demoRepos = getWorkspaceRepositories('demo');
    const adjRes = await demoRepos.inventory.adjustStock(
      'biz-roast-hearth',
      'Tester',
      {
        ingredientId: 'ing-beans-ind',
        type: 'set',
        movementType: 'stock_correction',
        amount: 0,
        reason: 'Audit empty',
      },
    );
    expect(adjRes.error).toBeNull();
    expect(adjRes.data?.ingredient.quantity).toBe(0);

    // Ordering Cappuccino while beans = 0 must be rejected when negativeStockAllowed = false
    const blockedOrderRes = await demoRepos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'POS Tester',
      {
        orderType: 'Takeaway',
        channelLabel: 'Counter',
        items: [
          {
            cartKey: 'c1',
            productId: 'prod-cappuccino',
            productName: 'Cappuccino',
            sku: 'RH-BEV-001',
            station: 'Hot Bar',
            basePrice: 210,
            taxRate: 0.05,
            quantity: 2,
            variantDelta: 0,
            addons: [],
          },
        ],
      },
    );
    expect(blockedOrderRes.error?.code).toBe('CONFLICT');

    // Restock beans and confirm order succeeds with sale_consumption deduction
    await demoRepos.inventory.adjustStock('biz-roast-hearth', 'Tester', {
      ingredientId: 'ing-beans-ind',
      type: 'add',
      movementType: 'purchase_received',
      amount: 5,
      reason: 'Emergency bean delivery',
    });

    const orderRes = await demoRepos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'POS Tester',
      {
        orderType: 'Takeaway',
        channelLabel: 'Counter',
        items: [
          {
            cartKey: 'c1',
            productId: 'prod-cappuccino',
            productName: 'Cappuccino',
            sku: 'RH-BEV-001',
            station: 'Hot Bar',
            basePrice: 210,
            taxRate: 0.05,
            quantity: 2,
            variantDelta: 0,
            addons: [],
          },
        ],
      },
    );
    expect(orderRes.error).toBeNull();
    expect(orderRes.data?.totalAmount).toBe(441);

    const supaRepos = getWorkspaceRepositories('supabase');
    expect(supaRepos.mode).toBe('supabase');
    const supaRes = await supaRepos.menu.listProducts('biz-roast-hearth');
    expect(supaRes.data).toBeNull();
    expect(supaRes.error?.code).toBe('NOT_CONFIGURED');
  });
});
