import { demoRepository } from '../../demoRepository';
import { computeAnalyticsReportFromState } from '../../analytics/analyticsReportService';
import {
  billingPlanChangeSchema,
  calculateSubscriptionEstimate,
  evaluateBusinessEntitlement,
  SAAS_ENTITLEMENT_MATRIX,
  SAAS_PLAN_CATALOG,
  walletTopUpSchema,
} from '../../billing/entitlementService';
import { validateDashboardLayoutAst } from '../../dashboards/dashboardLayoutService';
import { resolveBusinessFeatureFlags } from '../../featureFlags/featureFlagService';
import { logger } from '../../observability/logger';
import { verifyIncomingWebhook } from '../../webhooks/webhookProcessor';
import {
  cancelOrderSchema,
  customerUpsertSchema,
  grnReceiveSchema,
  ingredientInputSchema,
  loyaltyAdjustSchema,
  placeOrderSchema,
  productInputSchema,
  purchaseOrderCreateSchema,
  recipeUpsertSchema,
  refundOrderSchema,
  settleOrderPaymentSchema,
  stockAdjustmentSchema,
  supplierUpsertSchema,
  updateOrderItemKitchenStatusSchema,
} from '../../validation/schemas';
import type {
  ActivityEvent,
  Business,
  BusinessAnalyticsReport,
  Customer,
  FeatureFlagKey,
  FeatureFlagRecord,
  FulfillmentStatus,
  GoodsReceivedNote,
  Ingredient,
  KitchenStatus,
  LoyaltyTier,
  NotificationItem,
  Order,
  OrderLifecycleStatus,
  OrderStatusHistoryEntry,
  PaymentMethod,
  PaymentStatus,
  Product,
  PurchaseOrder,
  Recipe,
  ScheduledJobRun,
  StockAdjustment,
  StockMovement,
  Supplier,
  WebhookEventRecord,
  WebhookProvider,
} from '../../../types/domain';
import type {
  DashboardLayoutScope,
  SavedDashboardLayout,
} from '../../../types/dashboard';
import type {
  BusinessBillingSummary,
  BusinessSubscription,
  CreditWallet,
  CreditWalletTransaction,
  EntitlementEvaluation,
  EntitlementKey,
  SaasInvoice,
} from '../../../types/billing';
import {
  areStockUnitsCompatible,
  computeCartTotals,
  convertStockUnit,
  formatQuantity,
  getIngredientStatus,
  getTaxRate,
} from '../../../utils/format';
import {
  errResult,
  okResult,
  type PaginatedResult,
  type ServiceResult,
} from '../interfaces/types';
import type {
  CustomerUpsertInput,
  DashboardLayoutSaveInput,
  DemoWebhookVerifyInput,
  GrnReceiveInput,
  IngredientCreateInput,
  IngredientFilterQuery,
  IWorkspaceRepositories,
  LoyaltyAdjustInput,
  OrderCreateInput,
  OrderFilterQuery,
  OrderRefundInput,
  ProductFilterQuery,
  ProductUpsertInput,
  PurchaseOrderCreateInput,
  RecipeUpsertInput,
  StockAdjustmentInput,
  StockMovementFilterQuery,
  SubscriptionPlanChangeInput,
  SupplierUpsertInput,
  WalletTopUpInput,
} from '../interfaces/IWorkspaceRepositories';

function paginateItems<T>(
  items: T[],
  page = 1,
  pageSize = 50,
): PaginatedResult<T> {
  const safeSize = Math.max(1, Math.min(200, pageSize));
  const safePage = Math.max(1, page);
  const start = (safePage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    totalCount: items.length,
    page: safePage,
    pageSize: safeSize,
  };
}

