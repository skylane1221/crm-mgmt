import { beforeEach, describe, expect, it } from 'vitest';
import { demoRepository } from '../../demoRepository';
import { getWorkspaceRepositories } from '../../repositories/repositoryFactory';
import { computeAnalyticsReportFromState } from '../analyticsReportService';
import { buildCsvContent, escapeCsvCell } from '../../../utils/csv';
import type {
  Branch,
  DateFilterState,
  Ingredient,
  Order,
  Product,
  Recipe,
  StockMovement,
} from '../../../types/domain';
import { toLocalISODate } from '../../../utils/format';

describe('Phase 8 analytics calculations, procurement GRN ledger, CRM & CSV export safety', () => {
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

  it('computes deterministic Section 10.4 analytics metrics with BOM COGS, refunds, and wastage', () => {
    const todayStr = toLocalISODate(new Date());
    const nowIso = new Date().toISOString();

    const branches: Branch[] = [
      {
        id: 'br-1',
        businessId: 'biz-1',
        name: 'Indiranagar Flagship',
        code: 'BLR-IND',
        city: 'Bengaluru',
        state: 'Karnataka',
        isPrimary: true,
      },
    ];

    const products: Product[] = [
      {
        id: 'prod-cap',
        businessId: 'biz-1',
        name: 'Cappuccino',
        description: 'Espresso + steamed milk',
        category: 'Hot Beverages',
        sku: 'BEV-CAP',
        price: 200,
        costPrice: 50,
        taxCategory: 'GST_5',
        available: true,
        station: 'Hot Bar',
        imagePreset: 'coffee',
        variants: [],
        addons: [],
        updatedAt: nowIso,
      },
    ];

    const ingredients: Ingredient[] = [
      {
        id: 'sb-1',
        ingredientId: 'ing-beans',
        branchId: 'br-1',
        name: 'Espresso Beans',
        sku: 'INV-BEANS',
        category: 'Coffee & Tea',
        quantity: 10,
        unit: 'kg',
        reorderThreshold: 2,
        unitCost: 1000,
        lastRestockedAt: nowIso,
      },
    ];

    const recipes: Recipe[] = [
      {
        id: 'rec-cap',
        businessId: 'biz-1',
        productId: 'prod-cap',
        productName: 'Cappuccino',
        productSku: 'BEV-CAP',
        yieldQty: 1,
        items: [
          {
            id: 'ri-1',
            ingredientId: 'ing-beans',
            ingredientName: 'Espresso Beans',
            ingredientSku: 'INV-BEANS',
            quantity: 20, // 20g -> 0.02kg * ₹1000 = ₹20 BOM unit cost
            unit: 'g',
            wastagePct: 0,
          },
        ],
        updatedAt: nowIso,
      },
    ];

    const orders: Order[] = [
      {
        id: 'ord-1',
        businessId: 'biz-1',
        branchId: 'br-1',
        orderNumber: 'ORD-1001',
        createdAt: nowIso,
        orderType: 'Dine-In',
        channelLabel: 'Counter',
        items: [
          {
            id: 'oi-1',
            productId: 'prod-cap',
            productName: 'Cappuccino',
            sku: 'BEV-CAP',
            station: 'Hot Bar',
            quantity: 2,
            unitPrice: 200,
            taxRate: 0.05,
            variantDelta: 0,
            addons: [],
          },
        ],
        subtotal: 400,
        discountAmount: 40,
        taxAmount: 18,
        totalAmount: 378,
        refundedAmount: 20,
        paymentMethod: 'upi',
        paymentStatus: 'Paid',
        kitchenStatus: 'Completed',
      },
      {
        id: 'ord-cancelled',
        businessId: 'biz-1',
        branchId: 'br-1',
        orderNumber: 'ORD-1002',
        createdAt: nowIso,
        orderType: 'Takeaway',
        channelLabel: 'Counter',
        items: [
          {
            id: 'oi-2',
            productId: 'prod-cap',
            productName: 'Cappuccino',
            sku: 'BEV-CAP',
            station: 'Hot Bar',
            quantity: 1,
            unitPrice: 200,
            taxRate: 0.05,
            variantDelta: 0,
            addons: [],
          },
        ],
        subtotal: 200,
        discountAmount: 0,
        taxAmount: 10,
        totalAmount: 210,
        paymentMethod: 'cash',
        paymentStatus: 'Refunded',
        kitchenStatus: 'Cancelled',
      },
    ];

    const stockMovements: StockMovement[] = [
      {
        id: 'mov-waste-1',
        businessId: 'biz-1',
        branchId: 'br-1',
        ingredientId: 'sb-1',
        ingredientName: 'Espresso Beans',
        sku: 'INV-BEANS',
        movementType: 'waste',
        quantityDelta: -0.5, // 0.5 kg * ₹1000 = ₹500 wastage
        unit: 'kg',
        balanceAfter: 10,
        referenceType: 'manual',
        actor: 'Manager',
        timestamp: nowIso,
      },
    ];

    const dateFilter: DateFilterState = {
      preset: 'today',
      customStart: todayStr,
      customEnd: todayStr,
    };

    const report = computeAnalyticsReportFromState({
      source: 'demo_computed',
      branchIds: ['br-1'],
      branches,
      dateFilter,
      orders,
      products,
      ingredients,
      stockMovements,
      recipes,
    });

    expect(report.summary.totalOrders).toBe(1);
    expect(report.summary.cancelledOrders).toBe(1);
    expect(report.summary.grossSales).toBe(378);
    expect(report.summary.netSales).toBe(360);
    expect(report.summary.taxes).toBe(18);
    expect(report.summary.discounts).toBe(40);
    // Partial refund on active order (₹20) + full refund on cancelled order (₹210)
    expect(report.summary.refunds).toBe(230);
    expect(report.summary.avgOrderValue).toBe(378);
    // BOM COGS: 2 * ₹20 = ₹40
    expect(report.summary.cogsEstimate).toBe(40);
    // Gross Profit = Net Sales (360) - Refunds (230) - COGS (40) = 90
    expect(report.summary.grossProfit).toBe(90);
    expect(report.summary.foodCostPct).toBe(11.1);
    // Inventory valuation = 10kg * ₹1000 = 10000
    expect(report.summary.inventoryValuation).toBe(10000);
    // Stock wastage = 0.5kg * ₹1000 = 500
    expect(report.summary.stockWastageValue).toBe(500);
    expect(report.byBranch).toHaveLength(1);
    expect(report.byBranch[0].ordersCount).toBe(1);
    expect(report.byCategory[0].categoryName).toBe('Hot Beverages');
    expect(report.byProduct[0].grossProfit).toBe(360); // 400 revenue - 40 COGS
  });

  it('creates supplier, issues PO, posts partial & full GRNs updating stock_movements, and guards cancellation', async () => {
    const repos = getWorkspaceRepositories('demo');
    const snap = demoRepository.loadSnapshot();
    const targetBranchId = 'br-blr-ind';
    const targetIng = snap.ingredients.find((i) => i.branchId === targetBranchId)!;
    const initialQty = targetIng.quantity;

    const supRes = await repos.procurement.upsertSupplier(
      'biz-roast',
      targetBranchId,
      'Owner',
      {
        name: 'Coorg Specialty Estates',
        contactName: 'Ramesh Rao',
        phone: '+91 98450 99887',
        email: 'supply@coorgestates.in',
        gstin: '29AABCC1234K1Z9',
        status: 'active',
        items: [
          {
            ingredientId: targetIng.id,
            contractedUnitCost: 920,
            leadTimeDays: 2,
            supplierSku: 'CE-001',
          },
        ],
      },
    );
    expect(supRes.error).toBeNull();
    expect(supRes.data?.items).toHaveLength(1);

    const poRes = await repos.procurement.createPurchaseOrder('biz-roast', 'Owner', {
      branchId: targetBranchId,
      supplierId: supRes.data!.id,
      expectedDate: toLocalISODate(new Date()),
      taxAmount: 460,
      items: [
        {
          ingredientId: targetIng.id,
          orderedQty: 10,
          unitCost: 920,
        },
      ],
    });
    expect(poRes.error).toBeNull();
    const po = poRes.data!;
    expect(po.subtotal).toBe(9200);
    expect(po.totalAmount).toBe(9660);
    expect(po.status).toBe('submitted');

    // Partial GRN: receive 4 out of 10
    const grn1 = await repos.procurement.receiveGrn('biz-roast', 'Manager', {
      purchaseOrderId: po.id,
      supplierInvoiceRef: 'INV-PART-1',
      receipts: [{ poItemId: po.items[0].id, receivedQty: 4 }],
    });
    expect(grn1.error).toBeNull();

    let afterGrn1 = demoRepository.loadSnapshot();
    let updatedPo = (afterGrn1.purchaseOrders ?? []).find((p) => p.id === po.id)!;
    expect(updatedPo.status).toBe('partially_received');
    expect(updatedPo.items[0].receivedQty).toBe(4);
    expect(
      afterGrn1.ingredients.find((i) => i.id === targetIng.id)?.quantity,
    ).toBeCloseTo(initialQty + 4, 3);

    // Cannot cancel a partially received PO
    const badCancel = await repos.procurement.cancelPurchaseOrder(
      'biz-roast',
      'Owner',
      po.id,
    );
    expect(badCancel.error?.message).toContain('Cannot cancel');

    // Remaining GRN: receive 6
    const grn2 = await repos.procurement.receiveGrn('biz-roast', 'Manager', {
      purchaseOrderId: po.id,
      supplierInvoiceRef: 'INV-FINAL-2',
      receipts: [{ poItemId: po.items[0].id, receivedQty: 6 }],
    });
    expect(grn2.error).toBeNull();

    afterGrn1 = demoRepository.loadSnapshot();
    updatedPo = (afterGrn1.purchaseOrders ?? []).find((p) => p.id === po.id)!;
    expect(updatedPo.status).toBe('received');
    expect(
      afterGrn1.ingredients.find((i) => i.id === targetIng.id)?.quantity,
    ).toBeCloseTo(initialQty + 10, 3);

    const grnMovements = afterGrn1.stockMovements.filter(
      (m) =>
        m.movementType === 'purchase_received' &&
        m.ingredientId === targetIng.id &&
        (m.referenceId === grn1.data?.grnNumber ||
          m.referenceId === grn2.data?.grnNumber),
    );
    expect(grnMovements).toHaveLength(2);
  });

  it('tracks CRM consent timestamps, progresses loyalty tiers, blocks negative balances, and anonymizes PII', async () => {
    const repos = getWorkspaceRepositories('demo');

    const created = await repos.crm.upsertCustomer(
      'biz-roast',
      'br-blr-ind',
      'Cashier',
      {
        fullName: 'Vikramaditya Joshi',
        phone: '+91 99001 12345',
        email: 'vikram@example.in',
        segment: 'new',
        marketingOptIn: false,
        notes: 'Prefers dark roast pour-over',
      },
    );
    expect(created.error).toBeNull();
    const customer = created.data!;
    expect(customer.loyaltyTier).toBe('bronze');
    expect(customer.consentUpdatedAt).toBeTruthy();

    // Bronze -> Silver (>= 500)
    const silverRes = await repos.crm.adjustLoyaltyPoints(
      'biz-roast',
      'br-blr-ind',
      'Manager',
      {
        customerId: customer.id,
        pointsDelta: 600,
        reason: 'Opening welcome bonus',
      },
    );
    expect(silverRes.error).toBeNull();
    expect(silverRes.data?.pointsBalance).toBe(600);
    expect(silverRes.data?.loyaltyTier).toBe('silver');

    // Silver -> Gold (>= 1500)
    const goldRes = await repos.crm.adjustLoyaltyPoints(
      'biz-roast',
      'br-blr-ind',
      'Manager',
      {
        customerId: customer.id,
        pointsDelta: 950,
        reason: 'Annual spend tier boost',
      },
    );
    expect(goldRes.error).toBeNull();
    expect(goldRes.data?.pointsBalance).toBe(1550);
    expect(goldRes.data?.loyaltyTier).toBe('gold');

    // Reject overdraft below 0
    const overdraftRes = await repos.crm.adjustLoyaltyPoints(
      'biz-roast',
      'br-blr-ind',
      'Manager',
      {
        customerId: customer.id,
        pointsDelta: -2000,
        reason: 'Invalid redemption',
      },
    );
    expect(overdraftRes.error?.message).toContain('Insufficient loyalty points');

    // Anonymize PII
    const anonRes = await repos.crm.anonymizeCustomer(
      'biz-roast',
      'br-blr-ind',
      'Owner',
      customer.id,
      'GDPR erasure request',
    );
    expect(anonRes.error).toBeNull();
    const listAfter = await repos.crm.listCustomers('biz-roast');
    expect(listAfter.data?.some((c) => c.id === customer.id)).toBe(false);
  });

  it('neutralizes CSV spreadsheet formula injection characters safely', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe('"\'+SUM(A1:A2)"');
    expect(escapeCsvCell('-123')).toBe('"\'-123"');
    expect(escapeCsvCell('@malicious')).toBe('"\'@malicious"');
    const csv = buildCsvContent(['Name', 'Note'], [['=1+1', 'Clean "note"']]);
    expect(csv).toBe('"Name","Note"\n"\'=1+1","Clean ""note"""');
  });
});
