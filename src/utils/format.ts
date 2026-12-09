import type {
  DiscountType,
  Ingredient,
  OrderItem,
  PosCartItem,
  Recipe,
  StockMovementType,
  StockStatus,
  StockUnit,
  TaxCategory,
} from '../types/domain';

export const TAX_CATEGORY_META: Record<
  TaxCategory,
  { label: string; shortLabel: string; rate: number }
> = {
  GST_5: { label: 'GST 5% (Restaurant Service)', shortLabel: 'GST 5%', rate: 0.05 },
  GST_12: { label: 'GST 12% (Bakery / Packaged)', shortLabel: 'GST 12%', rate: 0.12 },
  GST_18: { label: 'GST 18% (Aerated / Specialty)', shortLabel: 'GST 18%', rate: 0.18 },
  EXEMPT: { label: 'GST 0% (Exempt)', shortLabel: '0% Exempt', rate: 0 },
};

export function getTaxRate(category: TaxCategory): number {
  return TAX_CATEGORY_META[category]?.rate ?? 0.05;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrPreciseFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(amount: number, showDecimals = false): string {
  if (!Number.isFinite(amount)) return '₹0';
  return showDecimals
    ? inrPreciseFormatter.format(amount)
    : inrFormatter.format(Math.round(amount));
}

export function formatCompactINR(amount: number): string {
  if (!Number.isFinite(amount)) return '₹0';
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  }
  if (abs >= 1000) {
    return `${sign}₹${(abs / 1000).toFixed(1)}k`;
  }
  return formatINR(amount);
}

export function formatTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDateTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  return `${diffDays}d ago`;
}

export function formatElapsedTimer(iso: string, nowMs = Date.now()): {
  formatted: string;
  minutes: number;
} {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return { formatted: `${mm}:${ss}`, minutes: mins };
}

export function getIngredientStatus(
  ingredient: Pick<Ingredient, 'quantity' | 'reorderThreshold'>,
): StockStatus {
  if (ingredient.quantity <= 0) return 'out_of_stock';
  if (ingredient.quantity <= ingredient.reorderThreshold) return 'low_stock';
  return 'in_stock';
}

export function formatQuantity(qty: number, unit: string): string {
  const formatted = Number.isInteger(qty) ? String(qty) : qty.toFixed(2).replace(/\.?0+$/, '');
  return `${formatted} ${unit}`;
}

export function computeCartItemUnitTotal(item: Pick<PosCartItem, 'basePrice' | 'variantDelta' | 'addons'>): number {
  const addonsTotal = item.addons.reduce((sum, addon) => sum + addon.price, 0);
  return item.basePrice + item.variantDelta + addonsTotal;
}

export function computeCartTotals(
  items: PosCartItem[],
  discount?: { type: DiscountType; value: number },
): {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  itemCount: number;
} {
  let subtotal = 0;
  let itemCount = 0;

  const lineSubtotals = items.map((item) => {
    const unitTotal = computeCartItemUnitTotal(item);
    const lineSubtotal = Math.round(unitTotal * item.quantity * 100) / 100;
    subtotal = Math.round((subtotal + lineSubtotal) * 100) / 100;
    itemCount += item.quantity;
    return { lineSubtotal, taxRate: item.taxRate };
  });

  const rawDiscountVal = Math.max(0, discount?.value ?? 0);
  let discountAmount = 0;
  if (discount?.type === 'flat') {
    discountAmount = Math.round(Math.min(subtotal, rawDiscountVal) * 100) / 100;
  } else if (discount?.type === 'percent') {
    discountAmount =
      Math.round((subtotal * Math.min(100, rawDiscountVal) / 100) * 100) / 100;
  }

  const taxableRatio =
    subtotal > 0 ? Math.max(0, (subtotal - discountAmount) / subtotal) : 1;

  let taxAmount = 0;
  for (const line of lineSubtotals) {
    const itemTax = Math.round(line.lineSubtotal * taxableRatio * line.taxRate * 100) / 100;
    taxAmount = Math.round((taxAmount + itemTax) * 100) / 100;
  }

  const totalAmount =
    Math.round((Math.max(0, subtotal - discountAmount) + taxAmount) * 100) / 100;

  return {
    subtotal,
    discountAmount,
    taxAmount,
    totalAmount,
    itemCount,
  };
}

export function computeOrderItemTotal(item: OrderItem): number {
  const addonsTotal = item.addons.reduce((sum, a) => sum + a.price, 0);
  return (item.unitPrice + (item.variantDelta ?? 0) + addonsTotal) * item.quantity;
}

export function toLocalISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftLocalDate(daysOffset: number, baseDate = new Date()): string {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + daysOffset);
  return toLocalISODate(d);
}

export const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  purchase_received: 'Purchase Received',
  sale_consumption: 'Sale Consumption',
  manual_adjustment: 'Manual Adjustment',
  waste: 'Waste / Spoilage',
  transfer: 'Branch Transfer',
  return: 'Supplier Return',
  stock_correction: 'Stock Correction',
};

export function areStockUnitsCompatible(from: StockUnit, to: StockUnit): boolean {
  if (from === to) return true;
  if ((from === 'g' && to === 'kg') || (from === 'kg' && to === 'g')) return true;
  if ((from === 'ml' && to === 'L') || (from === 'L' && to === 'ml')) return true;
  return false;
}

export function convertStockUnit(
  qty: number,
  from: StockUnit,
  to: StockUnit,
): number {
  if (!Number.isFinite(qty)) return 0;
  if (from === to) return qty;
  if (from === 'g' && to === 'kg') return qty / 1000;
  if (from === 'kg' && to === 'g') return qty * 1000;
  if (from === 'ml' && to === 'L') return qty / 1000;
  if (from === 'L' && to === 'ml') return qty * 1000;
  throw new Error(`Incompatible stock units: cannot convert ${from} to ${to}.`);
}

export function calculateRecipeCost(
  recipe: Pick<Recipe, 'yieldQty' | 'items'>,
  ingredients: Ingredient[],
): {
  totalBatchCost: number;
  costPerUnit: number;
  missingIngredients: number;
} {
  let totalBatchCost = 0;
  let missingIngredients = 0;

  for (const item of recipe.items) {
    const matched = ingredients.find(
      (i) =>
        i.ingredientId === item.ingredientId ||
        i.id === item.ingredientId ||
        i.sku === item.ingredientSku,
    );
    if (!matched || !areStockUnitsCompatible(item.unit, matched.unit)) {
      missingIngredients += 1;
      continue;
    }

    const effectiveQty = item.quantity * (1 + Math.max(0, item.wastagePct) / 100);
    const inStockUnits = convertStockUnit(effectiveQty, item.unit, matched.unit);
    totalBatchCost += inStockUnits * matched.unitCost;
  }

  const roundedBatch = Math.round(totalBatchCost * 100) / 100;
  const safeYield = recipe.yieldQty > 0 ? recipe.yieldQty : 1;
  const costPerUnit = Math.round((roundedBatch / safeYield) * 100) / 100;

  return {
    totalBatchCost: roundedBatch,
    costPerUnit,
    missingIngredients,
  };
}
