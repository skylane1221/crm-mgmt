import { SEED_HISTORICAL_DAYS, TODAY_SHIFT_BASELINE } from '../data/seedData';
import type {
  DateFilterState,
  Ingredient,
  Order,
  OrderType,
  Product,
} from '../types/domain';
import {
  computeOrderItemTotal,
  getIngredientStatus,
  shiftLocalDate,
  toLocalISODate,
} from '../utils/format';

export interface RevenuePoint {
  label: string;
  grossSales: number;
  netSales: number;
  orders: number;
}

export interface ChannelMetric {
  channel: OrderType;
  sales: number;
  orders: number;
  sharePct: number;
}

export interface TopProductMetric {
  productId: string;
  name: string;
  category: string;
  sku: string;
  unitsSold: number;
  revenue: number;
  sharePct: number;
}

export interface DashboardMetrics {
  grossSales: number;
  netSales: number;
  totalOrders: number;
  avgOrderValue: number;
  grossProfit: number;
  grossMarginPct: number;
  lowStockCount: number;
  outOfStockCount: number;
  revenueTrend: RevenuePoint[];
  channelSplit: ChannelMetric[];
  topProducts: TopProductMetric[];
  rangeLabel: string;
  comparisonNote: string;
}

export function getDateRangeLabel(filter: DateFilterState): string {
  switch (filter.preset) {
    case 'today':
      return 'Today';
    case 'yesterday':
      return 'Yesterday';
    case '7d':
      return 'Last 7 days';
    case '30d':
      return 'Last 30 days';
    case 'custom':
      return `${filter.customStart || 'Start'} to ${filter.customEnd || 'End'}`;
  }
}

function getTodayLiveStats(
  branchIds: string[],
  orders: Order[],
  products: Product[],
): {
  grossSales: number;
  netSales: number;
  ordersCount: number;
  grossProfit: number;
  hourlyPoints: RevenuePoint[];
  byChannel: Record<OrderType, { sales: number; orders: number }>;
  productTotals: Record<string, { units: number; revenue: number }>;
} {
  const todayISO = toLocalISODate(new Date());
  const branchSet = new Set(branchIds);

  let baseGross = 0;
  let baseNet = 0;
  let baseOrders = 0;
  let baseProfit = 0;

  const byChannel: Record<OrderType, { sales: number; orders: number }> = {
    'Dine-In': { sales: 0, orders: 0 },
    Delivery: { sales: 0, orders: 0 },
    Takeaway: { sales: 0, orders: 0 },
  };

  const hourLabels = [
    '08:00',
    '10:00',
    '12:00',
    '14:00',
    '16:00',
    '18:00',
    '20:00',
    '22:00',
  ];
  const hourlyGross = new Array<number>(hourLabels.length).fill(0);
  const hourlyOrders = new Array<number>(hourLabels.length).fill(0);

  for (const branchId of branchIds) {
    const base = TODAY_SHIFT_BASELINE[branchId];
    if (!base) continue;
    baseGross += base.grossSales;
    baseNet += base.netSales;
    baseOrders += base.ordersCount;
    baseProfit += base.grossProfit;

    for (const ch of ['Dine-In', 'Delivery', 'Takeaway'] as const) {
      byChannel[ch].sales += base.byChannel[ch].sales;
      byChannel[ch].orders += base.byChannel[ch].orders;
    }

    const curve = [0.06, 0.11, 0.16, 0.18, 0.14, 0.13, 0.14, 0.08];
    curve.forEach((weight, idx) => {
      hourlyGross[idx] += Math.round(base.grossSales * weight);
      hourlyOrders[idx] += Math.max(1, Math.round(base.ordersCount * weight));
    });
  }

  const productTotals: Record<string, { units: number; revenue: number }> = {};

  // Seed baseline product mix proportional to shift sales
  const branchProducts = products.filter((p) => p.available);
  const baselineTopWeights = [0.24, 0.2, 0.17, 0.15, 0.13, 0.11];
  branchProducts.slice(0, 6).forEach((prod, idx) => {
    const rev = Math.round(baseGross * 0.65 * (baselineTopWeights[idx] ?? 0.08));
    const units = Math.max(2, Math.round(rev / Math.max(1, prod.price)));
    productTotals[prod.id] = { units, revenue: rev };
  });

  // Layer live active non-cancelled today's orders from shared state
  const costMap = new Map(products.map((p) => [p.id, p.costPrice]));
  const todayOrders = orders.filter((o) => {
    if (!branchSet.has(o.branchId)) return false;
    if (o.kitchenStatus === 'Cancelled') return false;
    return toLocalISODate(new Date(o.createdAt)) === todayISO;
  });

  for (const order of todayOrders) {
    baseGross += order.totalAmount;
    baseNet += order.subtotal - order.discountAmount;
    baseOrders += 1;

    let orderCost = 0;
    for (const item of order.items) {
      const lineTotal = computeOrderItemTotal(item);
      const unitCost = costMap.get(item.productId) ?? item.unitPrice * 0.34;
      orderCost += unitCost * item.quantity;

      if (!productTotals[item.productId]) {
        productTotals[item.productId] = { units: 0, revenue: 0 };
      }
      productTotals[item.productId].units += item.quantity;
      productTotals[item.productId].revenue += lineTotal;
    }

    baseProfit += Math.max(0, order.subtotal - order.discountAmount - orderCost);
    byChannel[order.orderType].sales += order.totalAmount;
    byChannel[order.orderType].orders += 1;

    const hr = new Date(order.createdAt).getHours();
    const bucketIdx = Math.min(
      hourLabels.length - 1,
      Math.max(0, Math.floor((hr - 8) / 2)),
    );
    hourlyGross[bucketIdx] += order.totalAmount;
    hourlyOrders[bucketIdx] += 1;
  }

  const hourlyPoints: RevenuePoint[] = hourLabels.map((label, idx) => ({
    label,
    grossSales: Math.round(hourlyGross[idx]),
    netSales: Math.round(hourlyGross[idx] / 1.052),
    orders: hourlyOrders[idx],
  }));

  return {
    grossSales: Math.round(baseGross),
    netSales: Math.round(baseNet),
    ordersCount: baseOrders,
    grossProfit: Math.round(baseProfit),
    hourlyPoints,
    byChannel,
    productTotals,
  };
}

