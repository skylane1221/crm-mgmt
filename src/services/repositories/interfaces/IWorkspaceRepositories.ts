import type {
  ActivityEvent,
  Branch,
  Business,
  BusinessAnalyticsReport,
  Customer,
  CustomerSegment,
  DateFilterState,
  DiscountType,
  FeatureFlagKey,
  FeatureFlagRecord,
  GoodsReceivedNote,
  Ingredient,
  IngredientCategory,
  KitchenStatus,
  NotificationItem,
  Order,
  OrderStatusHistoryEntry,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  PosCartItem,
  Product,
  PurchaseOrder,
  Recipe,
  ScheduledJobRun,
  StockAdjustment,
  StockAdjustmentType,
  StockMovement,
  StockMovementType,
  StockStatus,
  StockUnit,
  Supplier,
  SupplierStatus,
  WebhookEventRecord,
  WebhookProvider,
} from '../../../types/domain';
import type {
  DashboardLayoutAst,
  DashboardLayoutScope,
  SavedDashboardLayout,
} from '../../../types/dashboard';
import type {
  BillingCycle,
  BusinessBillingSummary,
  BusinessSubscription,
  CreditWallet,
  CreditWalletTransaction,
  EntitlementEvaluation,
  EntitlementKey,
  PlanCode,
  SaasInvoice,
} from '../../../types/billing';
import type {
  PageQuery,
  PaginatedResult,
  ServiceResult,
} from './types';

export interface ProductUpsertInput {
  name: string;
  description: string;
  category: string;
  sku: string;
  price: number;
  costPrice: number;
  taxCategory: Product['taxCategory'];
  available: boolean;
  station: Product['station'];
  imageUrl?: string;
  imagePreset: Product['imagePreset'];
  variants: Product['variants'];
  addons: Product['addons'];
}

export interface ProductFilterQuery extends PageQuery {
  category?: string;
  availability?: 'all' | 'available' | 'unavailable';
}

export interface IngredientCreateInput {
  name: string;
  sku: string;
  category: IngredientCategory;
  quantity: number;
  unit: StockUnit;
  reorderThreshold: number;
  unitCost: number;
  branchId?: string;
}

export interface IngredientFilterQuery extends PageQuery {
  category?: string;
  status?: 'all' | StockStatus;
}

export interface StockAdjustmentInput {
  ingredientId: string;
  type: StockAdjustmentType;
  movementType?: StockMovementType;
  amount: number;
  reason: string;
}

export interface StockMovementFilterQuery extends PageQuery {
  movementType?: 'All' | StockMovementType;
}

export interface RecipeItemUpsertInput {
  ingredientId: string;
  quantity: number;
  unit: StockUnit;
  wastagePct: number;
}

export interface RecipeUpsertInput {
  productId: string;
  variantId?: string;
  yieldQty: number;
  notes?: string;
  items: RecipeItemUpsertInput[];
}

export interface OrderFilterQuery extends PageQuery {
  kitchenStatus?: 'All' | KitchenStatus;
  orderType?: 'All' | OrderType;
}

export interface OrderCreateInput {
  orderType: OrderType;
  channelLabel: string;
  tableOrRef?: string;
  customerName?: string;
  idempotencyKey?: string;
  paymentMethod?: PaymentMethod;
  paymentCollected?: boolean;
  discountType?: DiscountType;
  discountValue?: number;
  items: PosCartItem[];
}

export interface OrderRefundInput {
  orderId: string;
  amount: number;
  reason: string;
}

export interface IMenuRepository {
  listProducts(
    businessId: string,
    query?: ProductFilterQuery,
  ): Promise<ServiceResult<PaginatedResult<Product>>>;
  createProduct(
    businessId: string,
    branchId: string,
    actorName: string,
    input: ProductUpsertInput,
  ): Promise<ServiceResult<Product>>;
  updateProduct(
    businessId: string,
    branchId: string,
    actorName: string,
    productId: string,
    input: ProductUpsertInput,
  ): Promise<ServiceResult<Product>>;
  toggleAvailability(
    businessId: string,
    branchId: string,
    actorName: string,
    productId: string,
  ): Promise<ServiceResult<Product>>;
}

