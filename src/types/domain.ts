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
  negativeStockAllowed?: boolean;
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
  ingredientId?: string;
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

export type StockMovementType =
  | 'purchase_received'
  | 'sale_consumption'
  | 'manual_adjustment'
  | 'waste'
  | 'transfer'
  | 'return'
  | 'stock_correction';

export interface StockAdjustment {
  id: string;
  branchId: string;
  ingredientId: string;
  ingredientName: string;
  type: StockAdjustmentType;
  movementType?: StockMovementType;
  previousQty: number;
  deltaQty: number;
  newQty: number;
  unit: StockUnit;
  reason: string;
  actor: string;
  timestamp: string;
}

export interface StockMovement {
  id: string;
  businessId: string;
  branchId: string;
  ingredientId: string;
  ingredientName: string;
  sku: string;
  movementType: StockMovementType;
  quantityDelta: number;
  unit: StockUnit;
  balanceAfter: number;
  referenceType?: string;
  referenceId?: string;
  notes?: string;
  actor: string;
  timestamp: string;
}

export interface RecipeItem {
  id: string;
  ingredientId: string;
  ingredientName: string;
  ingredientSku: string;
  quantity: number;
  unit: StockUnit;
  wastagePct: number;
}

export interface Recipe {
  id: string;
  businessId: string;
  productId: string;
  productName: string;
  productSku: string;
  variantId?: string;
  variantName?: string;
  yieldQty: number;
  notes?: string;
  items: RecipeItem[];
  updatedAt: string;
}

export type OrderType = 'Dine-In' | 'Takeaway' | 'Delivery';

export type OrderLifecycleStatus =
  | 'open'
  | 'confirmed'
  | 'fulfilled'
  | 'cancelled';

export type FulfillmentStatus =
  | 'pending'
  | 'in_prep'
  | 'ready'
  | 'served'
  | 'cancelled';

export type PaymentStatus =
  | 'Paid'
  | 'Pending'
  | 'Partially_Paid'
  | 'Refunded'
  | 'Failed';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'aggregator' | 'demo';

export type DiscountType = 'none' | 'flat' | 'percent';

export type KitchenStatus =
  | 'New'
  | 'Preparing'
  | 'Ready'
  | 'Completed'
  | 'Cancelled';

export interface OrderStatusHistoryEntry {
  id: string;
  domain: 'order' | 'kitchen' | 'payment' | 'fulfillment';
  fromStatus?: string;
  toStatus: string;
  reason?: string;
  actorName?: string;
  timestamp: string;
}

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
  itemKitchenStatus?: KitchenStatus;
}

export interface Order {
  id: string;
  orderNumber: string;
  businessId: string;
  branchId: string;
  createdAt: string;
  updatedAt?: string;
  orderType: OrderType;
  channelLabel: string;
  tableOrRef?: string;
  customerName?: string;
  items: OrderItem[];
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  totalAmount: number;
  orderStatus?: OrderLifecycleStatus;
  fulfillmentStatus?: FulfillmentStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  kitchenStatus: KitchenStatus;
  idempotencyKey?: string;
  refundedAmount?: number;
  statusHistory?: OrderStatusHistoryEntry[];
}

export interface ActivityEvent {
  id: string;
  businessId: string;
  branchId: string;
  timestamp: string;
  category: 'order' | 'kitchen' | 'menu' | 'inventory' | 'billing';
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
  isRead?: boolean;
  source?: 'realtime_alert' | 'persistent_digest';
}

export type SupplierStatus = 'active' | 'inactive';

export interface SupplierItemMapping {
  ingredientId: string;
  ingredientName: string;
  ingredientSku: string;
  unit: StockUnit;
  contractedUnitCost: number;
  leadTimeDays: number;
  supplierSku?: string;
}

