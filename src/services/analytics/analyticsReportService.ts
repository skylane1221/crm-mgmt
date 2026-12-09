import type {
  Branch,
  BusinessAnalyticsReport,
  DateFilterState,
  Ingredient,
  Order,
  OrderType,
  Product,
  Recipe,
  StockMovement,
} from '../../types/domain';
import {
  calculateRecipeCost,
  computeOrderItemTotal,
  shiftLocalDate,
  toLocalISODate,
} from '../../utils/format';

export interface MetricFormulaDefinition {
  metric: string;
  formula: string;
  source: string;
}

export const METRIC_DEFINITIONS: MetricFormulaDefinition[] = [
  {
    metric: 'Gross Sales',
    formula: 'SUM(order.total_amount) across all non-cancelled orders in range',
    source: 'orders (total_amount)',
  },
  {
    metric: 'Net Sales',
    formula: 'SUM(GREATEST(0, order.subtotal - order.discount_amount)) excluding taxes & cancelled orders',
    source: 'orders (subtotal, discount_amount)',
  },
  {
    metric: 'Taxes & Discounts',
    formula: 'SUM(tax_amount) and SUM(discount_amount) on active non-cancelled orders',
    source: 'orders (tax_amount, discount_amount)',
  },
  {
    metric: 'Refunds',
    formula: 'SUM(refunds.amount) processed in window (or refundedAmount on order)',
    source: 'refunds / order.refundedAmount',
  },
  {
    metric: 'Average Order Value (AOV)',
    formula: 'Gross Sales / COUNT(non-cancelled orders)',
    source: 'orders',
  },
  {
    metric: 'COGS & Food Cost %',
    formula: 'COGS = SUM(qty * BOM cost or costPrice); Food Cost % = (COGS / Net Sales) * 100',
    source: 'order_items + recipes/products',
  },
  {
    metric: 'Gross Profit',
    formula: 'MAX(0, Net Sales - Refunds - COGS Estimate)',
    source: 'orders, refunds, recipes/products',
  },
  {
    metric: 'Inventory Valuation & Stock Wastage',
    formula: 'Valuation = SUM(stock_balances.qty * unit_cost); Wastage = SUM(|waste delta| * unit_cost)',
    source: 'stock_balances, stock_movements (waste)',
  },
];

export function resolveAnalyticsDateWindow(filter: DateFilterState): {
  startIso: string;
  endIso: string;
  label: string;
} {
  const todayStr = toLocalISODate(new Date());
  let startStr = todayStr;
  let endStr = todayStr;
  let label = 'Today';

  if (filter.preset === 'yesterday') {
    const yStr = shiftLocalDate(-1);
    startStr = yStr;
    endStr = yStr;
    label = 'Yesterday';
  } else if (filter.preset === '7d') {
    startStr = shiftLocalDate(-6);
    endStr = todayStr;
    label = 'Last 7 days';
  } else if (filter.preset === '30d') {
    startStr = shiftLocalDate(-29);
    endStr = todayStr;
    label = 'Last 30 days';
  } else if (filter.preset === 'custom') {
    startStr = filter.customStart || shiftLocalDate(-6);
    endStr = filter.customEnd || todayStr;
    if (startStr > endStr) {
      const tmp = startStr;
      startStr = endStr;
      endStr = tmp;
    }
    label = `${startStr} to ${endStr}`;
  }

  return {
    startIso: new Date(`${startStr}T00:00:00`).toISOString(),
    endIso: new Date(`${endStr}T23:59:59.999`).toISOString(),
    label,
  };
}

/**
 * Deterministic analytics calculator computing every Section 10.4 metric from live records.
 * Never injects synthetic/hardcoded baseline data when reporting actual transactions.
 */
