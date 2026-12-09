import { demoRepository } from '../../demoRepository';
import {
  cancelOrderSchema,
  ingredientInputSchema,
  placeOrderSchema,
  productInputSchema,
  recipeUpsertSchema,
  refundOrderSchema,
  settleOrderPaymentSchema,
  stockAdjustmentSchema,
  updateOrderItemKitchenStatusSchema,
} from '../../validation/schemas';
import type {
  ActivityEvent,
  Business,
  FulfillmentStatus,
  Ingredient,
  KitchenStatus,
  Order,
  OrderLifecycleStatus,
  OrderStatusHistoryEntry,
  PaymentMethod,
  PaymentStatus,
  Product,
  Recipe,
  StockAdjustment,
  StockMovement,
} from '../../../types/domain';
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
  IngredientCreateInput,
  IngredientFilterQuery,
  IWorkspaceRepositories,
  OrderCreateInput,
  OrderFilterQuery,
  OrderRefundInput,
  ProductFilterQuery,
  ProductUpsertInput,
  RecipeUpsertInput,
  StockAdjustmentInput,
  StockMovementFilterQuery,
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