export interface Supplier {
  id: string;
  businessId: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  status: SupplierStatus;
  items: SupplierItemMapping[];
  updatedAt: string;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'submitted'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderItem {
  id: string;
  ingredientId: string;
  ingredientName: string;
  ingredientSku: string;
  unit: StockUnit;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
  lineTotal: number;
}

export interface PurchaseOrder {
  id: string;
  businessId: string;
  branchId: string;
  supplierId: string;
  supplierName: string;
  poNumber: string;
  status: PurchaseOrderStatus;
  expectedDate?: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  items: PurchaseOrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface GoodsReceivedNote {
  id: string;
  businessId: string;
  branchId: string;
  purchaseOrderId: string;
  poNumber: string;
  supplierName: string;
  grnNumber: string;
  supplierInvoiceRef?: string;
  notes?: string;
  receivedBy: string;
  receivedAt: string;
}

export type CustomerSegment = 'vip' | 'regular' | 'new' | 'at_risk';

export type LoyaltyTier = 'bronze' | 'silver' | 'gold';

export interface LoyaltyTransaction {
  id: string;
  pointsDelta: number;
  reason: string;
  orderId?: string;
  timestamp: string;
}

export interface CustomerVisit {
  id: string;
  branchId: string;
  orderId?: string;
  spendAmount: number;
  visitedAt: string;
}

export interface Customer {
  id: string;
  businessId: string;
  fullName: string;
  phone?: string;
  email?: string;
  segment: CustomerSegment;
  marketingOptIn: boolean;
  consentUpdatedAt?: string;
  notes?: string;
  pointsBalance: number;
  loyaltyTier: LoyaltyTier;
  visitsCount: number;
  lifetimeSpend: number;
  visits?: CustomerVisit[];
  loyaltyHistory?: LoyaltyTransaction[];
  createdAt: string;
  updatedAt: string;
}

export interface AnalyticsReportSummary {
  grossSales: number;
  netSales: number;
  taxes: number;
  discounts: number;
  refunds: number;
  totalOrders: number;
  cancelledOrders: number;
  avgOrderValue: number;
  cogsEstimate: number;
  grossProfit: number;
  foodCostPct: number;
  inventoryValuation: number;
  stockWastageValue: number;
}

export interface BranchPerformanceRow {
  branchId: string;
  branchName: string;
  branchCode: string;
  ordersCount: number;
  grossSales: number;
  netSales: number;
}

export interface ChannelPerformanceRow {
  orderType: OrderType;
  ordersCount: number;
  grossSales: number;
  sharePct: number;
}

export interface ProductPerformanceRow {
  productId: string;
  productName: string;
  sku: string;
  categoryName: string;
  unitsSold: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  foodCostPct: number;
}

export interface CategoryPerformanceRow {
  categoryName: string;
  unitsSold: number;
  revenue: number;
  sharePct: number;
}

export interface DailyTrendRow {
  date: string;
  grossSales: number;
  netSales: number;
  ordersCount: number;
}

export interface BusinessAnalyticsReport {
  source: 'supabase_rpc' | 'demo_computed';
  rangeLabel: string;
  startIso: string;
  endIso: string;
  summary: AnalyticsReportSummary;
  byBranch: BranchPerformanceRow[];
  byChannel: ChannelPerformanceRow[];
  byProduct: ProductPerformanceRow[];
  byCategory: CategoryPerformanceRow[];
  dailyTrend: DailyTrendRow[];
}

export type WebhookProvider = 'razorpay' | 'stripe' | 'swiggy' | 'zomato' | 'lago';

export type WebhookEventStatus = 'received' | 'processed' | 'retrying' | 'failed';

export interface WebhookEventRecord {
  id: string;
  provider: WebhookProvider;
  externalEventId: string;
  eventType: string;
  businessId: string;
  signatureValid: boolean;
  status: WebhookEventStatus;
  attempts: number;
  correlationId?: string;
  errorMessage?: string;
  receivedAt: string;
  processedAt?: string;
  nextRetryAt?: string;
}

export type ScheduledJobKey =
  | 'daily_sales_summary'
  | 'low_stock_digest'
  | 'payment_reconciliation'
  | 'webhook_retry_sweep';

export interface ScheduledJobRun {
  id: string;
  businessId: string;
  jobKey: ScheduledJobKey;
  status: 'queued' | 'running' | 'completed' | 'failed';
  triggerType: 'scheduled' | 'manual';
  summary: Record<string, string | number>;
  errorMessage?: string;
  startedAt: string;
  completedAt?: string;
}

export type FeatureFlagKey =
  | 'ai_assistant'
  | 'advanced_analytics'
  | 'loyalty_program'
  | 'multi_branch_reporting'
  | 'custom_dashboards';

export interface FeatureFlagRecord {
  key: FeatureFlagKey;
  label: string;
  description: string;
  businessId: string;
  enabled: boolean;
  updatedAt: string;
}

export type HealthCheckStatus = 'healthy' | 'degraded' | 'offline' | 'demo_mode';

export interface SystemHealthCheckItem {
  id: string;
  label: string;
  status: HealthCheckStatus;
  detail: string;
  latencyMs?: number;
}

export interface SystemHealthReport {
  overallStatus: 'healthy' | 'degraded' | 'demo_mode';
  checkedAt: string;
  unreadNotifications: number;
  failedWebhooks: number;
  processedWebhooks: number;
  checks: SystemHealthCheckItem[];
}