export function computeDashboardMetrics(params: {
  branchIds: string[];
  dateFilter: DateFilterState;
  orders: Order[];
  products: Product[];
  ingredients: Ingredient[];
}): DashboardMetrics {
  const { branchIds, dateFilter, orders, products, ingredients } = params;
  const branchSet = new Set(branchIds);

  // Live stock counts always reflect real current branch inventory
  const branchIngredients = ingredients.filter((i) => branchSet.has(i.branchId));
  let lowStockCount = 0;
  let outOfStockCount = 0;
  for (const ing of branchIngredients) {
    const status = getIngredientStatus(ing);
    if (status === 'low_stock') lowStockCount += 1;
    if (status === 'out_of_stock') outOfStockCount += 1;
  }

  const todayISO = toLocalISODate(new Date());
  const yesterdayISO = shiftLocalDate(-1);
  const todayStats = getTodayLiveStats(branchIds, orders, products);

  const productTotals: Record<string, { units: number; revenue: number }> = {};
  const byChannel: Record<OrderType, { sales: number; orders: number }> = {
    'Dine-In': { sales: 0, orders: 0 },
    Delivery: { sales: 0, orders: 0 },
    Takeaway: { sales: 0, orders: 0 },
  };

  let grossSales = 0;
  let netSales = 0;
  let totalOrders = 0;
  let grossProfit = 0;
  let revenueTrend: RevenuePoint[];
  let comparisonNote: string;

  if (dateFilter.preset === 'today') {
    grossSales = todayStats.grossSales;
    netSales = todayStats.netSales;
    totalOrders = todayStats.ordersCount;
    grossProfit = todayStats.grossProfit;
    revenueTrend = todayStats.hourlyPoints;
    Object.assign(byChannel, todayStats.byChannel);
    Object.assign(productTotals, todayStats.productTotals);
    comparisonNote = 'Live shift + active POS orders';
  } else if (dateFilter.preset === 'yesterday') {
    const yDays = SEED_HISTORICAL_DAYS.filter(
      (d) => d.date === yesterdayISO && branchSet.has(d.branchId),
    );
    for (const d of yDays) {
      grossSales += d.grossSales;
      netSales += d.netSales;
      totalOrders += d.ordersCount;
      grossProfit += d.grossProfit;
      for (const ch of ['Dine-In', 'Delivery', 'Takeaway'] as const) {
        byChannel[ch].sales += d.byChannel[ch].sales;
        byChannel[ch].orders += d.byChannel[ch].orders;
      }
      for (const [pid, stats] of Object.entries(d.topProductSales)) {
        if (!productTotals[pid]) productTotals[pid] = { units: 0, revenue: 0 };
        productTotals[pid].units += stats.units;
        productTotals[pid].revenue += stats.revenue;
      }
    }
    const daySlots = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00'];
    const curve = [0.05, 0.1, 0.15, 0.18, 0.14, 0.14, 0.15, 0.09];
    revenueTrend = daySlots.map((label, i) => ({
      label,
      grossSales: Math.round(grossSales * curve[i]),
      netSales: Math.round(netSales * curve[i]),
      orders: Math.max(1, Math.round(totalOrders * curve[i])),
    }));
    comparisonNote = 'Full previous trading day';
  } else {
    let startISO = shiftLocalDate(-6);
    let endISO = todayISO;

    if (dateFilter.preset === '30d') {
      startISO = shiftLocalDate(-29);
    } else if (dateFilter.preset === 'custom') {
      startISO = dateFilter.customStart || shiftLocalDate(-6);
      endISO = dateFilter.customEnd || todayISO;
      if (startISO > endISO) {
        const tmp = startISO;
        startISO = endISO;
        endISO = tmp;
      }
    }

    const matchingDays = SEED_HISTORICAL_DAYS.filter(
      (d) => branchSet.has(d.branchId) && d.date >= startISO && d.date <= endISO,
    );

    const byDateMap = new Map<
      string,
      { grossSales: number; netSales: number; orders: number }
    >();

    for (const d of matchingDays) {
      grossSales += d.grossSales;
      netSales += d.netSales;
      totalOrders += d.ordersCount;
      grossProfit += d.grossProfit;

      for (const ch of ['Dine-In', 'Delivery', 'Takeaway'] as const) {
        byChannel[ch].sales += d.byChannel[ch].sales;
        byChannel[ch].orders += d.byChannel[ch].orders;
      }

      for (const [pid, stats] of Object.entries(d.topProductSales)) {
        if (!productTotals[pid]) productTotals[pid] = { units: 0, revenue: 0 };
        productTotals[pid].units += stats.units;
        productTotals[pid].revenue += stats.revenue;
      }

      const prev = byDateMap.get(d.date) ?? {
        grossSales: 0,
        netSales: 0,
        orders: 0,
      };
      byDateMap.set(d.date, {
        grossSales: prev.grossSales + d.grossSales,
        netSales: prev.netSales + d.netSales,
        orders: prev.orders + d.ordersCount,
      });
    }

    // Include Today's live figures if today falls within the selected window
    if (todayISO >= startISO && todayISO <= endISO) {
      grossSales += todayStats.grossSales;
      netSales += todayStats.netSales;
      totalOrders += todayStats.ordersCount;
      grossProfit += todayStats.grossProfit;
      for (const ch of ['Dine-In', 'Delivery', 'Takeaway'] as const) {
        byChannel[ch].sales += todayStats.byChannel[ch].sales;
        byChannel[ch].orders += todayStats.byChannel[ch].orders;
      }
      for (const [pid, stats] of Object.entries(todayStats.productTotals)) {
        if (!productTotals[pid]) productTotals[pid] = { units: 0, revenue: 0 };
        productTotals[pid].units += stats.units;
        productTotals[pid].revenue += stats.revenue;
      }
      byDateMap.set(todayISO, {
        grossSales: todayStats.grossSales,
        netSales: todayStats.netSales,
        orders: todayStats.ordersCount,
      });
    }

    const sortedDates = Array.from(byDateMap.keys()).sort();
    // If > 14 days, sample cleanly or show compact day labels
    const displayDates =
      sortedDates.length > 15 ? sortedDates.slice(-15) : sortedDates;

    revenueTrend = displayDates.map((iso) => {
      const point = byDateMap.get(iso)!;
      const dt = new Date(`${iso}T12:00:00`);
      const label = dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      });
      return {
        label,
        grossSales: Math.round(point.grossSales),
        netSales: Math.round(point.netSales),
        orders: point.orders,
      };
    });

    comparisonNote = `${sortedDates.length} day${sortedDates.length === 1 ? '' : 's'} aggregated`;
  }

  const avgOrderValue = totalOrders > 0 ? Math.round(grossSales / totalOrders) : 0;
  const grossMarginPct =
    netSales > 0 ? Math.round((grossProfit / netSales) * 1000) / 10 : 0;

  const totalChannelSales =
    byChannel['Dine-In'].sales +
    byChannel.Delivery.sales +
    byChannel.Takeaway.sales;

  const channelSplit: ChannelMetric[] = (
    ['Dine-In', 'Delivery', 'Takeaway'] as const
  ).map((channel) => {
    const entry = byChannel[channel];
    return {
      channel,
      sales: Math.round(entry.sales),
      orders: entry.orders,
      sharePct:
        totalChannelSales > 0
          ? Math.round((entry.sales / totalChannelSales) * 1000) / 10
          : 0,
    };
  });

  const productMap = new Map(products.map((p) => [p.id, p]));
  const totalTopRev = Object.values(productTotals).reduce(
    (sum, entry) => sum + entry.revenue,
    0,
  );

  const topProducts: TopProductMetric[] = Object.entries(productTotals)
    .map(([productId, stats]) => {
      const prod = productMap.get(productId);
      if (!prod) return null;
      return {
        productId,
        name: prod.name,
        category: prod.category,
        sku: prod.sku,
        unitsSold: stats.units,
        revenue: Math.round(stats.revenue),
        sharePct:
          totalTopRev > 0
            ? Math.round((stats.revenue / totalTopRev) * 1000) / 10
            : 0,
      };
    })
    .filter((item): item is TopProductMetric => item !== null)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  return {
    grossSales,
    netSales,
    totalOrders,
    avgOrderValue,
    grossProfit,
    grossMarginPct,
    lowStockCount,
    outOfStockCount,
    revenueTrend,
    channelSplit,
    topProducts,
    rangeLabel: getDateRangeLabel(dateFilter),
    comparisonNote,
  };
}
