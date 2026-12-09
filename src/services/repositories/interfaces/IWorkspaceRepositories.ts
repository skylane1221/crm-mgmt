import type {
  ActivityEvent,
  Business,
  DiscountType,
  Ingredient,
  IngredientCategory,
  KitchenStatus,
  Order,
  OrderStatusHistoryEntry,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  PosCartItem,
  Product,
  Recipe,
  StockAdjustment,
  StockAdjustmentType,
  StockMovement,
  StockMovementType,
  StockStatus,
  StockUnit,
} from '../../../types/domain';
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

export interface IWorkspaceRepositories {
  mode: 'demo' | 'supabase';
  menu: IMenuRepository;
  inventory: IInventoryRepository;
  orders: IOrderRepository;
  activities: IActivityRepository;
}