export const demoWorkspaceRepositories: IWorkspaceRepositories = {
  mode: 'demo',

  menu: {
    async listProducts(
      businessId: string,
      query: ProductFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<Product>>> {
      const snap = demoRepository.loadSnapshot();
      const q = (query.search ?? '').trim().toLowerCase();

      const filtered = snap.products.filter((p) => {
        if (p.businessId !== businessId) return false;
        if (query.category && query.category !== 'All' && p.category !== query.category) {
          return false;
        }
        if (query.availability === 'available' && !p.available) return false;
        if (query.availability === 'unavailable' && p.available) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      });

      return okResult(paginateItems(filtered, query.page, query.pageSize));
    },

    async createProduct(
      businessId: string,
      branchId: string,
      actorName: string,
      rawInput: ProductUpsertInput,
    ): Promise<ServiceResult<Product>> {
      const parsed = productInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid product input.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const duplicateSku = snap.products.some(
        (p) => p.businessId === businessId && p.sku === parsed.data.sku,
      );
      if (duplicateSku) {
        return errResult(
          'CONFLICT',
          `SKU ${parsed.data.sku} already exists in this catalog.`,
        );
      }

      const now = new Date().toISOString();
      const newProduct: Product = {
        ...parsed.data,
        id: `prod-${Date.now()}`,
        businessId,
        updatedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'menu',
        title: `Menu item added: ${newProduct.name}`,
        detail: `${newProduct.category} · SKU ${newProduct.sku} · ₹${newProduct.price}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        products: [newProduct, ...snap.products],
        activities: [activity, ...snap.activities],
      });

      return okResult(newProduct);
    },

    async updateProduct(
      businessId: string,
      branchId: string,
      actorName: string,
      productId: string,
      rawInput: ProductUpsertInput,
    ): Promise<ServiceResult<Product>> {
      const parsed = productInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid product input.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const existing = snap.products.find(
        (p) => p.id === productId && p.businessId === businessId,
      );
      if (!existing) {
        return errResult('NOT_FOUND', 'Menu product was not found.');
      }

      const duplicateSku = snap.products.some(
        (p) =>
          p.businessId === businessId &&
          p.id !== productId &&
          p.sku === parsed.data.sku,
      );
      if (duplicateSku) {
        return errResult(
          'CONFLICT',
          `SKU ${parsed.data.sku} is already assigned to another product.`,
        );
      }

      const now = new Date().toISOString();
      const updated: Product = {
        ...existing,
        ...parsed.data,
        updatedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'menu',
        title: `Menu item updated: ${updated.name}`,
        detail: `₹${updated.price} · ${updated.available ? 'Available' : 'Unavailable'}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        products: snap.products.map((p) => (p.id === productId ? updated : p)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async toggleAvailability(
      businessId: string,
      branchId: string,
      actorName: string,
      productId: string,
    ): Promise<ServiceResult<Product>> {
      const snap = demoRepository.loadSnapshot();
      const existing = snap.products.find(
        (p) => p.id === productId && p.businessId === businessId,
      );
      if (!existing) {
        return errResult('NOT_FOUND', 'Menu product was not found.');
      }

      const now = new Date().toISOString();
      const updated: Product = {
        ...existing,
        available: !existing.available,
        updatedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'menu',
        title: `${existing.name} marked ${updated.available ? 'Available' : 'Unavailable'}`,
        detail: `Catalog SKU ${existing.sku}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        products: snap.products.map((p) => (p.id === productId ? updated : p)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },
  },

  inventory: {
    async listIngredients(
      _businessId: string,
      branchIds: string[],
      query: IngredientFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<Ingredient>>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const q = (query.search ?? '').trim().toLowerCase();

      const filtered = snap.ingredients.filter((ing) => {
        if (!branchSet.has(ing.branchId)) return false;
        if (query.status && query.status !== 'all' && getIngredientStatus(ing) !== query.status) {
          return false;
        }
        if (query.category && query.category !== 'All' && ing.category !== query.category) {
          return false;
        }
        if (!q) return true;
        return (
          ing.name.toLowerCase().includes(q) ||
          ing.sku.toLowerCase().includes(q) ||
          ing.category.toLowerCase().includes(q)
        );
      });

      return okResult(paginateItems(filtered, query.page, query.pageSize));
    },

    async listAdjustments(
      _businessId: string,
      branchIds: string[],
      limit = 50,
    ): Promise<ServiceResult<StockAdjustment[]>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      return okResult(
        snap.stockAdjustments
          .filter((a) => branchSet.has(a.branchId))
          .slice(0, limit),
      );
    },

    async listMovements(
      _businessId: string,
      branchIds: string[],
      query: StockMovementFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<StockMovement>>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const q = (query.search ?? '').trim().toLowerCase();

      const filtered = snap.stockMovements
        .filter((m) => {
          if (!branchSet.has(m.branchId)) return false;
          if (
            query.movementType &&
            query.movementType !== 'All' &&
            m.movementType !== query.movementType
          ) {
            return false;
          }
          if (!q) return true;
          return (
            m.ingredientName.toLowerCase().includes(q) ||
            m.sku.toLowerCase().includes(q) ||
            (m.notes ?? '').toLowerCase().includes(q) ||
            (m.referenceId ?? '').toLowerCase().includes(q)
          );
        })
        .sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        );

      return okResult(paginateItems(filtered, query.page, query.pageSize ?? 25));
    },

    async listRecipes(businessId: string): Promise<ServiceResult<Recipe[]>> {
      const snap = demoRepository.loadSnapshot();
      return okResult(snap.recipes.filter((r) => r.businessId === businessId));
    },

    async upsertRecipe(
      businessId: string,
      branchId: string,
      actorName: string,
      rawInput: RecipeUpsertInput,
    ): Promise<ServiceResult<Recipe>> {
      const parsed = recipeUpsertSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid recipe specification.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const product = snap.products.find(
        (p) => p.id === parsed.data.productId && p.businessId === businessId,
      );
      if (!product) {
        return errResult('NOT_FOUND', 'Target menu product not found.');
      }

      const variant = parsed.data.variantId
        ? product.variants.find((v) => v.id === parsed.data.variantId)
        : undefined;
      if (parsed.data.variantId && !variant) {
        return errResult('VALIDATION_ERROR', 'Selected product variant is invalid.');
      }

      const resolvedItems: Recipe['items'] = [];
      for (const reqItem of parsed.data.items) {
        const ing = snap.ingredients.find(
          (i) => i.id === reqItem.ingredientId || i.ingredientId === reqItem.ingredientId,
        );
        if (!ing) {
          return errResult('NOT_FOUND', 'Referenced recipe ingredient not found.');
        }
        if (!areStockUnitsCompatible(reqItem.unit, ing.unit)) {
          return errResult(
            'VALIDATION_ERROR',
            `Incompatible unit "${reqItem.unit}" for ${ing.name} (stocked in ${ing.unit}).`,
          );
        }
        resolvedItems.push({
          id: `ri-${Date.now()}-${resolvedItems.length}`,
          ingredientId: ing.id,
          ingredientName: ing.name,
          ingredientSku: ing.sku,
          quantity: Math.round(reqItem.quantity * 1000) / 1000,
          unit: reqItem.unit,
          wastagePct: Math.round(reqItem.wastagePct * 100) / 100,
        });
      }

      const now = new Date().toISOString();
      const existing = snap.recipes.find(
        (r) =>
          r.businessId === businessId &&
          r.productId === product.id &&
          (r.variantId ?? '') === (variant?.id ?? ''),
      );

      const savedRecipe: Recipe = {
        id: existing?.id ?? `rec-${Date.now()}`,
        businessId,
        productId: product.id,
        productName: product.name,
        productSku: product.sku,
        variantId: variant?.id,
        variantName: variant?.name,
        yieldQty: Math.round(parsed.data.yieldQty * 1000) / 1000,
        notes: parsed.data.notes?.trim() || undefined,
        items: resolvedItems,
        updatedAt: now,
      };

      const nextRecipes = existing
        ? snap.recipes.map((r) => (r.id === existing.id ? savedRecipe : r))
        : [savedRecipe, ...snap.recipes];

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'menu',
        title: `${existing ? 'Recipe updated' : 'Recipe created'}: ${product.name}`,
        detail: `${resolvedItems.length} ingredient line(s) · Yield ${savedRecipe.yieldQty}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        recipes: nextRecipes,
        activities: [activity, ...snap.activities],
      });

      return okResult(savedRecipe);
    },

    async deleteRecipe(
      businessId: string,
      branchId: string,
      actorName: string,
      recipeId: string,
    ): Promise<ServiceResult<{ id: string }>> {
      const snap = demoRepository.loadSnapshot();
      const target = snap.recipes.find(
        (r) => r.id === recipeId && r.businessId === businessId,
      );
      if (!target) {
        return errResult('NOT_FOUND', 'Recipe not found.');
      }

      const now = new Date().toISOString();
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'menu',
        title: `Recipe deleted: ${target.productName}`,
        detail: target.variantName ?? 'Base recipe',
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        recipes: snap.recipes.filter((r) => r.id !== recipeId),
        activities: [activity, ...snap.activities],
      });

      return okResult({ id: recipeId });
    },

    async updateBusinessStockPolicy(
      businessId: string,
      allowNegativeStock: boolean,
    ): Promise<ServiceResult<Business>> {
      const snap = demoRepository.loadSnapshot();
      const list = snap.businesses ?? demoRepository.getBusinesses();
      const target = list.find((b) => b.id === businessId);
      if (!target) {
        return errResult('NOT_FOUND', 'Business not found.');
      }
      const updated: Business = {
        ...target,
        negativeStockAllowed: allowNegativeStock,
      };
      demoRepository.saveSnapshot({
        ...snap,
        businesses: list.map((b) => (b.id === businessId ? updated : b)),
      });
      return okResult(updated);
    },

    async addIngredient(
      businessId: string,
      defaultBranchId: string,
      actorName: string,
      rawInput: IngredientCreateInput,
    ): Promise<ServiceResult<Ingredient>> {
      const parsed = ingredientInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid ingredient input.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const targetBranchId = parsed.data.branchId ?? defaultBranchId;
      const now = new Date().toISOString();

      const dupSku = snap.ingredients.some(
        (i) =>
          i.branchId === targetBranchId &&
          i.sku.toUpperCase() === parsed.data.sku.toUpperCase(),
      );
      if (dupSku) {
        return errResult(
          'CONFLICT',
          `SKU ${parsed.data.sku} already exists at this branch.`,
        );
      }

      const newIngredient: Ingredient = {
        id: `ing-${Date.now()}`,
        branchId: targetBranchId,
        name: parsed.data.name,
        sku: parsed.data.sku,
        category: parsed.data.category,
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        reorderThreshold: parsed.data.reorderThreshold,
        unitCost: parsed.data.unitCost,
        lastRestockedAt: now,
      };

      const initialMovement: StockMovement[] =
        newIngredient.quantity > 0
          ? [
              {
                id: `mov-${Date.now()}`,
                businessId,
                branchId: targetBranchId,
                ingredientId: newIngredient.id,
                ingredientName: newIngredient.name,
                sku: newIngredient.sku,
                movementType: 'purchase_received',
                quantityDelta: newIngredient.quantity,
                unit: newIngredient.unit,
                balanceAfter: newIngredient.quantity,
                referenceType: 'opening_stock',
                notes: 'Initial branch stock registration',
                actor: actorName,
                timestamp: now,
              },
            ]
          : [];

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: targetBranchId,
        timestamp: now,
        category: 'inventory',
        title: `Ingredient added: ${newIngredient.name}`,
        detail: `Initial stock ${formatQuantity(newIngredient.quantity, newIngredient.unit)}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        ingredients: [newIngredient, ...snap.ingredients],
        stockMovements: [...initialMovement, ...snap.stockMovements],
        activities: [activity, ...snap.activities],
      });

      return okResult(newIngredient);
    },

    async adjustStock(
      businessId: string,
      actorName: string,
      rawInput: StockAdjustmentInput,
    ): Promise<ServiceResult<{ ingredient: Ingredient; adjustment: StockAdjustment }>> {
      const parsed = stockAdjustmentSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid stock adjustment.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const target = snap.ingredients.find((i) => i.id === parsed.data.ingredientId);
      if (!target) {
        return errResult('NOT_FOUND', 'Ingredient not found.');
      }

      const biz = (snap.businesses ?? demoRepository.getBusinesses()).find(
        (b) => b.id === businessId,
      );
      const allowNegative = Boolean(biz?.negativeStockAllowed);

      const cleanAmount = parsed.data.amount;
      let newQty = target.quantity;
      if (parsed.data.type === 'add') newQty = target.quantity + cleanAmount;
      if (parsed.data.type === 'deduct') {
        newQty = target.quantity - cleanAmount;
      }
      if (parsed.data.type === 'set') newQty = cleanAmount;

      newQty = Math.round(newQty * 1000) / 1000;
      if (newQty < 0 && !allowNegative) {
        return errResult(
          'CONFLICT',
          `Insufficient stock for ${target.name} (${formatQuantity(target.quantity, target.unit)} on hand). Enable negative stock policy to override.`,
        );
      }

      const deltaQty = Math.round((newQty - target.quantity) * 1000) / 1000;
      const now = new Date().toISOString();
      const movementType = parsed.data.movementType ?? 'manual_adjustment';

      const updatedIngredient: Ingredient = {
        ...target,
        quantity: newQty,
        lastRestockedAt: newQty > target.quantity ? now : target.lastRestockedAt,
      };

      const adjustment: StockAdjustment = {
        id: `adj-${Date.now()}`,
        branchId: target.branchId,
        ingredientId: target.id,
        ingredientName: target.name,
        type: parsed.data.type,
        movementType,
        previousQty: target.quantity,
        deltaQty,
        newQty,
        unit: target.unit,
        reason: parsed.data.reason || 'Manual stock adjustment',
        actor: actorName,
        timestamp: now,
      };

      const movement: StockMovement = {
        id: `mov-${Date.now()}`,
        businessId,
        branchId: target.branchId,
        ingredientId: target.id,
        ingredientName: target.name,
        sku: target.sku,
        movementType,
        quantityDelta: deltaQty,
        unit: target.unit,
        balanceAfter: newQty,
        referenceType: 'manual_adjustment',
        referenceId: adjustment.id,
        notes: adjustment.reason,
        actor: actorName,
        timestamp: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: target.branchId,
        timestamp: now,
        category: 'inventory',
        title: `Stock adjusted (${movementType.replace('_', ' ')}): ${target.name}`,
        detail: `${formatQuantity(target.quantity, target.unit)} → ${formatQuantity(newQty, target.unit)} (${adjustment.reason})`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        ingredients: snap.ingredients.map((i) =>
          i.id === target.id ? updatedIngredient : i,
        ),
        stockAdjustments: [adjustment, ...snap.stockAdjustments],
        stockMovements: [movement, ...snap.stockMovements],
        activities: [activity, ...snap.activities],
      });

      return okResult({ ingredient: updatedIngredient, adjustment });
    },
  },

  orders: {
    async listOrders(
      _businessId: string,
      branchIds: string[],
      query: OrderFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<Order>>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const q = (query.search ?? '').trim().toLowerCase();

      const filtered = snap.orders
        .filter((ord) => {
          if (!branchSet.has(ord.branchId)) return false;
          if (
            query.kitchenStatus &&
            query.kitchenStatus !== 'All' &&
            ord.kitchenStatus !== query.kitchenStatus
          ) {
            return false;
          }
          if (
            query.orderType &&
            query.orderType !== 'All' &&
            ord.orderType !== query.orderType
          ) {
            return false;
          }
          if (!q) return true;
          return (
            ord.orderNumber.toLowerCase().includes(q) ||
            ord.channelLabel.toLowerCase().includes(q) ||
            (ord.customerName ?? '').toLowerCase().includes(q) ||
            ord.items.some((i) => i.productName.toLowerCase().includes(q))
          );
        })
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

      return okResult(paginateItems(filtered, query.page, query.pageSize));
    },

    async getOrderById(orderId: string): Promise<ServiceResult<Order>> {
      const snap = demoRepository.loadSnapshot();
      const found = snap.orders.find((o) => o.id === orderId);
      if (!found) {
        return errResult('NOT_FOUND', 'Order not found.');
      }
      return okResult(found);
    },

    async placeOrder(
      businessId: string,
      branchId: string,
      actorName: string,
      rawInput: OrderCreateInput,
    ): Promise<ServiceResult<Order>> {
      const parsed = placeOrderSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid order payload.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const idemKey = parsed.data.idempotencyKey?.trim();
      if (idemKey) {
        const duplicate = snap.orders.find(
          (o) =>
            o.businessId === businessId &&
            o.branchId === branchId &&
            o.idempotencyKey === idemKey,
        );
        if (duplicate) {
          return okResult(duplicate);
        }
      }

      // Check availability when catalog items match active business products
      for (const reqItem of parsed.data.items) {
        const catalogProduct = snap.products.find(
          (p) => p.id === reqItem.productId && p.businessId === businessId,
        );
        if (catalogProduct && !catalogProduct.available) {
          return errResult(
            'CONFLICT',
            `${catalogProduct.name} is currently marked unavailable.`,
          );
        }
      }

      const now = new Date().toISOString();
      const totals = computeCartTotals(parsed.data.items, {
        type: parsed.data.discountType,
        value: parsed.data.discountValue,
      });

      const branchNumericIds = snap.orders
        .filter((o) => o.branchId === branchId)
        .map((o) => Number(o.orderNumber.replace(/\D/g, '')))
        .filter((n) => Number.isFinite(n));
      const nextNum =
        (branchNumericIds.length ? Math.max(...branchNumericIds) : 2048) + 1;
      const orderNumber = `ORD-${nextNum}`;

      // Phase 7: Calculate BOM recipe deductions & validate branch inventory balances atomically
      const biz = (snap.businesses ?? demoRepository.getBusinesses()).find(
        (b) => b.id === businessId,
      );
      const allowNegative = Boolean(biz?.negativeStockAllowed);
      const branchIngredients = snap.ingredients.filter(
        (i) => i.branchId === branchId,
      );
      const plannedDeductions = new Map<
        string,
        { ingredient: Ingredient; qty: number; reasons: string[] }
      >();

      for (const line of parsed.data.items) {
        const recipe =
          snap.recipes.find(
            (r) =>
              r.businessId === businessId &&
              r.productId === line.productId &&
              Boolean(line.variantId) &&
              r.variantId === line.variantId,
          ) ??
          snap.recipes.find(
            (r) =>
              r.businessId === businessId &&
              r.productId === line.productId &&
              !r.variantId,
          );

        if (!recipe) continue;

        for (const rItem of recipe.items) {
          const matchedIng = branchIngredients.find(
            (i) =>
              i.id === rItem.ingredientId ||
              i.ingredientId === rItem.ingredientId ||
              i.sku === rItem.ingredientSku,
          );
          if (!matchedIng || !areStockUnitsCompatible(rItem.unit, matchedIng.unit)) {
            continue;
          }

          const rawNeed =
            (rItem.quantity * (line.quantity / recipe.yieldQty)) *
            (1 + Math.max(0, rItem.wastagePct) / 100);
          const consumeQty =
            Math.round(convertStockUnit(rawNeed, rItem.unit, matchedIng.unit) * 1000) /
            1000;
          if (consumeQty <= 0) continue;

          const prevPlan = plannedDeductions.get(matchedIng.id);
          const nextPlanQty =
            Math.round(((prevPlan?.qty ?? 0) + consumeQty) * 1000) / 1000;
          plannedDeductions.set(matchedIng.id, {
            ingredient: matchedIng,
            qty: nextPlanQty,
            reasons: [
              ...(prevPlan?.reasons ?? []),
              `${line.quantity}× ${line.productName}`,
            ],
          });
        }
      }

      for (const plan of plannedDeductions.values()) {
        const resultingQty =
          Math.round((plan.ingredient.quantity - plan.qty) * 1000) / 1000;
        if (resultingQty < 0 && !allowNegative) {
          return errResult(
            'CONFLICT',
            `Insufficient stock for ${plan.ingredient.name} (available ${formatQuantity(plan.ingredient.quantity, plan.ingredient.unit)}, needs ${formatQuantity(plan.qty, plan.ingredient.unit)}).`,
          );
        }
      }

      const saleMovements: StockMovement[] = [];
      let nextIngredients = snap.ingredients;
      if (plannedDeductions.size > 0) {
        let movSeq = 0;
        nextIngredients = snap.ingredients.map((ing) => {
          const plan = plannedDeductions.get(ing.id);
          if (!plan) return ing;
          const nextQty = Math.round((ing.quantity - plan.qty) * 1000) / 1000;
          movSeq += 1;
          saleMovements.push({
            id: `mov-${Date.now()}-${movSeq}`,
            businessId,
            branchId,
            ingredientId: ing.id,
            ingredientName: ing.name,
            sku: ing.sku,
            movementType: 'sale_consumption',
            quantityDelta: -plan.qty,
            unit: ing.unit,
            balanceAfter: nextQty,
            referenceType: 'order',
            referenceId: orderNumber,
            notes: `Order ${orderNumber} · ${plan.reasons.join(', ')}`,
            actor: actorName,
            timestamp: now,
          });
          return { ...ing, quantity: nextQty };
        });
      }

      const paymentStatus: PaymentStatus = parsed.data.paymentCollected
        ? 'Paid'
        : 'Pending';

      const initialHistory: OrderStatusHistoryEntry[] = [
        {
          id: `osh-${Date.now()}-1`,
          domain: 'order',
          toStatus: 'confirmed',
          reason: 'POS order created',
          actorName,
          timestamp: now,
        },
        {
          id: `osh-${Date.now()}-2`,
          domain: 'kitchen',
          toStatus: 'New',
          reason: 'Queued for kitchen preparation',
          actorName,
          timestamp: now,
        },
        {
          id: `osh-${Date.now()}-3`,
          domain: 'fulfillment',
          toStatus: 'pending',
          reason: 'Awaiting kitchen prep',
          actorName,
          timestamp: now,
        },
        {
          id: `osh-${Date.now()}-4`,
          domain: 'payment',
          toStatus: paymentStatus,
          reason: `Method: ${parsed.data.paymentMethod.toUpperCase()}`,
          actorName,
          timestamp: now,
        },
      ];

      const createdOrder: Order = {
        id: `ord-${Date.now()}`,
        orderNumber,
        businessId,
        branchId,
        createdAt: now,
        orderType: parsed.data.orderType,
        channelLabel: parsed.data.channelLabel,
        tableOrRef: parsed.data.tableOrRef,
        customerName: parsed.data.customerName || 'Walk-in Guest',
        items: parsed.data.items.map((item, index) => ({
          id: `oi-${Date.now()}-${index}`,
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          station: item.station,
          quantity: item.quantity,
          unitPrice: item.basePrice,
          taxRate: item.taxRate ?? getTaxRate('GST_5'),
          variantName: item.variantName,
          variantDelta: item.variantDelta,
          addons: item.addons.map((a) => ({ name: a.name, price: a.price })),
          specialInstructions: item.specialInstructions,
          itemKitchenStatus: 'New',
        })),
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discountAmount: totals.discountAmount,
        totalAmount: totals.totalAmount,
        orderStatus: 'confirmed',
        fulfillmentStatus: 'pending',
        paymentStatus,
        paymentMethod: parsed.data.paymentMethod,
        kitchenStatus: 'New',
        idempotencyKey: idemKey,
        refundedAmount: 0,
        statusHistory: initialHistory,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'order',
        title: `Demo POS order ${orderNumber} placed (${parsed.data.paymentMethod.toUpperCase()})`,
        detail: `${parsed.data.channelLabel} · ${totals.itemCount} item${totals.itemCount === 1 ? '' : 's'} · ₹${Math.round(totals.totalAmount)}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        ingredients: nextIngredients,
        stockMovements: [...saleMovements, ...snap.stockMovements],
        orders: [createdOrder, ...snap.orders],
        activities: [activity, ...snap.activities],
      });

      return okResult(createdOrder);
    },

    async updateKitchenStatus(
      orderId: string,
      status: KitchenStatus,
      actorName: string,
      reason?: string,
    ): Promise<ServiceResult<Order>> {
      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }
      if (existing.kitchenStatus === status) {
        return okResult(existing);
      }
      if (existing.kitchenStatus === 'Cancelled') {
        return errResult(
          'CONFLICT',
          `Cancelled orders cannot transition to ${status}.`,
        );
      }
      if (status === 'Cancelled' && existing.kitchenStatus === 'Completed') {
        return errResult(
          'CONFLICT',
          'Completed orders cannot be cancelled; issue a refund instead.',
        );
      }

      const now = new Date().toISOString();
      const nextFulfillment: FulfillmentStatus =
        status === 'New'
          ? 'pending'
          : status === 'Preparing'
            ? 'in_prep'
            : status === 'Ready'
              ? 'ready'
              : status === 'Completed'
                ? 'served'
                : 'cancelled';

      const nextOrderStatus: OrderLifecycleStatus =
        status === 'Completed'
          ? 'fulfilled'
          : status === 'Cancelled'
            ? 'cancelled'
            : 'confirmed';

      const historyEntry: OrderStatusHistoryEntry = {
        id: `osh-${Date.now()}`,
        domain: 'kitchen',
        fromStatus: existing.kitchenStatus,
        toStatus: status,
        reason: reason?.trim() || undefined,
        actorName,
        timestamp: now,
      };

      const updated: Order = {
        ...existing,
        updatedAt: now,
        kitchenStatus: status,
        fulfillmentStatus: nextFulfillment,
        orderStatus: nextOrderStatus,
        items:
          status === 'Ready' ||
          status === 'Completed' ||
          status === 'Cancelled' ||
          status === 'New'
            ? existing.items.map((item) => ({
                ...item,
                itemKitchenStatus:
                  item.itemKitchenStatus === 'Cancelled' ? 'Cancelled' : status,
              }))
            : existing.items,
        statusHistory: [...(existing.statusHistory ?? []), historyEntry],
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: existing.businessId,
        branchId: existing.branchId,
        timestamp: now,
        category: 'kitchen',
        title: `Order ${existing.orderNumber} moved to ${status}`,
        detail: `${existing.channelLabel} · Previous status: ${existing.kitchenStatus}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        orders: snap.orders.map((o) => (o.id === orderId ? updated : o)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async updateOrderItemKitchenStatus(
      orderId: string,
      orderItemId: string,
      status: KitchenStatus,
      actorName: string,
    ): Promise<ServiceResult<Order>> {
      const parsed = updateOrderItemKitchenStatusSchema.safeParse({
        orderId,
        orderItemId,
        status,
      });
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid item kitchen status.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === parsed.data.orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }
      if (
        existing.kitchenStatus === 'Cancelled' ||
        existing.kitchenStatus === 'Completed'
      ) {
        return errResult(
          'CONFLICT',
          `Cannot update items on a ${existing.kitchenStatus} order.`,
        );
      }

      const targetItem = existing.items.find(
        (i) => i.id === parsed.data.orderItemId,
      );
      if (!targetItem) {
        return errResult('NOT_FOUND', 'Order item not found.');
      }

      const currentItemStatus = targetItem.itemKitchenStatus ?? existing.kitchenStatus;
      if (currentItemStatus === parsed.data.status) {
        return okResult(existing);
      }

      const now = new Date().toISOString();
      const shouldAdvanceOrder =
        existing.kitchenStatus === 'New' &&
        (parsed.data.status === 'Preparing' || parsed.data.status === 'Ready');

      const updated: Order = {
        ...existing,
        updatedAt: now,
        kitchenStatus: shouldAdvanceOrder ? 'Preparing' : existing.kitchenStatus,
        fulfillmentStatus: shouldAdvanceOrder
          ? 'in_prep'
          : existing.fulfillmentStatus,
        items: existing.items.map((i) =>
          i.id === targetItem.id
            ? { ...i, itemKitchenStatus: parsed.data.status }
            : {
                ...i,
                itemKitchenStatus: i.itemKitchenStatus ?? existing.kitchenStatus,
              },
        ),
        statusHistory: shouldAdvanceOrder
          ? [
              ...(existing.statusHistory ?? []),
              {
                id: `osh-${Date.now()}`,
                domain: 'kitchen',
                fromStatus: 'New',
                toStatus: 'Preparing',
                reason: `Item ${targetItem.productName} moved to ${parsed.data.status}`,
                actorName,
                timestamp: now,
              },
            ]
          : existing.statusHistory,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: existing.businessId,
        branchId: existing.branchId,
        timestamp: now,
        category: 'kitchen',
        title: `${existing.orderNumber} item ${targetItem.productName} → ${parsed.data.status}`,
        detail: `${targetItem.station} · ${existing.channelLabel}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        orders: snap.orders.map((o) => (o.id === existing.id ? updated : o)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async cancelOrder(
      orderId: string,
      actorName: string,
      reason: string,
    ): Promise<ServiceResult<Order>> {
      const parsed = cancelOrderSchema.safeParse({ orderId, reason });
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Cancellation reason is required.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === parsed.data.orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }
      if (existing.kitchenStatus === 'Cancelled') {
        return okResult(existing);
      }
      if (existing.kitchenStatus === 'Completed') {
        return errResult(
          'CONFLICT',
          'Completed orders cannot be cancelled; issue a refund instead.',
        );
      }

      const now = new Date().toISOString();
      const newEntries: OrderStatusHistoryEntry[] = [
        {
          id: `osh-${Date.now()}-k`,
          domain: 'kitchen',
          fromStatus: existing.kitchenStatus,
          toStatus: 'Cancelled',
          reason: parsed.data.reason,
          actorName,
          timestamp: now,
        },
        {
          id: `osh-${Date.now()}-o`,
          domain: 'order',
          fromStatus: existing.orderStatus ?? 'confirmed',
          toStatus: 'cancelled',
          reason: parsed.data.reason,
          actorName,
          timestamp: now,
        },
      ];

      const updated: Order = {
        ...existing,
        updatedAt: now,
        kitchenStatus: 'Cancelled',
        fulfillmentStatus: 'cancelled',
        orderStatus: 'cancelled',
        items: existing.items.map((item) => ({
          ...item,
          itemKitchenStatus: 'Cancelled',
        })),
        statusHistory: [...(existing.statusHistory ?? []), ...newEntries],
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: existing.businessId,
        branchId: existing.branchId,
        timestamp: now,
        category: 'order',
        title: `Order ${existing.orderNumber} cancelled`,
        detail: parsed.data.reason,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        orders: snap.orders.map((o) => (o.id === orderId ? updated : o)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async refundOrder(
      actorName: string,
      rawInput: OrderRefundInput,
    ): Promise<ServiceResult<Order>> {
      const parsed = refundOrderSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid refund details.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === parsed.data.orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }

      if (
        existing.paymentStatus !== 'Paid' &&
        existing.paymentStatus !== 'Partially_Paid'
      ) {
        return errResult(
          'CONFLICT',
          `Only Paid or Partially_Paid orders can be refunded (current: ${existing.paymentStatus}).`,
        );
      }

      const alreadyRefunded = existing.refundedAmount ?? 0;
      const remaining = Math.round((existing.totalAmount - alreadyRefunded) * 100) / 100;
      const requested = Math.round(parsed.data.amount * 100) / 100;

      if (requested > remaining) {
        return errResult(
          'VALIDATION_ERROR',
          `Refund amount (₹${requested.toFixed(2)}) exceeds refundable balance (₹${remaining.toFixed(2)}).`,
        );
      }

      const now = new Date().toISOString();
      const nextRefundedTotal = Math.round((alreadyRefunded + requested) * 100) / 100;
      const nextPaymentStatus: PaymentStatus =
        requested >= remaining ? 'Refunded' : 'Partially_Paid';

      const historyEntry: OrderStatusHistoryEntry = {
        id: `osh-${Date.now()}`,
        domain: 'payment',
        fromStatus: existing.paymentStatus,
        toStatus: nextPaymentStatus,
        reason: `Refund ₹${requested.toFixed(2)}: ${parsed.data.reason}`,
        actorName,
        timestamp: now,
      };

      const updated: Order = {
        ...existing,
        paymentStatus: nextPaymentStatus,
        refundedAmount: nextRefundedTotal,
        statusHistory: [...(existing.statusHistory ?? []), historyEntry],
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: existing.businessId,
        branchId: existing.branchId,
        timestamp: now,
        category: 'order',
        title: `Refund processed for ${existing.orderNumber}`,
        detail: `₹${requested.toFixed(2)} refunded · ${parsed.data.reason}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        orders: snap.orders.map((o) => (o.id === existing.id ? updated : o)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async settlePayment(
      orderId: string,
      paymentMethod: PaymentMethod,
      actorName: string,
    ): Promise<ServiceResult<Order>> {
      const parsed = settleOrderPaymentSchema.safeParse({ orderId, paymentMethod });
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid payment settlement input.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }
      if (existing.paymentStatus === 'Paid') {
        return okResult(existing);
      }
      if (existing.paymentStatus === 'Refunded') {
        return errResult('CONFLICT', 'Refunded orders cannot be settled.');
      }

      const now = new Date().toISOString();
      const historyEntry: OrderStatusHistoryEntry = {
        id: `osh-${Date.now()}`,
        domain: 'payment',
        fromStatus: existing.paymentStatus,
        toStatus: 'Paid',
        reason: `Settled via ${paymentMethod.toUpperCase()}`,
        actorName,
        timestamp: now,
      };

      const updated: Order = {
        ...existing,
        paymentStatus: 'Paid',
        paymentMethod,
        statusHistory: [...(existing.statusHistory ?? []), historyEntry],
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: existing.businessId,
        branchId: existing.branchId,
        timestamp: now,
        category: 'order',
        title: `Payment settled for ${existing.orderNumber}`,
        detail: `Method: ${paymentMethod.toUpperCase()} · ₹${existing.totalAmount.toFixed(2)}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        orders: snap.orders.map((o) => (o.id === orderId ? updated : o)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async getOrderStatusHistory(
      orderId: string,
    ): Promise<ServiceResult<OrderStatusHistoryEntry[]>> {
      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }
      return okResult(existing.statusHistory ?? []);
    },

    async updatePaymentStatus(
      orderId: string,
      status: PaymentStatus,
    ): Promise<ServiceResult<Order>> {
      if (status === 'Paid') {
        return this.settlePayment(orderId, 'demo', 'POS Cashier');
      }
      const snap = demoRepository.loadSnapshot();
      const existing = snap.orders.find((o) => o.id === orderId);
      if (!existing) {
        return errResult('NOT_FOUND', 'Order not found.');
      }

      const updated: Order = { ...existing, paymentStatus: status };
      demoRepository.saveSnapshot({
        ...snap,
        orders: snap.orders.map((o) => (o.id === orderId ? updated : o)),
      });
      return okResult(updated);
    },
  },

  procurement: {
    async listSuppliers(businessId: string): Promise<ServiceResult<Supplier[]>> {
      const snap = demoRepository.loadSnapshot();
      const list = (snap.suppliers ?? []).filter((s) => s.businessId === businessId);
      return okResult(list);
    },

    async upsertSupplier(
      businessId: string,
      branchId: string,
      actorName: string,
      rawInput: SupplierUpsertInput,
    ): Promise<ServiceResult<Supplier>> {
      const parsed = supplierUpsertSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid supplier profile.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const suppliers = snap.suppliers ?? [];
      const now = new Date().toISOString();

      const mappedItems = parsed.data.items.map((item) => {
        const ing = snap.ingredients.find(
          (i) => i.id === item.ingredientId || i.ingredientId === item.ingredientId,
        );
        return {
          ingredientId: item.ingredientId,
          ingredientName: ing?.name ?? 'Ingredient',
          ingredientSku: ing?.sku ?? '',
          unit: ing?.unit ?? 'kg',
          contractedUnitCost: Math.round(item.contractedUnitCost * 100) / 100,
          leadTimeDays: item.leadTimeDays,
          supplierSku: item.supplierSku || undefined,
        };
      });

      const saved: Supplier = {
        id: parsed.data.id ?? `sup-${Date.now()}`,
        businessId,
        name: parsed.data.name,
        contactName: parsed.data.contactName || undefined,
        phone: parsed.data.phone || undefined,
        email: parsed.data.email || undefined,
        gstin: parsed.data.gstin?.toUpperCase() || undefined,
        status: parsed.data.status,
        items: mappedItems,
        updatedAt: now,
      };

      const exists = suppliers.some((s) => s.id === saved.id);
      const nextSuppliers = exists
        ? suppliers.map((s) => (s.id === saved.id ? saved : s))
        : [saved, ...suppliers];

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'inventory',
        title: `${exists ? 'Supplier updated' : 'Supplier added'}: ${saved.name}`,
        detail: `${mappedItems.length} contracted item(s) · Status: ${saved.status}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        suppliers: nextSuppliers,
        activities: [activity, ...snap.activities],
      });

      return okResult(saved);
    },

    async listPurchaseOrders(
      businessId: string,
      branchIds: string[],
    ): Promise<ServiceResult<PurchaseOrder[]>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const list = (snap.purchaseOrders ?? [])
        .filter((po) => po.businessId === businessId && branchSet.has(po.branchId))
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
      return okResult(list);
    },

    async listGrns(
      businessId: string,
      branchIds: string[],
    ): Promise<ServiceResult<GoodsReceivedNote[]>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const list = (snap.grns ?? [])
        .filter((g) => g.businessId === businessId && branchSet.has(g.branchId))
        .sort(
          (a, b) =>
            new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
        );
      return okResult(list);
    },

    async createPurchaseOrder(
      businessId: string,
      actorName: string,
      rawInput: PurchaseOrderCreateInput,
    ): Promise<ServiceResult<PurchaseOrder>> {
      const parsed = purchaseOrderCreateSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid purchase order.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const supplier = (snap.suppliers ?? []).find(
        (s) => s.id === parsed.data.supplierId && s.businessId === businessId,
      );
      if (!supplier) {
        return errResult('NOT_FOUND', 'Supplier not found.');
      }

      const existingPos = snap.purchaseOrders ?? [];
      const seqNums = existingPos
        .map((p) => Number(p.poNumber.replace(/\D/g, '')))
        .filter((n) => Number.isFinite(n));
      const nextNum = (seqNums.length ? Math.max(...seqNums) : 5001) + 1;
      const poNumber = `PO-${nextNum}`;
      const now = new Date().toISOString();

      let subtotal = 0;
      const items = parsed.data.items.map((reqItem, idx) => {
        const ing = snap.ingredients.find(
          (i) => i.id === reqItem.ingredientId || i.ingredientId === reqItem.ingredientId,
        );
        const lineTotal =
          Math.round(reqItem.orderedQty * reqItem.unitCost * 100) / 100;
        subtotal += lineTotal;
        return {
          id: `poi-${Date.now()}-${idx}`,
          ingredientId: ing?.id ?? reqItem.ingredientId,
          ingredientName: ing?.name ?? 'Ingredient',
          ingredientSku: ing?.sku ?? '',
          unit: ing?.unit ?? 'kg',
          orderedQty: reqItem.orderedQty,
          receivedQty: 0,
          unitCost: reqItem.unitCost,
          lineTotal,
        };
      });

      subtotal = Math.round(subtotal * 100) / 100;
      const taxAmount = Math.round(parsed.data.taxAmount * 100) / 100;
      const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;

      const created: PurchaseOrder = {
        id: `po-${Date.now()}`,
        businessId,
        branchId: parsed.data.branchId,
        supplierId: supplier.id,
        supplierName: supplier.name,
        poNumber,
        status: 'submitted',
        expectedDate: parsed.data.expectedDate || undefined,
        subtotal,
        taxAmount,
        totalAmount,
        items,
        createdAt: now,
        updatedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: parsed.data.branchId,
        timestamp: now,
        category: 'inventory',
        title: `${poNumber} issued to ${supplier.name}`,
        detail: `${items.length} item(s) · Total ₹${totalAmount.toFixed(2)}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        purchaseOrders: [created, ...existingPos],
        activities: [activity, ...snap.activities],
      });

      return okResult(created);
    },

    async receiveGrn(
      businessId: string,
      actorName: string,
      rawInput: GrnReceiveInput,
    ): Promise<ServiceResult<GoodsReceivedNote>> {
      const parsed = grnReceiveSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid GRN receipt payload.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const pos = snap.purchaseOrders ?? [];
      const targetPo = pos.find(
        (p) => p.id === parsed.data.purchaseOrderId && p.businessId === businessId,
      );
      if (!targetPo) {
        return errResult('NOT_FOUND', 'Purchase order not found.');
      }
      if (targetPo.status === 'received' || targetPo.status === 'cancelled') {
        return errResult(
          'CONFLICT',
          `Cannot receive goods on a ${targetPo.status} purchase order.`,
        );
      }

      const grns = snap.grns ?? [];
      const seqNums = grns
        .map((g) => Number(g.grnNumber.replace(/\D/g, '')))
        .filter((n) => Number.isFinite(n));
      const nextNum = (seqNums.length ? Math.max(...seqNums) : 4482) + 1;
      const grnNumber = `GRN-${nextNum}`;
      const now = new Date().toISOString();

      let nextIngredients = [...snap.ingredients];
      const newMovements: StockMovement[] = [];
      const updatedPoItems = targetPo.items.map((item) => {
        const rec = parsed.data.receipts.find((r) => r.poItemId === item.id);
        const addQty = rec ? Math.round(rec.receivedQty * 1000) / 1000 : 0;
        if (addQty <= 0) return item;
        if (item.receivedQty + addQty > item.orderedQty) {
          return item;
        }

        const matchedIng =
          nextIngredients.find(
            (i) =>
              i.branchId === targetPo.branchId &&
              (i.id === item.ingredientId || i.sku === item.ingredientSku),
          ) ??
          nextIngredients.find((i) => i.id === item.ingredientId);

        if (matchedIng) {
          const nextQty =
            Math.round((matchedIng.quantity + addQty) * 1000) / 1000;
          nextIngredients = nextIngredients.map((i) =>
            i.id === matchedIng.id
              ? {
                  ...i,
                  quantity: nextQty,
                  unitCost: item.unitCost > 0 ? item.unitCost : i.unitCost,
                  lastRestockedAt: now,
                }
              : i,
          );
          newMovements.push({
            id: `mov-${Date.now()}-${newMovements.length + 1}`,
            businessId,
            branchId: targetPo.branchId,
            ingredientId: matchedIng.id,
            ingredientName: matchedIng.name,
            sku: matchedIng.sku,
            movementType: 'purchase_received',
            quantityDelta: addQty,
            unit: matchedIng.unit,
            balanceAfter: nextQty,
            referenceType: 'grn',
            referenceId: grnNumber,
            notes: `${grnNumber} · ${targetPo.poNumber}${parsed.data.supplierInvoiceRef ? ` · Inv ${parsed.data.supplierInvoiceRef}` : ''}`,
            actor: actorName,
            timestamp: now,
          });
        }

        return {
          ...item,
          receivedQty: Math.round((item.receivedQty + addQty) * 1000) / 1000,
        };
      });

      if (newMovements.length === 0) {
        return errResult(
          'VALIDATION_ERROR',
          'Ensure received quantities do not exceed remaining open quantities.',
        );
      }

      const allComplete = updatedPoItems.every(
        (i) => i.receivedQty >= i.orderedQty,
      );
      const updatedPo: PurchaseOrder = {
        ...targetPo,
        status: allComplete ? 'received' : 'partially_received',
        items: updatedPoItems,
        updatedAt: now,
      };

      const grn: GoodsReceivedNote = {
        id: `grn-${Date.now()}`,
        businessId,
        branchId: targetPo.branchId,
        purchaseOrderId: targetPo.id,
        poNumber: targetPo.poNumber,
        supplierName: targetPo.supplierName,
        grnNumber,
        supplierInvoiceRef: parsed.data.supplierInvoiceRef || undefined,
        notes: parsed.data.notes || undefined,
        receivedBy: actorName,
        receivedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: targetPo.branchId,
        timestamp: now,
        category: 'inventory',
        title: `${grnNumber} received (${targetPo.poNumber})`,
        detail: `${newMovements.length} ingredient balance(s) restocked${grn.supplierInvoiceRef ? ` · Inv ${grn.supplierInvoiceRef}` : ''}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        ingredients: nextIngredients,
        stockMovements: [...newMovements, ...snap.stockMovements],
        purchaseOrders: pos.map((p) => (p.id === updatedPo.id ? updatedPo : p)),
        grns: [grn, ...grns],
        activities: [activity, ...snap.activities],
      });

      return okResult(grn);
    },

    async cancelPurchaseOrder(
      businessId: string,
      actorName: string,
      purchaseOrderId: string,
    ): Promise<ServiceResult<PurchaseOrder>> {
      const snap = demoRepository.loadSnapshot();
      const pos = snap.purchaseOrders ?? [];
      const target = pos.find(
        (p) => p.id === purchaseOrderId && p.businessId === businessId,
      );
      if (!target) return errResult('NOT_FOUND', 'Purchase order not found.');
      if (target.status === 'partially_received' || target.status === 'received') {
        return errResult(
          'CONFLICT',
          'Cannot cancel a purchase order after goods have been received.',
        );
      }

      const now = new Date().toISOString();
      const updated: PurchaseOrder = {
        ...target,
        status: 'cancelled',
        updatedAt: now,
      };
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: target.branchId,
        timestamp: now,
        category: 'inventory',
        title: `${target.poNumber} cancelled`,
        detail: target.supplierName,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        purchaseOrders: pos.map((p) => (p.id === target.id ? updated : p)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },
  },

  crm: {
    async listCustomers(businessId: string): Promise<ServiceResult<Customer[]>> {
      const snap = demoRepository.loadSnapshot();
      const list = (snap.customers ?? []).filter((c) => c.businessId === businessId);
      return okResult(list);
    },

    async upsertCustomer(
      businessId: string,
      branchId: string,
      actorName: string,
      rawInput: CustomerUpsertInput,
    ): Promise<ServiceResult<Customer>> {
      const parsed = customerUpsertSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid customer profile.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const customers = snap.customers ?? [];
      const existing = parsed.data.id
        ? customers.find((c) => c.id === parsed.data.id)
        : undefined;
      const now = new Date().toISOString();

      const saved: Customer = {
        id: existing?.id ?? `cust-${Date.now()}`,
        businessId,
        fullName: parsed.data.fullName,
        phone: parsed.data.phone || undefined,
        email: parsed.data.email?.toLowerCase() || undefined,
        segment: parsed.data.segment,
        marketingOptIn: parsed.data.marketingOptIn,
        consentUpdatedAt:
          !existing || existing.marketingOptIn !== parsed.data.marketingOptIn
            ? now
            : existing.consentUpdatedAt,
        notes: parsed.data.notes || undefined,
        pointsBalance: existing?.pointsBalance ?? 0,
        loyaltyTier: existing?.loyaltyTier ?? 'bronze',
        visitsCount: existing?.visitsCount ?? 0,
        lifetimeSpend: existing?.lifetimeSpend ?? 0,
        visits: existing?.visits ?? [],
        loyaltyHistory: existing?.loyaltyHistory ?? [],
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const nextCustomers = existing
        ? customers.map((c) => (c.id === existing.id ? saved : c))
        : [saved, ...customers];

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'order',
        title: `${existing ? 'CRM updated' : 'Guest added'}: ${saved.fullName}`,
        detail: `Segment: ${saved.segment.toUpperCase()} · Marketing Opt-in: ${saved.marketingOptIn ? 'Yes' : 'No'}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        customers: nextCustomers,
        activities: [activity, ...snap.activities],
      });

      return okResult(saved);
    },

    async adjustLoyaltyPoints(
      businessId: string,
      branchId: string,
      actorName: string,
      rawInput: LoyaltyAdjustInput,
    ): Promise<ServiceResult<Customer>> {
      const parsed = loyaltyAdjustSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid loyalty adjustment.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const customers = snap.customers ?? [];
      const existing = customers.find(
        (c) => c.id === parsed.data.customerId && c.businessId === businessId,
      );
      if (!existing) return errResult('NOT_FOUND', 'Customer not found.');

      const nextPts = existing.pointsBalance + parsed.data.pointsDelta;
      if (nextPts < 0) {
        return errResult(
          'CONFLICT',
          `Insufficient loyalty points (${existing.pointsBalance} available).`,
        );
      }

      const nextTier: LoyaltyTier =
        nextPts >= 1500 ? 'gold' : nextPts >= 500 ? 'silver' : 'bronze';
      const now = new Date().toISOString();

      const updated: Customer = {
        ...existing,
        pointsBalance: nextPts,
        loyaltyTier: nextTier,
        loyaltyHistory: [
          {
            id: `ltx-${Date.now()}`,
            pointsDelta: parsed.data.pointsDelta,
            reason: parsed.data.reason,
            timestamp: now,
          },
          ...(existing.loyaltyHistory ?? []),
        ],
        updatedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'order',
        title: `Loyalty adjusted: ${existing.fullName}`,
        detail: `${parsed.data.pointsDelta >= 0 ? '+' : ''}${parsed.data.pointsDelta} pts → ${nextPts} (${parsed.data.reason})`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        customers: customers.map((c) => (c.id === existing.id ? updated : c)),
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async anonymizeCustomer(
      businessId: string,
      branchId: string,
      actorName: string,
      customerId: string,
      reason = 'Retention / erasure request',
    ): Promise<ServiceResult<{ id: string }>> {
      const snap = demoRepository.loadSnapshot();
      const customers = snap.customers ?? [];
      const existing = customers.find(
        (c) => c.id === customerId && c.businessId === businessId,
      );
      if (!existing) return errResult('NOT_FOUND', 'Customer not found.');

      const now = new Date().toISOString();
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId,
        timestamp: now,
        category: 'order',
        title: 'Customer PII anonymized',
        detail: reason,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        customers: customers.filter((c) => c.id !== customerId),
        activities: [activity, ...snap.activities],
      });

      return okResult({ id: customerId });
    },
  },

  analytics: {
    async getAnalyticsReport({
      branchIds,
      branches,
      dateFilter,
    }): Promise<ServiceResult<BusinessAnalyticsReport>> {
      const snap = demoRepository.loadSnapshot();
      const report = computeAnalyticsReportFromState({
        source: 'demo_computed',
        branchIds,
        branches,
        dateFilter,
        orders: snap.orders,
        products: snap.products,
        ingredients: snap.ingredients,
        stockMovements: snap.stockMovements,
        recipes: snap.recipes,
      });
      return okResult(report);
    },
  },

  ops: {
    async listWebhookEvents(
      businessId: string,
      provider: WebhookProvider | 'all' = 'all',
    ): Promise<ServiceResult<WebhookEventRecord[]>> {
      const snap = demoRepository.loadSnapshot();
      const events = (snap.webhookEvents ?? [])
        .filter(
          (w) =>
            w.businessId === businessId &&
            (provider === 'all' || w.provider === provider),
        )
        .sort(
          (a, b) =>
            new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime(),
        );
      return okResult(events);
    },

    async verifyAndRecordWebhook(
      businessId: string,
      actorName: string,
      input: DemoWebhookVerifyInput,
    ): Promise<ServiceResult<WebhookEventRecord>> {
      const snap = demoRepository.loadSnapshot();
      const events = snap.webhookEvents ?? [];
      const existing = events.find(
        (w) =>
          w.provider === input.provider &&
          w.externalEventId === input.externalEventId &&
          w.status === 'processed',
      );
      if (existing) {
        logger.info('webhook', 'Idempotent webhook duplicate ignored cleanly', {
          provider: input.provider,
          externalEventId: input.externalEventId,
          correlationId: existing.correlationId,
        });
        return okResult(existing);
      }

      const verified = await verifyIncomingWebhook(input);
      const now = new Date().toISOString();
      const record: WebhookEventRecord = {
        id: `wh-${Date.now()}`,
        provider: input.provider,
        externalEventId: input.externalEventId,
        eventType: input.eventType,
        businessId,
        signatureValid: verified.signatureValid,
        status: verified.signatureValid ? 'processed' : 'failed',
        attempts: 1,
        correlationId: verified.correlationId,
        errorMessage: verified.errorMessage,
        receivedAt: now,
        processedAt: verified.signatureValid ? now : undefined,
      };

      const nextEvents = [
        record,
        ...events.filter(
          (w) =>
            !(
              w.provider === input.provider &&
              w.externalEventId === input.externalEventId
            ),
        ),
      ];

      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      let nextSubs = snap.subscriptions ?? [];
      let nextInvoices = snap.saasInvoices ?? [];
      let nextWallets = snap.creditWallets ?? [];
      let nextWalletTx = snap.walletTransactions ?? [];

      if (verified.signatureValid && input.provider === 'lago') {
        let rawLagoPayload: Record<string, unknown> = verified.sanitizedPayload;
        try {
          const parsedRaw = JSON.parse(input.rawBody) as unknown;
          if (parsedRaw && typeof parsedRaw === 'object' && !Array.isArray(parsedRaw)) {
            rawLagoPayload = parsedRaw as Record<string, unknown>;
          }
        } catch {
          rawLagoPayload = verified.sanitizedPayload;
        }
        const payload = rawLagoPayload;
        const lowerEvent = input.eventType.trim().toLowerCase();

        if (lowerEvent === 'invoice.paid' || lowerEvent === 'invoice.finalized') {
          const targetInvId = typeof payload.invoice_id === 'string' ? payload.invoice_id : '';
          const extInvId =
            typeof payload.lago_invoice_id === 'string'
              ? payload.lago_invoice_id
              : input.externalEventId;
          nextInvoices = nextInvoices.map((inv) => {
            if (
              inv.businessId === businessId &&
              (inv.id === targetInvId || inv.externalInvoiceId === extInvId)
            ) {
              return {
                ...inv,
                status: lowerEvent === 'invoice.paid' ? 'paid' : 'finalized',
                externalInvoiceId: inv.externalInvoiceId ?? extInvId,
                externalProvider: 'lago',
                paidAt: lowerEvent === 'invoice.paid' ? now : inv.paidAt,
              };
            }
            return inv;
          });
        } else if (
          lowerEvent === 'subscription.started' ||
          lowerEvent === 'subscription.updated'
        ) {
          const nextPlanCode =
            typeof payload.plan_code === 'string' &&
            (payload.plan_code === 'starter' ||
              payload.plan_code === 'professional' ||
              payload.plan_code === 'enterprise')
              ? payload.plan_code
              : null;
          const nextPlan = nextPlanCode
            ? SAAS_PLAN_CATALOG.find((p) => p.code === nextPlanCode)
            : null;
          nextSubs = nextSubs.map((s) =>
            s.businessId === businessId
              ? {
                  ...s,
                  status: 'active',
                  externalProvider: 'lago',
                  externalSubscriptionId:
                    typeof payload.lago_subscription_id === 'string'
                      ? payload.lago_subscription_id
                      : s.externalSubscriptionId,
                  planCode: nextPlan?.code ?? s.planCode,
                  planName: nextPlan?.name ?? s.planName,
                  updatedAt: now,
                }
              : s,
          );
        } else if (lowerEvent === 'invoice.payment_overdue') {
          nextSubs = nextSubs.map((s) =>
            s.businessId === businessId ? { ...s, status: 'past_due', updatedAt: now } : s,
          );
        } else if (
          lowerEvent === 'subscription.terminated' ||
          lowerEvent === 'subscription.canceled'
        ) {
          nextSubs = nextSubs.map((s) =>
            s.businessId === businessId ? { ...s, status: 'canceled', updatedAt: now } : s,
          );
        } else if (lowerEvent === 'wallet.topped_up') {
          const credits = Number(payload.credits ?? 0);
          if (Number.isFinite(credits) && credits > 0) {
            const matchWallet = nextWallets.find((w) => w.businessId === businessId);
            const walletId = matchWallet?.id ?? `wal-${Date.now()}`;
            const updatedWallet: CreditWallet = matchWallet
              ? {
                  ...matchWallet,
                  balanceCredits: matchWallet.balanceCredits + credits,
                  updatedAt: now,
                }
              : {
                  id: walletId,
                  businessId,
                  balanceCredits: credits,
                  currencyCode: 'INR',
                  autoTopupEnabled: false,
                  updatedAt: now,
                };
            nextWallets = [
              updatedWallet,
              ...nextWallets.filter((w) => w.businessId !== businessId),
            ];
            nextWalletTx = [
              {
                id: `wtx-${Date.now()}`,
                businessId,
                walletId,
                txType: 'topup',
                creditsDelta: credits,
                referenceId: input.externalEventId,
                description: 'Verified Lago wallet top-up webhook',
                createdAt: now,
              },
              ...nextWalletTx,
            ];
          }
        }
      }

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: now,
        category: input.provider === 'lago' ? 'billing' : 'order',
        title: verified.signatureValid
          ? `Webhook processed: ${input.provider} (${input.eventType})`
          : `Webhook signature rejected: ${input.provider}`,
        detail: `${input.externalEventId} · Correlation ${verified.correlationId}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        webhookEvents: nextEvents,
        subscriptions: nextSubs,
        saasInvoices: nextInvoices,
        creditWallets: nextWallets,
        walletTransactions: nextWalletTx,
        activities: [activity, ...snap.activities],
      });

      if (!verified.signatureValid) {
        return errResult(
          'UNAUTHORIZED',
          verified.errorMessage ?? 'Invalid webhook signature.',
        );
      }
      return okResult(record);
    },

    async retryWebhookEvent(
      businessId: string,
      actorName: string,
      eventId: string,
    ): Promise<ServiceResult<WebhookEventRecord>> {
      const snap = demoRepository.loadSnapshot();
      const events = snap.webhookEvents ?? [];
      const target = events.find(
        (w) => w.id === eventId && w.businessId === businessId,
      );
      if (!target) {
        return errResult('NOT_FOUND', 'Webhook event not found.');
      }
      if (!target.signatureValid) {
        return errResult(
          'FORBIDDEN',
          'Cannot retry a webhook event whose HMAC signature failed verification.',
        );
      }
      if (target.status === 'processed') {
        return okResult(target);
      }

      const now = new Date().toISOString();
      const updated: WebhookEventRecord = {
        ...target,
        status: 'processed',
        attempts: target.attempts + 1,
        errorMessage: undefined,
        processedAt: now,
      };

      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: now,
        category: 'order',
        title: `Retried webhook ${target.provider} (${target.externalEventId})`,
        detail: `Succeeded on attempt ${updated.attempts}`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        webhookEvents: events.map((w) => (w.id === target.id ? updated : w)),
        activities: [activity, ...snap.activities],
      });

      logger.info('webhook', 'Retried signed webhook successfully', {
        eventId: target.id,
        provider: target.provider,
        attempts: updated.attempts,
      });

      return okResult(updated);
    },

    async listJobRuns(
      businessId: string,
    ): Promise<ServiceResult<ScheduledJobRun[]>> {
      const snap = demoRepository.loadSnapshot();
      const runs = (snap.jobRuns ?? [])
        .filter((j) => j.businessId === businessId)
        .sort(
          (a, b) =>
            new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
        );
      return okResult(runs);
    },

    async runOperationalDigest(
      businessId: string,
      actorName: string,
      triggerType: 'manual' | 'scheduled' = 'manual',
    ): Promise<ServiceResult<ScheduledJobRun>> {
      const snap = demoRepository.loadSnapshot();
      const now = new Date().toISOString();

      const lowStockCount = snap.ingredients.filter(
        (i) => getIngredientStatus(i) !== 'in_stock',
      ).length;
      const failedWebhooks = (snap.webhookEvents ?? []).filter(
        (w) => w.businessId === businessId && w.status === 'failed',
      ).length;
      const activeOrders = snap.orders.filter(
        (o) =>
          o.businessId === businessId &&
          o.kitchenStatus !== 'Cancelled' &&
          o.orderStatus !== 'cancelled',
      );
      const totalGross =
        Math.round(
          activeOrders.reduce((sum, o) => sum + o.totalAmount, 0) * 100,
        ) / 100;

      const job: ScheduledJobRun = {
        id: `job-${Date.now()}`,
        businessId,
        jobKey: 'low_stock_digest',
        status: 'completed',
        triggerType,
        summary: {
          low_stock_count: lowStockCount,
          failed_webhooks: failedWebhooks,
          active_orders: activeOrders.length,
          gross_sales_inr: totalGross,
        },
        startedAt: now,
        completedAt: now,
      };

      const nextNotifications = [...(snap.persistentNotifications ?? [])];
      if (lowStockCount > 0 || failedWebhooks > 0) {
        nextNotifications.unshift({
          id: `notif-digest-${Date.now()}`,
          businessId,
          title: `Operational Digest (${triggerType}): ${lowStockCount} low stock · ${failedWebhooks} failed webhooks`,
          description: `${activeOrders.length} active orders (₹${totalGross.toFixed(0)} gross) scanned.`,
          severity: failedWebhooks > 0 ? 'warning' : 'info',
          timestamp: now,
          linkTo: failedWebhooks > 0 ? '/integrations' : '/ingredients',
          isRead: false,
          source: 'persistent_digest',
        });
      }

      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: now,
        category: 'inventory',
        title: `Operational digest completed (${triggerType})`,
        detail: `${lowStockCount} low-stock alerts · ${failedWebhooks} webhook issues`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        jobRuns: [job, ...(snap.jobRuns ?? [])],
        persistentNotifications: nextNotifications,
        activities: [activity, ...snap.activities],
      });

      logger.info('background_job', 'Completed operational digest sweep', {
        businessId,
        triggerType,
        lowStockCount,
        failedWebhooks,
      });

      return okResult(job);
    },

    async listFeatureFlags(
      businessId: string,
    ): Promise<ServiceResult<FeatureFlagRecord[]>> {
      const snap = demoRepository.loadSnapshot();
      const stored = (snap.featureFlags ?? []).filter(
        (f) => f.businessId === businessId,
      );
      return okResult(resolveBusinessFeatureFlags(businessId, stored));
    },

    async setFeatureFlag(
      businessId: string,
      actorName: string,
      flagKey: FeatureFlagKey,
      enabled: boolean,
    ): Promise<ServiceResult<FeatureFlagRecord>> {
      const snap = demoRepository.loadSnapshot();
      const now = new Date().toISOString();
      const resolved = resolveBusinessFeatureFlags(
        businessId,
        (snap.featureFlags ?? []).filter((f) => f.businessId === businessId),
      );
      const existing = resolved.find((f) => f.key === flagKey);
      if (!existing) {
        return errResult('VALIDATION_ERROR', `Unknown feature flag: ${flagKey}`);
      }

      const updated: FeatureFlagRecord = {
        ...existing,
        enabled,
        updatedAt: now,
      };

      const others = (snap.featureFlags ?? []).filter(
        (f) => !(f.businessId === businessId && f.key === flagKey),
      );

      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: now,
        category: 'menu',
        title: `Feature flag ${flagKey} ${enabled ? 'enabled' : 'disabled'}`,
        detail: 'Rollout setting only (RBAC remains authoritative)',
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        featureFlags: [...others, updated],
        activities: [activity, ...snap.activities],
      });

      return okResult(updated);
    },

    async listPersistentNotifications(
      businessId: string,
      branchIds: string[],
    ): Promise<ServiceResult<NotificationItem[]>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const list = (snap.persistentNotifications ?? []).filter(
        (n) =>
          n.businessId === businessId &&
          (!n.branchId || branchSet.has(n.branchId)),
      );
      return okResult(list);
    },

    async markPersistentNotificationsRead(
      businessId: string,
      notificationIds?: string[],
    ): Promise<ServiceResult<{ updatedCount: number }>> {
      const snap = demoRepository.loadSnapshot();
      const targetSet = notificationIds ? new Set(notificationIds) : null;
      let count = 0;
      const updated = (snap.persistentNotifications ?? []).map((n) => {
        if (
          n.businessId === businessId &&
          !n.isRead &&
          (!targetSet || targetSet.has(n.id))
        ) {
          count += 1;
          return { ...n, isRead: true };
        }
        return n;
      });
      demoRepository.saveSnapshot({
        ...snap,
        persistentNotifications: updated,
      });
      return okResult({ updatedCount: count });
    },

    async getBackendHealthStatus(businessId: string) {
      const snap = demoRepository.loadSnapshot();
      const unread = (snap.persistentNotifications ?? []).filter(
        (n) => n.businessId === businessId && !n.isRead,
      ).length;
      return okResult({
        databaseHealthy: false,
        latencyMs: 0,
        unreadNotifications: unread,
      });
    },
  },

  dashboards: {
    async listLayouts(
      businessId: string,
      userId: string,
    ): Promise<ServiceResult<SavedDashboardLayout[]>> {
      const snap = demoRepository.loadSnapshot();
      const rows = (snap.dashboardLayouts ?? []).filter(
        (l) =>
          l.businessId === businessId &&
          (l.scope === 'business' || l.userId === userId),
      );
      return okResult(rows);
    },

    async saveLayout(
      businessId: string,
      userId: string,
      actorName: string,
      input: DashboardLayoutSaveInput,
    ): Promise<ServiceResult<SavedDashboardLayout>> {
      const check = validateDashboardLayoutAst(input.layout);
      if (!check.valid || !check.data) {
        return errResult(
          'VALIDATION_ERROR',
          check.error ?? 'Invalid dashboard layout configuration.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const existing = snap.dashboardLayouts ?? [];
      const now = new Date().toISOString();
      const cleanName = input.name.trim().slice(0, 80) || 'Executive Dashboard';

      const prevMatch = existing.find(
        (l) =>
          l.businessId === businessId &&
          l.scope === input.scope &&
          (input.scope === 'business' || l.userId === userId),
      );

      const saved: SavedDashboardLayout = {
        id: prevMatch?.id ?? `dl-${input.scope}-${Date.now()}`,
        businessId,
        scope: input.scope,
        userId: input.scope === 'user' ? userId : undefined,
        name: cleanName,
        schemaVersion: 1,
        layout: check.data,
        updatedAt: now,
      };

      const others = existing.filter((l) => l.id !== saved.id);
      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: now,
        category: 'menu',
        title: `Saved ${input.scope} dashboard layout: ${cleanName}`,
        detail: `${check.data.content.length} widget block(s)`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        dashboardLayouts: [saved, ...others],
        activities: [activity, ...snap.activities],
      });

      return okResult(saved);
    },

    async resetLayout(
      businessId: string,
      userId: string,
      scope: DashboardLayoutScope,
    ): Promise<ServiceResult<{ reset: boolean }>> {
      const snap = demoRepository.loadSnapshot();
      const remaining = (snap.dashboardLayouts ?? []).filter(
        (l) =>
          !(
            l.businessId === businessId &&
            l.scope === scope &&
            (scope === 'business' || l.userId === userId)
          ),
      );
      demoRepository.saveSnapshot({
        ...snap,
        dashboardLayouts: remaining,
      });
      return okResult({ reset: true });
    },
  },

  billing: {
    async getBillingSummary(
      businessId: string,
      branchCount: number,
      seatCount: number,
    ): Promise<ServiceResult<BusinessBillingSummary>> {
      const snap = demoRepository.loadSnapshot();
      const nowIso = new Date().toISOString();
      const trialEndIso = new Date(Date.now() + 14 * 86_400_000).toISOString();
      const sub: BusinessSubscription = (snap.subscriptions ?? []).find(
        (s) => s.businessId === businessId,
      ) ?? {
        id: `sub-fallback-${businessId}`,
        businessId,
        planCode: 'starter',
        planName: 'Starter',
        status: 'trialing',
        billingCycle: 'monthly',
        billableBranches: Math.max(1, branchCount),
        billableSeats: Math.max(1, seatCount),
        externalProvider: 'manual_sandbox',
        externalCustomerId: businessId,
        currentPeriodStart: nowIso,
        currentPeriodEnd: trialEndIso,
        trialEndsAt: trialEndIso,
        cancelAtPeriodEnd: false,
        updatedAt: nowIso,
      };

      const wallet: CreditWallet = (snap.creditWallets ?? []).find(
        (w) => w.businessId === businessId,
      ) ?? {
        id: `wal-fallback-${businessId}`,
        businessId,
        balanceCredits: 0,
        currencyCode: 'INR',
        autoTopupEnabled: false,
        updatedAt: nowIso,
      };

      const walletTransactions = (snap.walletTransactions ?? [])
        .filter((tx) => tx.businessId === businessId)
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );

      const invoices = (snap.saasInvoices ?? [])
        .filter((inv) => inv.businessId === businessId)
        .sort(
          (a, b) =>
            new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime(),
        );

      return okResult({
        plans: SAAS_PLAN_CATALOG,
        entitlements: SAAS_ENTITLEMENT_MATRIX,
        subscription: sub,
        usage: {
          activeBranches: branchCount,
          allocatedSeats: seatCount,
        },
        wallet,
        walletTransactions,
        invoices,
        canManageBilling: true,
      });
    },

    async checkEntitlement(
      businessId: string,
      featureKey: EntitlementKey,
      branchCount: number,
      seatCount: number,
    ): Promise<ServiceResult<EntitlementEvaluation>> {
      const summary = await this.getBillingSummary(
        businessId,
        branchCount,
        seatCount,
      );
      if (!summary.data) {
        return errResult('NOT_FOUND', 'Unable to resolve business subscription.');
      }
      return okResult(
        evaluateBusinessEntitlement({
          subscription: summary.data.subscription,
          plans: summary.data.plans,
          entitlements: summary.data.entitlements,
          featureKey,
          activeBranches: branchCount,
          allocatedSeats: seatCount,
        }),
      );
    },

    async changePlan(
      businessId: string,
      actorName: string,
      branchCount: number,
      seatCount: number,
      rawInput: SubscriptionPlanChangeInput,
    ) {
      const parsed = billingPlanChangeSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid subscription change input.',
        );
      }

      const plan = SAAS_PLAN_CATALOG.find((p) => p.code === parsed.data.planCode);
      if (!plan) {
        return errResult('NOT_FOUND', 'Target SaaS plan not found.');
      }

      const snap = demoRepository.loadSnapshot();
      const now = new Date();
      const nowIso = now.toISOString();
      const effBranches = Math.max(
        1,
        branchCount,
        parsed.data.billableBranches ?? branchCount,
      );
      const effSeats = Math.max(
        1,
        seatCount,
        parsed.data.billableSeats ?? seatCount,
      );

      const estimate = calculateSubscriptionEstimate({
        plan,
        billingCycle: parsed.data.billingCycle,
        billableBranches: effBranches,
        billableSeats: effSeats,
      });

      const periodEndIso = new Date(
        now.getTime() + estimate.months * 30 * 86_400_000,
      ).toISOString();

      const prevSub = (snap.subscriptions ?? []).find(
        (s) => s.businessId === businessId,
      );
      const updatedSub: BusinessSubscription = {
        id: prevSub?.id ?? `sub-${Date.now()}`,
        businessId,
        planCode: plan.code,
        planName: plan.name,
        status: 'active',
        billingCycle: parsed.data.billingCycle,
        billableBranches: effBranches,
        billableSeats: effSeats,
        externalProvider: parsed.data.externalProvider ?? 'manual_sandbox',
        externalCustomerId: businessId,
        externalSubscriptionId:
          parsed.data.externalProvider === 'lago'
            ? `lago_sub_${businessId}_${Date.now().toString().slice(-4)}`
            : prevSub?.externalSubscriptionId,
        currentPeriodStart: nowIso,
        currentPeriodEnd: periodEndIso,
        cancelAtPeriodEnd: false,
        updatedAt: nowIso,
      };

      const prevWallet = (snap.creditWallets ?? []).find(
        (w) => w.businessId === businessId,
      );
      const walletId = prevWallet?.id ?? `wal-${Date.now()}`;
      const nextBalance = Math.max(
        prevWallet?.balanceCredits ?? 0,
        plan.includedAiCredits,
      );
      const updatedWallet: CreditWallet = {
        id: walletId,
        businessId,
        balanceCredits: nextBalance,
        currencyCode: 'INR',
        autoTopupEnabled: prevWallet?.autoTopupEnabled ?? false,
        updatedAt: nowIso,
      };

      const nextWalletTx = [...(snap.walletTransactions ?? [])];
      if (plan.includedAiCredits > 0) {
        nextWalletTx.unshift({
          id: `wtx-${Date.now()}`,
          businessId,
          walletId,
          txType: 'grant',
          creditsDelta: plan.includedAiCredits,
          referenceId: updatedSub.id,
          description: `${plan.name} plan credit grant`,
          createdAt: nowIso,
        });
      }

      const invNumber = `FDS-SAAS-${nowIso.slice(0, 7).replace('-', '')}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
      const uniqueInvSuffix =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().slice(0, 12)
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const invoice: SaasInvoice = {
        id: `inv-saas-${uniqueInvSuffix}`,
        businessId,
        subscriptionId: updatedSub.id,
        invoiceNumber: invNumber,
        externalProvider: updatedSub.externalProvider,
        externalInvoiceId:
          updatedSub.externalProvider === 'lago'
            ? `lago_inv_${Date.now().toString().slice(-6)}`
            : undefined,
        periodStart: nowIso,
        periodEnd: periodEndIso,
        baseAmountInr: estimate.baseAmountInr,
        branchAddonInr: estimate.branchAddonInr,
        seatAddonInr: estimate.seatAddonInr,
        usageAmountInr: 0,
        taxGstInr: estimate.taxGstInr,
        totalInr: estimate.totalInr,
        status: 'finalized',
        issuedAt: nowIso,
      };

      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: nowIso,
        category: 'billing',
        title: `Updated SaaS subscription to ${plan.name} (${parsed.data.billingCycle})`,
        detail: `Invoice ${invNumber} · ₹${estimate.totalInr.toFixed(2)} (incl. 18% GST)`,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        subscriptions: [
          updatedSub,
          ...(snap.subscriptions ?? []).filter((s) => s.businessId !== businessId),
        ],
        creditWallets: [
          updatedWallet,
          ...(snap.creditWallets ?? []).filter((w) => w.businessId !== businessId),
        ],
        walletTransactions: nextWalletTx,
        saasInvoices: [invoice, ...(snap.saasInvoices ?? [])],
        activities: [activity, ...snap.activities],
      });

      return okResult({
        subscription: updatedSub,
        invoice,
        wallet: updatedWallet,
      });
    },

    async topUpWallet(
      businessId: string,
      actorName: string,
      rawInput: WalletTopUpInput,
    ) {
      const parsed = walletTopUpSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid wallet top-up input.',
        );
      }

      const snap = demoRepository.loadSnapshot();
      const nowIso = new Date().toISOString();
      const prevWallet = (snap.creditWallets ?? []).find(
        (w) => w.businessId === businessId,
      );
      const walletId = prevWallet?.id ?? `wal-${Date.now()}`;
      const updatedWallet: CreditWallet = {
        id: walletId,
        businessId,
        balanceCredits:
          Math.round(((prevWallet?.balanceCredits ?? 0) + parsed.data.credits) * 100) /
          100,
        currencyCode: 'INR',
        autoTopupEnabled: prevWallet?.autoTopupEnabled ?? false,
        updatedAt: nowIso,
      };

      const tx: CreditWalletTransaction = {
        id: `wtx-${Date.now()}`,
        businessId,
        walletId,
        txType: 'topup',
        creditsDelta: parsed.data.credits,
        referenceId: `topup-${Date.now().toString().slice(-5)}`,
        description: parsed.data.reason,
        createdAt: nowIso,
      };

      const primaryBranch = snap.orders[0]?.branchId ?? 'br-blr-ind';
      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId,
        branchId: primaryBranch,
        timestamp: nowIso,
        category: 'billing',
        title: `Topped up ${parsed.data.credits} SaaS billing credits`,
        detail: parsed.data.reason,
        actor: actorName,
      };

      demoRepository.saveSnapshot({
        ...snap,
        creditWallets: [
          updatedWallet,
          ...(snap.creditWallets ?? []).filter((w) => w.businessId !== businessId),
        ],
        walletTransactions: [tx, ...(snap.walletTransactions ?? [])],
        activities: [activity, ...snap.activities],
      });

      return okResult({ wallet: updatedWallet, transaction: tx });
    },
  },

  activities: {
    async listActivities(
      _businessId: string,
      branchIds: string[],
      limit = 20,
    ): Promise<ServiceResult<ActivityEvent[]>> {
      const snap = demoRepository.loadSnapshot();
      const branchSet = new Set(branchIds);
      const list = snap.activities
        .filter((a) => branchSet.has(a.branchId))
        .sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
        )
        .slice(0, limit);
      return okResult(list);
    },
  },
};