export function computeAnalyticsReportFromState(params: {
  source?: BusinessAnalyticsReport['source'];
  branchIds: string[];
  branches: Branch[];
  dateFilter: DateFilterState;
  orders: Order[];
  products: Product[];
  ingredients: Ingredient[];
  stockMovements: StockMovement[];
  recipes: Recipe[];
}): BusinessAnalyticsReport {
  const {
    source = 'demo_computed',
    branchIds,
    branches,
    dateFilter,
    orders,
    products,
    ingredients,
    stockMovements,
    recipes,
  } = params;

  const branchSet = new Set(branchIds);
  const { startIso, endIso, label } = resolveAnalyticsDateWindow(dateFilter);
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();

  const productMap = new Map(products.map((p) => [p.id, p]));
  const recipeCostByKey = new Map<string, number>();

  const getItemUnitCost = (
    productId: string,
    variantName?: string,
    fallbackPrice = 0,
  ): number => {
    const key = `${productId}::${variantName ?? ''}`;
    if (recipeCostByKey.has(key)) {
      return recipeCostByKey.get(key)!;
    }
    const prod = productMap.get(productId);
    const matchingRecipe =
      recipes.find(
        (r) =>
          r.productId === productId &&
          Boolean(variantName) &&
          r.variantName === variantName,
      ) ?? recipes.find((r) => r.productId === productId && !r.variantId);

    let cost = prod?.costPrice ?? Math.round(fallbackPrice * 0.34 * 100) / 100;
    if (matchingRecipe) {
      const calc = calculateRecipeCost(matchingRecipe, ingredients);
      if (calc.costPerUnit > 0) {
        cost = calc.costPerUnit;
      }
    }
    recipeCostByKey.set(key, cost);
    return cost;
  };

  let grossSales = 0;
  let netSales = 0;
  let taxes = 0;
  let discounts = 0;
  let refunds = 0;
  let totalOrders = 0;
  let cancelledOrders = 0;
  let cogsEstimate = 0;

  const branchAgg = new Map<
    string,
    { ordersCount: number; grossSales: number; netSales: number }
  >();
  for (const bId of branchIds) {
    branchAgg.set(bId, { ordersCount: 0, grossSales: 0, netSales: 0 });
  }

  const channelAgg: Record<OrderType, { ordersCount: number; grossSales: number }> = {
    'Dine-In': { ordersCount: 0, grossSales: 0 },
    Takeaway: { ordersCount: 0, grossSales: 0 },
    Delivery: { ordersCount: 0, grossSales: 0 },
  };

  const prodAgg = new Map<
    string,
    {
      productId: string;
      productName: string;
      sku: string;
      categoryName: string;
      unitsSold: number;
      revenue: number;
      cogs: number;
    }
  >();

  const catAgg = new Map<string, { unitsSold: number; revenue: number }>();
  const dayAgg = new Map<
    string,
    { grossSales: number; netSales: number; ordersCount: number }
  >();

  for (const ord of orders) {
    if (!branchSet.has(ord.branchId)) continue;
    const tMs = new Date(ord.createdAt).getTime();
    if (tMs < startMs || tMs > endMs) continue;

    refunds += ord.refundedAmount ?? (ord.paymentStatus === 'Refunded' ? ord.totalAmount : 0);

    if (ord.kitchenStatus === 'Cancelled' || ord.orderStatus === 'cancelled') {
      cancelledOrders += 1;
      continue;
    }

    const orderNet = Math.max(0, ord.subtotal - ord.discountAmount);
    grossSales += ord.totalAmount;
    netSales += orderNet;
    taxes += ord.taxAmount;
    discounts += ord.discountAmount;
    totalOrders += 1;

    const br = branchAgg.get(ord.branchId);
    if (br) {
      br.ordersCount += 1;
      br.grossSales += ord.totalAmount;
      br.netSales += orderNet;
    }

    channelAgg[ord.orderType].ordersCount += 1;
    channelAgg[ord.orderType].grossSales += ord.totalAmount;

    const dateKey = toLocalISODate(new Date(ord.createdAt));
    const dayEntry = dayAgg.get(dateKey) ?? {
      grossSales: 0,
      netSales: 0,
      ordersCount: 0,
    };
    dayEntry.grossSales += ord.totalAmount;
    dayEntry.netSales += orderNet;
    dayEntry.ordersCount += 1;
    dayAgg.set(dateKey, dayEntry);

    for (const item of ord.items) {
      const prod = productMap.get(item.productId);
      const catName = prod?.category ?? 'Menu Items';
      const itemRev = computeOrderItemTotal(item);
      const unitCogs = getItemUnitCost(
        item.productId,
        item.variantName,
        item.unitPrice,
      );
      const lineCogs = unitCogs * item.quantity;
      cogsEstimate += lineCogs;

      const pPrev = prodAgg.get(item.productId) ?? {
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        categoryName: catName,
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
      };
      pPrev.unitsSold += item.quantity;
      pPrev.revenue += itemRev;
      pPrev.cogs += lineCogs;
      prodAgg.set(item.productId, pPrev);

      const cPrev = catAgg.get(catName) ?? { unitsSold: 0, revenue: 0 };
      cPrev.unitsSold += item.quantity;
      cPrev.revenue += itemRev;
      catAgg.set(catName, cPrev);
    }
  }

  let inventoryValuation = 0;
  const ingCostById = new Map<string, number>();
  for (const ing of ingredients) {
    if (!branchSet.has(ing.branchId)) continue;
    inventoryValuation += ing.quantity * ing.unitCost;
    ingCostById.set(ing.id, ing.unitCost);
    if (ing.ingredientId) {
      ingCostById.set(ing.ingredientId, ing.unitCost);
    }
  }

  let stockWastageValue = 0;
  for (const mov of stockMovements) {
    if (!branchSet.has(mov.branchId) || mov.movementType !== 'waste') continue;
    const tMs = new Date(mov.timestamp).getTime();
    if (tMs < startMs || tMs > endMs) continue;
    const cost = ingCostById.get(mov.ingredientId) ?? 0;
    stockWastageValue += Math.abs(mov.quantityDelta) * cost;
  }

  const r2 = (n: number) => Math.round(n * 100) / 100;
  grossSales = r2(grossSales);
  netSales = r2(netSales);
  taxes = r2(taxes);
  discounts = r2(discounts);
  refunds = r2(refunds);
  cogsEstimate = r2(cogsEstimate);
  const grossProfit = r2(Math.max(0, netSales - refunds - cogsEstimate));
  const avgOrderValue = totalOrders > 0 ? r2(grossSales / totalOrders) : 0;
  const foodCostPct =
    netSales > 0 ? Math.round((cogsEstimate / netSales) * 1000) / 10 : 0;

  const byBranch = branchIds.map((bId) => {
    const branchMeta = branches.find((b) => b.id === bId);
    const stats = branchAgg.get(bId) ?? {
      ordersCount: 0,
      grossSales: 0,
      netSales: 0,
    };
    return {
      branchId: bId,
      branchName: branchMeta?.name ?? bId,
      branchCode: branchMeta?.code ?? bId,
      ordersCount: stats.ordersCount,
      grossSales: r2(stats.grossSales),
      netSales: r2(stats.netSales),
    };
  });

  const totalChanRev =
    channelAgg['Dine-In'].grossSales +
    channelAgg.Takeaway.grossSales +
    channelAgg.Delivery.grossSales;

  const byChannel = (['Dine-In', 'Delivery', 'Takeaway'] as const).map(
    (orderType) => {
      const entry = channelAgg[orderType];
      return {
        orderType,
        ordersCount: entry.ordersCount,
        grossSales: r2(entry.grossSales),
        sharePct:
          totalChanRev > 0
            ? Math.round((entry.grossSales / totalChanRev) * 1000) / 10
            : 0,
      };
    },
  );

  const byProduct = Array.from(prodAgg.values())
    .map((p) => {
      const profit = Math.max(0, p.revenue - p.cogs);
      return {
        ...p,
        revenue: r2(p.revenue),
        cogs: r2(p.cogs),
        grossProfit: r2(profit),
        foodCostPct:
          p.revenue > 0 ? Math.round((p.cogs / p.revenue) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  const totalCatRev = Array.from(catAgg.values()).reduce(
    (sum, c) => sum + c.revenue,
    0,
  );
  const byCategory = Array.from(catAgg.entries())
    .map(([categoryName, entry]) => ({
      categoryName,
      unitsSold: entry.unitsSold,
      revenue: r2(entry.revenue),
      sharePct:
        totalCatRev > 0
          ? Math.round((entry.revenue / totalCatRev) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  const dailyTrend = Array.from(dayAgg.entries())
    .sort(([d1], [d2]) => d1.localeCompare(d2))
    .map(([date, entry]) => ({
      date,
      grossSales: r2(entry.grossSales),
      netSales: r2(entry.netSales),
      ordersCount: entry.ordersCount,
    }));

  return {
    source,
    rangeLabel: label,
    startIso,
    endIso,
    summary: {
      grossSales,
      netSales,
      taxes,
      discounts,
      refunds,
      totalOrders,
      cancelledOrders,
      avgOrderValue,
      cogsEstimate,
      grossProfit,
      foodCostPct,
      inventoryValuation: r2(inventoryValuation),
      stockWastageValue: r2(stockWastageValue),
    },
    byBranch,
    byChannel,
    byProduct,
    byCategory,
    dailyTrend,
  };
}