export interface IInventoryRepository {
  listIngredients(
    businessId: string,
    branchIds: string[],
    query?: IngredientFilterQuery,
  ): Promise<ServiceResult<PaginatedResult<Ingredient>>>;
  listAdjustments(
    businessId: string,
    branchIds: string[],
    limit?: number,
  ): Promise<ServiceResult<StockAdjustment[]>>;
  listMovements(
    businessId: string,
    branchIds: string[],
    query?: StockMovementFilterQuery,
  ): Promise<ServiceResult<PaginatedResult<StockMovement>>>;
  listRecipes(businessId: string): Promise<ServiceResult<Recipe[]>>;
  upsertRecipe(
    businessId: string,
    branchId: string,
    actorName: string,
    input: RecipeUpsertInput,
  ): Promise<ServiceResult<Recipe>>;
  deleteRecipe(
    businessId: string,
    branchId: string,
    actorName: string,
    recipeId: string,
  ): Promise<ServiceResult<{ id: string }>>;
  updateBusinessStockPolicy(
    businessId: string,
    allowNegativeStock: boolean,
  ): Promise<ServiceResult<Business>>;
  addIngredient(
    businessId: string,
    defaultBranchId: string,
    actorName: string,
    input: IngredientCreateInput,
  ): Promise<ServiceResult<Ingredient>>;
  adjustStock(
    businessId: string,
    actorName: string,
    input: StockAdjustmentInput,
  ): Promise<ServiceResult<{ ingredient: Ingredient; adjustment: StockAdjustment }>>;
}

export interface IOrderRepository {
  listOrders(
    businessId: string,
    branchIds: string[],
    query?: OrderFilterQuery,
  ): Promise<ServiceResult<PaginatedResult<Order>>>;
  getOrderById(orderId: string): Promise<ServiceResult<Order>>;
  placeOrder(
    businessId: string,
    branchId: string,
    actorName: string,
    input: OrderCreateInput,
  ): Promise<ServiceResult<Order>>;
  updateKitchenStatus(
    orderId: string,
    status: KitchenStatus,
    actorName: string,
    reason?: string,
  ): Promise<ServiceResult<Order>>;
  updateOrderItemKitchenStatus(
    orderId: string,
    orderItemId: string,
    status: KitchenStatus,
    actorName: string,
  ): Promise<ServiceResult<Order>>;
  cancelOrder(
    orderId: string,
    actorName: string,
    reason: string,
  ): Promise<ServiceResult<Order>>;
  refundOrder(
    actorName: string,
    input: OrderRefundInput,
  ): Promise<ServiceResult<Order>>;
  settlePayment(
    orderId: string,
    paymentMethod: PaymentMethod,
    actorName: string,
    providerRef?: string,
  ): Promise<ServiceResult<Order>>;
  getOrderStatusHistory(
    orderId: string,
  ): Promise<ServiceResult<OrderStatusHistoryEntry[]>>;
  updatePaymentStatus(
    orderId: string,
    status: PaymentStatus,
  ): Promise<ServiceResult<Order>>;
}

export interface IActivityRepository {
  listActivities(
    businessId: string,
    branchIds: string[],
    limit?: number,
  ): Promise<ServiceResult<ActivityEvent[]>>;
}

export interface SupplierUpsertInput {
  id?: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  status: SupplierStatus;
  items: Array<{
    ingredientId: string;
    contractedUnitCost: number;
    leadTimeDays: number;
    supplierSku?: string;
  }>;
}

export interface PurchaseOrderCreateInput {
  branchId: string;
  supplierId: string;
  expectedDate?: string;
  taxAmount: number;
  items: Array<{
    ingredientId: string;
    orderedQty: number;
    unitCost: number;
  }>;
}

export interface GrnReceiveInput {
  purchaseOrderId: string;
  supplierInvoiceRef?: string;
  notes?: string;
  receipts: Array<{
    poItemId: string;
    receivedQty: number;
  }>;
}

export interface CustomerUpsertInput {
  id?: string;
  fullName: string;
  phone?: string;
  email?: string;
  segment: CustomerSegment;
  marketingOptIn: boolean;
  notes?: string;
}

export interface LoyaltyAdjustInput {
  customerId: string;
  pointsDelta: number;
  reason: string;
}

export interface IProcurementRepository {
  listSuppliers(businessId: string): Promise<ServiceResult<Supplier[]>>;
  upsertSupplier(
    businessId: string,
    branchId: string,
    actorName: string,
    input: SupplierUpsertInput,
  ): Promise<ServiceResult<Supplier>>;
  listPurchaseOrders(
    businessId: string,
    branchIds: string[],
  ): Promise<ServiceResult<PurchaseOrder[]>>;
  listGrns(
    businessId: string,
    branchIds: string[],
  ): Promise<ServiceResult<GoodsReceivedNote[]>>;
  createPurchaseOrder(
    businessId: string,
    actorName: string,
    input: PurchaseOrderCreateInput,
  ): Promise<ServiceResult<PurchaseOrder>>;
  receiveGrn(
    businessId: string,
    actorName: string,
    input: GrnReceiveInput,
  ): Promise<ServiceResult<GoodsReceivedNote>>;
  cancelPurchaseOrder(
    businessId: string,
    actorName: string,
    purchaseOrderId: string,
  ): Promise<ServiceResult<PurchaseOrder>>;
}

