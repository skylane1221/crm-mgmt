import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../repositoryFactory';
import {
  areStockUnitsCompatible,
  calculateRecipeCost,
  convertStockUnit,
} from '../../../utils/format';

describe('Phase 7 inventory ledger, recipes & automated POS stock depletion', () => {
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

  it('converts compatible stock units and computes recipe BOM cost with wastage', () => {
    expect(areStockUnitsCompatible('g', 'kg')).toBe(true);
    expect(areStockUnitsCompatible('ml', 'L')).toBe(true);
    expect(areStockUnitsCompatible('g', 'L')).toBe(false);

    expect(convertStockUnit(250, 'g', 'kg')).toBe(0.25);
    expect(convertStockUnit(1.5, 'L', 'ml')).toBe(1500);

    const cost = calculateRecipeCost(
      {
        yieldQty: 1,
        items: [
          {
            id: 'r1',
            ingredientId: 'ing-beans',
            ingredientName: 'Espresso Beans',
            ingredientSku: 'INV-BEANS',
            quantity: 20,
            unit: 'g',
            wastagePct: 10,
          },
          {
            id: 'r2',
            ingredientId: 'ing-milk',
            ingredientName: 'Milk',
            ingredientSku: 'INV-MILK',
            quantity: 200,
            unit: 'ml',
            wastagePct: 0,
          },
        ],
      },
      [
        {
          id: 'b1',
          branchId: 'br-1',
          name: 'Espresso Beans',
          sku: 'INV-BEANS',
          category: 'Coffee & Tea',
          quantity: 10,
          unit: 'kg',
          reorderThreshold: 2,
          unitCost: 1000, // ₹1000/kg -> 22g (20g + 10%) = ₹22.00
          lastRestockedAt: '2026-12-09T10:00:00.000Z',
        },
        {
          id: 'b2',
          branchId: 'br-1',
          name: 'Milk',
          sku: 'INV-MILK',
          category: 'Dairy',
          quantity: 20,
          unit: 'L',
          reorderThreshold: 5,
          unitCost: 70, // ₹70/L -> 200ml = ₹14.00
          lastRestockedAt: '2026-12-09T10:00:00.000Z',
        },
      ],
    );

    expect(cost.totalBatchCost).toBe(36);
    expect(cost.costPerUnit).toBe(36);
    expect(cost.missingIngredients).toBe(0);
  });

  it('records immutable movements for waste, rejects overdraft when strict, and allows when permitted', async () => {
    const repos = getWorkspaceRepositories('demo');

    // Waste deduction of 0.5 kg from 6.5 kg -> 6.0 kg
    const wasteRes = await repos.inventory.adjustStock(
      'biz-roast-hearth',
      'Chef Meera',
      {
        ingredientId: 'ing-beans-ind',
        type: 'deduct',
        movementType: 'waste',
        amount: 0.5,
        reason: 'Morning grinder calibration purge',
      },
    );
    expect(wasteRes.error).toBeNull();
    expect(wasteRes.data?.ingredient.quantity).toBe(6);

    const wasteMovs = await repos.inventory.listMovements(
      'biz-roast-hearth',
      ['br-blr-ind'],
      { movementType: 'waste' },
    );
    expect(wasteMovs.data?.items[0]?.notes).toBe(
      'Morning grinder calibration purge',
    );
    expect(wasteMovs.data?.items[0]?.quantityDelta).toBe(-0.5);

    // Attempting to deduct 10 kg when only 6 kg on hand must fail when strict
    const strictReject = await repos.inventory.adjustStock(
      'biz-roast-hearth',
      'Chef Meera',
      {
        ingredientId: 'ing-beans-ind',
        type: 'deduct',
        movementType: 'waste',
        amount: 10,
        reason: 'Overdraft attempt',
      },
    );
    expect(strictReject.error?.code).toBe('CONFLICT');

    // Enabling negativeStockAllowed permits overdraft cleanly
    const policyRes = await repos.inventory.updateBusinessStockPolicy(
      'biz-roast-hearth',
      true,
    );
    expect(policyRes.data?.negativeStockAllowed).toBe(true);

    const allowedOverdraft = await repos.inventory.adjustStock(
      'biz-roast-hearth',
      'Chef Meera',
      {
        ingredientId: 'ing-beans-ind',
        type: 'deduct',
        movementType: 'manual_adjustment',
        amount: 8,
        reason: 'Emergency evening batch override',
      },
    );
    expect(allowedOverdraft.error).toBeNull();
    expect(allowedOverdraft.data?.ingredient.quantity).toBe(-2);
  });

  it('saves custom recipe BOM, deducts stock on POS sale, and writes sale_consumption movements', async () => {
    const repos = getWorkspaceRepositories('demo');

    const saveRes = await repos.inventory.upsertRecipe(
      'biz-roast-hearth',
      'br-blr-ind',
      'Owner',
      {
        productId: 'prod-pesto-focaccia',
        yieldQty: 1,
        notes: 'Test focaccia BOM',
        items: [
          {
            ingredientId: 'ing-mozz-ind',
            quantity: 100,
            unit: 'g',
            wastagePct: 0,
          },
        ],
      },
    );
    expect(saveRes.error).toBeNull();

    // Incompatible unit (g on cups which are pcs) must fail validation cleanly
    const badUnitRes = await repos.inventory.upsertRecipe(
      'biz-roast-hearth',
      'br-blr-ind',
      'Owner',
      {
        productId: 'prod-pesto-focaccia',
        yieldQty: 1,
        items: [
          {
            ingredientId: 'ing-cups-ind',
            quantity: 10,
            unit: 'g',
            wastagePct: 0,
          },
        ],
      },
    );
    expect(badUnitRes.error?.code).toBe('VALIDATION_ERROR');

    // Mozzarella starts at 9.5 kg; ordering 5x panini consumes 0.5 kg -> 9.0 kg
    const orderRes = await repos.orders.placeOrder(
      'biz-roast-hearth',
      'br-blr-ind',
      'Cashier',
      {
        orderType: 'Takeaway',
        channelLabel: 'Counter',
        idempotencyKey: 'inv-bom-sale-01',
        paymentMethod: 'upi',
        paymentCollected: true,
        items: [
          {
            cartKey: 'p1',
            productId: 'prod-pesto-focaccia',
            productName: 'Roasted Veg & Pesto Panini',
            sku: 'RH-SND-008',
            station: 'Grill & Bakery',
            basePrice: 310,
            taxRate: 0.05,
            quantity: 5,
            variantDelta: 0,
            addons: [],
          },
        ],
      },
    );
    expect(orderRes.error).toBeNull();

    const ingredients = await repos.inventory.listIngredients(
      'biz-roast-hearth',
      ['br-blr-ind'],
    );
    const mozz = ingredients.data?.items.find((i) => i.id === 'ing-mozz-ind');
    expect(mozz?.quantity).toBe(9);

    const saleMovs = await repos.inventory.listMovements(
      'biz-roast-hearth',
      ['br-blr-ind'],
      { movementType: 'sale_consumption' },
    );
    expect(saleMovs.data?.items[0]?.referenceId).toBe(
      orderRes.data?.orderNumber,
    );
    expect(saleMovs.data?.items[0]?.quantityDelta).toBe(-0.5);
  });
});
