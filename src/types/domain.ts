export type BusinessType =
  | 'Cafe & Bakery'
  | 'Multi-Outlet Restaurant'
  | 'QSR & Cloud Kitchen';

export interface Business {
  id: string;
  name: string;
  legalName: string;
  gstin: string;
  type: BusinessType;
}

export interface Branch {
  id: string;
  businessId: string;
  name: string;
  code: string;
  city: string;
  state: string;
  isPrimary?: boolean;
}

export type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

export interface DateFilterState {
  preset: DatePreset;
  customStart: string;
  customEnd: string;
}

export type TaxCategory = 'GST_5' | 'GST_12' | 'GST_18' | 'EXEMPT';

export type KitchenStation =
  | 'Hot Bar'
  | 'Cold Bar'
  | 'Grill & Bakery'
  | 'Pizza Oven';

export type ProductImagePreset =
  | 'coffee'
  | 'cold-drink'
  | 'sandwich'
  | 'pizza'
  | 'bakery'
  | 'bowl';

export interface ProductVariant {
  id: string;
  name: string;
  priceDelta: number;
}

export interface ProductAddon {
  id: string;
  name: string;
  price: number;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  description: string;
  category: string;
  sku: string;
  price: number;
  costPrice: number;
  taxCategory: TaxCategory;
  available: boolean;
  station: KitchenStation;
  imageUrl?: string;
  imagePreset: ProductImagePreset;
  variants: ProductVariant[];
  addons: ProductAddon[];
  updatedAt: string;
}

export type StockUnit = 'kg' | 'g' | 'L' | 'ml' | 'pcs' | 'packs';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type IngredientCategory =
  | 'Dairy'
  | 'Coffee & Tea'
  | 'Bakery & Grains'
  | 'Produce & Herbs'
  | 'Cheese & Sauces'
  | 'Packaging';

export interface Ingredient {
  id: string;
  branchId: string;
  name: string;
  sku: string;
  category: IngredientCategory;
  quantity: number;
  unit: StockUnit;
  reorderThreshold: number;
  unitCost: number;
  lastRestockedAt: string;
}

export type StockAdjustmentType = 'add' | 'deduct' | 'set';

export interface StockAdjustment {
  id: string;
  branchId: string;
  ingredientId: string;
  ingredientName: string;
  type: StockAdjustmentType;
  previousQty: number;
  deltaQty: number;
  newQty: number;
  unit: StockUnit;
  reason: string;
  actor: string;
  timestamp: string;
}

export type OrderType = 'Dine-In' | 'Takeaway' | 'Delivery';

export type PaymentStatus = 'Paid' | 'Pending' | 'Refunded';

export type KitchenStatus =
  | 'New'
  | 'Preparing'
  | 'Ready'
  | 'Completed'
  | 'Cancelled';

export interface OrderItemAddon {
  name: string;
  price: number;
}

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  station: KitchenStation;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  variantName?: string;
  variantDelta?: number;
  addons: OrderItemAddon[];
  specialInstructions?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  businessId: string;
  branchId: string;
  createdAt: string;
  orderType: OrderType;
  channelLabel: string;
  tableOrRef?: string;
  customerName?: string;
  items: OrderItem[];
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  kitchenStatus: KitchenStatus;
}

export interface ActivityEvent {
  id: string;
  businessId: string;
  branchId: string;
  timestamp: string;
  category: 'order' | 'kitchen' | 'menu' | 'inventory';
  title: string;
  detail: string;
  actor: string;
}

export interface HistoricalDaySummary {
  date: string; // YYYY-MM-DD
  branchId: string;
  grossSales: number;
  netSales: number;
  ordersCount: number;
  grossProfit: number;
  byChannel: Record<OrderType, { sales: number; orders: number }>;
  topProductSales: Record<string, { units: number; revenue: number }>;
}

export interface PosCartItem {
  cartKey: string;
  productId: string;
  productName: string;
  sku: string;
  station: KitchenStation;
  basePrice: number;
  taxRate: number;
  quantity: number;
  variantId?: string;
  variantName?: string;
  variantDelta: number;
  addons: ProductAddon[];
  specialInstructions?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  severity: 'warning' | 'danger' | 'info';
  timestamp: string;
  linkTo: string;
}