export interface ICrmRepository {
  listCustomers(businessId: string): Promise<ServiceResult<Customer[]>>;
  upsertCustomer(
    businessId: string,
    branchId: string,
    actorName: string,
    input: CustomerUpsertInput,
  ): Promise<ServiceResult<Customer>>;
  adjustLoyaltyPoints(
    businessId: string,
    branchId: string,
    actorName: string,
    input: LoyaltyAdjustInput,
  ): Promise<ServiceResult<Customer>>;
  anonymizeCustomer(
    businessId: string,
    branchId: string,
    actorName: string,
    customerId: string,
    reason?: string,
  ): Promise<ServiceResult<{ id: string }>>;
}

export interface IAnalyticsRepository {
  getAnalyticsReport(params: {
    businessId: string;
    branchIds: string[];
    branches: Branch[];
    dateFilter: DateFilterState;
  }): Promise<ServiceResult<BusinessAnalyticsReport>>;
}

export interface DemoWebhookVerifyInput {
  provider: WebhookProvider;
  externalEventId: string;
  eventType: string;
  rawBody: string;
  providedSignature: string;
  signingSecret: string;
}

export interface IOpsRepository {
  listWebhookEvents(
    businessId: string,
    provider?: WebhookProvider | 'all',
  ): Promise<ServiceResult<WebhookEventRecord[]>>;
  verifyAndRecordWebhook(
    businessId: string,
    actorName: string,
    input: DemoWebhookVerifyInput,
  ): Promise<ServiceResult<WebhookEventRecord>>;
  retryWebhookEvent(
    businessId: string,
    actorName: string,
    eventId: string,
  ): Promise<ServiceResult<WebhookEventRecord>>;
  listJobRuns(businessId: string): Promise<ServiceResult<ScheduledJobRun[]>>;
  runOperationalDigest(
    businessId: string,
    actorName: string,
    triggerType?: 'manual' | 'scheduled',
  ): Promise<ServiceResult<ScheduledJobRun>>;
  listFeatureFlags(businessId: string): Promise<ServiceResult<FeatureFlagRecord[]>>;
  setFeatureFlag(
    businessId: string,
    actorName: string,
    flagKey: FeatureFlagKey,
    enabled: boolean,
  ): Promise<ServiceResult<FeatureFlagRecord>>;
  listPersistentNotifications(
    businessId: string,
    branchIds: string[],
  ): Promise<ServiceResult<NotificationItem[]>>;
  markPersistentNotificationsRead(
    businessId: string,
    notificationIds?: string[],
  ): Promise<ServiceResult<{ updatedCount: number }>>;
  getBackendHealthStatus(
    businessId: string,
  ): Promise<
    ServiceResult<{
      databaseHealthy: boolean;
      latencyMs: number;
      unreadNotifications: number;
    }>
  >;
}

export interface DashboardLayoutSaveInput {
  scope: DashboardLayoutScope;
  name: string;
  layout: DashboardLayoutAst;
}

export interface IDashboardLayoutRepository {
  listLayouts(
    businessId: string,
    userId: string,
  ): Promise<ServiceResult<SavedDashboardLayout[]>>;
  saveLayout(
    businessId: string,
    userId: string,
    actorName: string,
    input: DashboardLayoutSaveInput,
  ): Promise<ServiceResult<SavedDashboardLayout>>;
  resetLayout(
    businessId: string,
    userId: string,
    scope: DashboardLayoutScope,
  ): Promise<ServiceResult<{ reset: boolean }>>;
}

export interface SubscriptionPlanChangeInput {
  planCode: PlanCode;
  billingCycle: BillingCycle;
  billableBranches?: number;
  billableSeats?: number;
  externalProvider?: 'manual_sandbox' | 'lago';
}

export interface WalletTopUpInput {
  credits: number;
  reason: string;
}

export interface IBillingRepository {
  getBillingSummary(
    businessId: string,
    branchCount: number,
    seatCount: number,
  ): Promise<ServiceResult<BusinessBillingSummary>>;
  checkEntitlement(
    businessId: string,
    featureKey: EntitlementKey,
    branchCount: number,
    seatCount: number,
  ): Promise<ServiceResult<EntitlementEvaluation>>;
  changePlan(
    businessId: string,
    actorName: string,
    branchCount: number,
    seatCount: number,
    input: SubscriptionPlanChangeInput,
  ): Promise<
    ServiceResult<{
      subscription: BusinessSubscription;
      invoice: SaasInvoice;
      wallet: CreditWallet | null;
    }>
  >;
  topUpWallet(
    businessId: string,
    actorName: string,
    input: WalletTopUpInput,
  ): Promise<
    ServiceResult<{
      wallet: CreditWallet;
      transaction: CreditWalletTransaction;
    }>
  >;
}

export interface IWorkspaceRepositories {
  mode: 'demo' | 'supabase';
  menu: IMenuRepository;
  inventory: IInventoryRepository;
  orders: IOrderRepository;
  procurement: IProcurementRepository;
  crm: ICrmRepository;
  analytics: IAnalyticsRepository;
  ops: IOpsRepository;
  dashboards: IDashboardLayoutRepository;
  billing: IBillingRepository;
  activities: IActivityRepository;
}
