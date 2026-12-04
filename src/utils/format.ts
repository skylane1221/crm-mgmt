import type {
  Ingredient,
  OrderItem,
  PosCartItem,
  StockStatus,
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

export function computeCartTotals(items: PosCartItem[]): {
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  itemCount: number;
} {
  let subtotal = 0;
  let taxAmount = 0;
  let itemCount = 0;

  for (const item of items) {
    const unitTotal = computeCartItemUnitTotal(item);
    const lineSubtotal = unitTotal * item.quantity;
    subtotal += lineSubtotal;
    taxAmount += lineSubtotal * item.taxRate;
    itemCount += item.quantity;
  }

  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const roundedTax = Math.round(taxAmount * 100) / 100;
  const roundedTotal = Math.round((roundedSubtotal + roundedTax) * 100) / 100;

  return {
    subtotal: roundedSubtotal,
    taxAmount: roundedTax,
    totalAmount: roundedTotal,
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
