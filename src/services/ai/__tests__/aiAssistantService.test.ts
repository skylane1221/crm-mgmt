import { describe, expect, it } from 'vitest';
import {
  SEED_BRANCHES,
  SEED_BUSINESSES,
  SEED_CUSTOMERS,
  SEED_INGREDIENTS,
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_RECIPES,
  SEED_STOCK_MOVEMENTS,
} from '../../../data/seedData';
import { ROLE_DEFINITIONS } from '../../auth/authorizationService';
import type { PermissionCode } from '../../../types/auth';
import { processAssistantPrompt } from '../aiAssistantService';

function makeContext(permissions: PermissionCode[]) {
  const biz = SEED_BUSINESSES[0];
  const branches = SEED_BRANCHES.filter((b) => b.businessId === biz.id);
  const branchIds = [branches[0].id];

  return {
    dataMode: 'demo' as const,
    business: biz,
    branchScopeIds: branchIds,
    branches,
    permissions: new Set<PermissionCode>(permissions),
    orders: SEED_ORDERS.filter((o) => branchIds.includes(o.branchId)),
    products: SEED_PRODUCTS.filter((p) => p.businessId === biz.id),
    ingredients: SEED_INGREDIENTS.filter((i) => branchIds.includes(i.branchId)),
    stockMovements: SEED_STOCK_MOVEMENTS.filter((m) =>
      branchIds.includes(m.branchId),
    ),
    recipes: SEED_RECIPES.filter((r) => r.businessId === biz.id),
    customers: SEED_CUSTOMERS.filter((c) => c.businessId === biz.id),
  };
}

describe('Phase 10 AI Business Assistant permissions, analytics tools & human approval gates', () => {
  it('denies restricted analytics & inventory tools when caller lacks required RBAC permissions', async () => {
    const cashierPerms = ROLE_DEFINITIONS.cashier.permissions;
    const msg = await processAssistantPrompt(
      'Give me daily sales summary and explain low stock items',
      makeContext(cashierPerms),
    );

    expect(msg.toolCalls?.length).toBeGreaterThanOrEqual(2);
    expect(msg.toolCalls?.every((tc) => tc.status === 'denied')).toBe(true);
    expect(msg.content).toContain('lacks the required permissions');
  });

  it('executes scoped sales, low-stock, branch performance, product margin, and anomaly tools for authorized managers', async () => {
    const ownerPerms = ROLE_DEFINITIONS.owner.permissions;
    const msg = await processAssistantPrompt(
      'Give me daily sales summary, low stock items, top selling products, branch performance, and detect order anomalies',
      makeContext(ownerPerms),
    );

    const names = msg.toolCalls?.map((t) => t.toolName) ?? [];
    expect(names).toContain('get_daily_sales');
    expect(names).toContain('get_low_stock_items');
    expect(names).toContain('get_top_selling_products');
    expect(names).toContain('get_branch_performance');
    expect(names).toContain('detect_order_anomalies');
    expect(msg.toolCalls?.every((t) => t.status === 'succeeded')).toBe(true);
  });

  it('requires human approval before cancelling orders or adjusting stock and blocks unauthorized mutations', async () => {
    const cashierCtx = makeContext(ROLE_DEFINITIONS.cashier.permissions);
    const ownerCtx = makeContext(ROLE_DEFINITIONS.owner.permissions);
    const sampleOrder = ownerCtx.orders.find(
      (o) => o.kitchenStatus !== 'Cancelled',
    )!;
    const sampleIng = ownerCtx.ingredients[0];

    // Cashier lacks orders.cancel
    const deniedCancel = await processAssistantPrompt(
      `Cancel order ${sampleOrder.orderNumber}`,
      cashierCtx,
    );
    expect(deniedCancel.pendingAction).toBeUndefined();
    expect(deniedCancel.content).toContain('orders.cancel');

    // Owner receives a pending confirmation card (never auto-cancelled)
    const pendingCancel = await processAssistantPrompt(
      `Cancel order ${sampleOrder.orderNumber}`,
      ownerCtx,
    );
    expect(pendingCancel.approvalStatus).toBe('pending');
    expect(pendingCancel.pendingAction?.payload.type).toBe('cancel_order');

    // Owner proposing stock adjustment receives confirmation gate
    const pendingStock = await processAssistantPrompt(
      `Add 5 to ${sampleIng.name}`,
      ownerCtx,
    );
    expect(pendingStock.approvalStatus).toBe('pending');
    expect(pendingStock.pendingAction?.payload.type).toBe('adjust_stock');

    // Role permission edits remain governed cleanly in RBAC screens
    const blockedRoleEdit = await processAssistantPrompt(
      'Change employee role to admin for Vikram',
      ownerCtx,
    );
    expect(blockedRoleEdit.pendingAction).toBeUndefined();
    expect(blockedRoleEdit.content).toContain('Users & Permissions');
  });
});
