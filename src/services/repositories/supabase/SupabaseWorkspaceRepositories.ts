import { getSupabaseClient } from '../../../lib/supabase';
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
  BusinessType,
  FulfillmentStatus,
  Ingredient,
  IngredientCategory,
  KitchenStation,
  KitchenStatus,
  Order,
  OrderLifecycleStatus,
  OrderStatusHistoryEntry,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  Product,
  ProductImagePreset,
  Recipe,
  StockAdjustment,
  StockMovement,
  StockMovementType,
  StockUnit,
  TaxCategory,
} from '../../../types/domain';
import { getTaxRate } from '../../../utils/format';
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
import { mapSupabaseError, withRetry } from './retry';

interface SupabaseOrderRow {
  id: string;
  order_number: string;
  business_id: string;
  branch_id: string;
  created_at: string;
  updated_at?: string | null;
  order_type: string;
  channel_label: string;
  table_or_ref: string | null;
  customer_name: string | null;
  idempotency_key: string | null;
  order_status: string | null;
  fulfillment_status: string | null;
  subtotal: number | string;
  tax_amount: number | string;
  discount_amount: number | string;
  total_amount: number | string;
  payment_status: string;
  kitchen_status: string;
  order_items?: Array<{
    id: string;
    product_id: string;
    product_name: string;
    sku: string;
    station_name: string;
    quantity: number;
    unit_price: number | string;
    tax_rate: number | string;
    variant_name: string | null;
    variant_delta: number | string | null;
    special_instructions: string | null;
    item_kitchen_status?: string | null;
    order_item_modifiers?: Array<{ name: string; price: number | string }>;
  }>;
  payments?: Array<{ method: string; status: string; amount: number | string }>;
  refunds?: Array<{ amount: number | string; status: string }>;
  order_status_history?: Array<{
    id: string;
    status_domain: string;
    from_status: string | null;
    to_status: string;
    reason: string | null;
    created_at: string;
  }>;
}

function mapSupabaseOrderRow(row: SupabaseOrderRow): Order {
  const refundsTotal = Array.isArray(row.refunds)
    ? row.refunds
        .filter((r) => r.status === 'processed')
        .reduce((sum, r) => sum + Number(r.amount), 0)
    : 0;

  const latestPayment = Array.isArray(row.payments) ? row.payments[0] : undefined;
  const statusHistory: OrderStatusHistoryEntry[] = Array.isArray(
    row.order_status_history,
  )
    ? [...row.order_status_history]
        .sort(
          (a, b) =>
            new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
        )
        .map((h) => ({
          id: h.id,
          domain: (h.status_domain === 'order' ||
          h.status_domain === 'kitchen' ||
          h.status_domain === 'payment' ||
          h.status_domain === 'fulfillment'
            ? h.status_domain
            : 'order') as OrderStatusHistoryEntry['domain'],
          fromStatus: h.from_status ?? undefined,
          toStatus: h.to_status,
          reason: h.reason ?? undefined,
          timestamp: h.created_at,
        }))
    : [];

  return {
    id: row.id,
    orderNumber: row.order_number,
    businessId: row.business_id,
    branchId: row.branch_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at,
    orderType: row.order_type as OrderType,
    channelLabel: row.channel_label,
    tableOrRef: row.table_or_ref ?? undefined,
    customerName: row.customer_name ?? undefined,
    idempotencyKey: row.idempotency_key ?? undefined,
    orderStatus: (row.order_status as OrderLifecycleStatus) ?? 'confirmed',
    fulfillmentStatus: (row.fulfillment_status as FulfillmentStatus) ?? 'pending',
    subtotal: Number(row.subtotal),
    taxAmount: Number(row.tax_amount),
    discountAmount: Number(row.discount_amount),
    totalAmount: Number(row.total_amount),
    refundedAmount: Math.round(refundsTotal * 100) / 100,
    paymentStatus: row.payment_status as PaymentStatus,
    paymentMethod: latestPayment?.method
      ? (latestPayment.method as PaymentMethod)
      : undefined,
    kitchenStatus: row.kitchen_status as KitchenStatus,
    statusHistory,
    items: Array.isArray(row.order_items)
      ? row.order_items.map((item) => ({
          id: item.id,
          productId: item.product_id,
          productName: item.product_name,
          sku: item.sku,
          station: item.station_name as KitchenStation,
          quantity: item.quantity,
          unitPrice: Number(item.unit_price),
          taxRate: Number(item.tax_rate),
          variantName: item.variant_name ?? undefined,
          variantDelta: Number(item.variant_delta ?? 0),
          specialInstructions: item.special_instructions ?? undefined,
          itemKitchenStatus: (item.item_kitchen_status as KitchenStatus) ?? undefined,
          addons: Array.isArray(item.order_item_modifiers)
            ? item.order_item_modifiers.map((m) => ({
                name: m.name,
                price: Number(m.price),
              }))
            : [],
        }))
      : [],
  };
}

async function fetchSupabaseOrderById(
  orderId: string,
): Promise<ServiceResult<Order>> {
  const client = getSupabaseClient();
  if (!client) {
    return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
  }

  return withRetry(async () => {
    const { data, error } = await client
      .from('orders')
      .select(
        'id, order_number, business_id, branch_id, created_at, updated_at, order_type, channel_label, table_or_ref, customer_name, idempotency_key, order_status, fulfillment_status, subtotal, tax_amount, discount_amount, total_amount, payment_status, kitchen_status, order_items(id, product_id, product_name, sku, station_name, quantity, unit_price, tax_rate, variant_name, variant_delta, special_instructions, item_kitchen_status, order_item_modifiers(name, price)), payments(method, status, amount), refunds(amount, status), order_status_history(id, status_domain, from_status, to_status, reason, created_at)',
      )
      .eq('id', orderId)
      .single();

    if (error || !data) {
      return {
        data: null,
        error: mapSupabaseError(error, 'Order could not be loaded.'),
      };
    }

    return okResult(mapSupabaseOrderRow(data as unknown as SupabaseOrderRow));
  });
}

function slugifyCategory(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/**
 * Production Supabase repository implementation.
 * Never falls back silently to demo fixtures when requests fail.
 */
export const supabaseWorkspaceRepositories: IWorkspaceRepositories = {
  mode: 'supabase',

  menu: {
    async listProducts(
      businessId: string,
      query: ProductFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<Product>>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const page = Math.max(1, query.page ?? 1);
      const pageSize = Math.max(1, Math.min(200, query.pageSize ?? 100));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      return withRetry(async () => {
        let req = client
          .from('products')
          .select(
            'id, business_id, name, description, sku, base_price, cost_price, tax_category, default_station_name, image_path, image_preset, is_active, updated_at, categories(name), product_variants(id, name, price_delta, sort_order), product_modifiers(id, name, price, sort_order)',
            { count: 'exact' },
          )
          .eq('business_id', businessId)
          .is('deleted_at', null)
          .order('updated_at', { ascending: false })
          .range(from, to);

        if (query.availability === 'available') {
          req = req.eq('is_active', true);
        } else if (query.availability === 'unavailable') {
          req = req.eq('is_active', false);
        }

        const q = (query.search ?? '').trim();
        if (q) {
          req = req.or(`name.ilike.%${q}%,sku.ilike.%${q}%`);
        }

        const { data, count, error } = await req;
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to fetch menu products.'),
          };
        }

        const items: Product[] = (data ?? []).map((row) => {
          const catRel = Array.isArray(row.categories)
            ? row.categories[0]
            : row.categories;
          const variants = Array.isArray(row.product_variants)
            ? row.product_variants.map((v) => ({
                id: v.id,
                name: v.name,
                priceDelta: Number(v.price_delta),
              }))
            : [];
          const addons = Array.isArray(row.product_modifiers)
            ? row.product_modifiers.map((m) => ({
                id: m.id,
                name: m.name,
                price: Number(m.price),
              }))
            : [];

          return {
            id: row.id,
            businessId: row.business_id,
            name: row.name,
            description: row.description ?? '',
            category: catRel?.name ?? 'General',
            sku: row.sku,
            price: Number(row.base_price),
            costPrice: Number(row.cost_price ?? 0),
            taxCategory: row.tax_category as TaxCategory,
            available: Boolean(row.is_active),
            station: row.default_station_name as KitchenStation,
            imageUrl: row.image_path ?? undefined,
            imagePreset: row.image_preset as ProductImagePreset,
            variants,
            addons,
            updatedAt: row.updated_at,
          };
        });

        return okResult({
          items,
          totalCount: count ?? items.length,
          page,
          pageSize,
        });
      });
    },

    async createProduct(
      businessId: string,
      _branchId: string,
      _actorName: string,
      rawInput: ProductUpsertInput,
    ): Promise<ServiceResult<Product>> {
      const parsed = productInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid product input.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const slug = slugifyCategory(parsed.data.category) || 'general';
      const { data: catRow, error: catErr } = await client
        .from('categories')
        .upsert(
          { business_id: businessId, name: parsed.data.category, slug },
          { onConflict: 'business_id,slug' },
        )
        .select('id')
        .single();

      if (catErr || !catRow) {
        return {
          data: null,
          error: mapSupabaseError(catErr, 'Failed to resolve product category.'),
        };
      }

      const { data: prodRow, error: prodErr } = await client
        .from('products')
        .insert({
          business_id: businessId,
          category_id: catRow.id,
          name: parsed.data.name,
          description: parsed.data.description,
          sku: parsed.data.sku,
          base_price: parsed.data.price,
          cost_price: parsed.data.costPrice,
          tax_category: parsed.data.taxCategory,
          tax_rate: getTaxRate(parsed.data.taxCategory),
          default_station_name: parsed.data.station,
          image_path: parsed.data.imageUrl ?? null,
          image_preset: parsed.data.imagePreset,
          is_active: parsed.data.available,
        })
        .select('id, updated_at')
        .single();

      if (prodErr || !prodRow) {
        return {
          data: null,
          error: mapSupabaseError(prodErr, 'Failed to create menu product.'),
        };
      }

      if (parsed.data.variants.length > 0) {
        await client.from('product_variants').insert(
          parsed.data.variants.map((v, idx) => ({
            business_id: businessId,
            product_id: prodRow.id,
            name: v.name,
            price_delta: v.priceDelta,
            sort_order: idx,
          })),
        );
      }

      if (parsed.data.addons.length > 0) {
        await client.from('product_modifiers').insert(
          parsed.data.addons.map((a, idx) => ({
            business_id: businessId,
            product_id: prodRow.id,
            name: a.name,
            price: a.price,
            sort_order: idx,
          })),
        );
      }

      return okResult({
        ...parsed.data,
        id: prodRow.id,
        businessId,
        updatedAt: prodRow.updated_at,
      });
    },

    async updateProduct(
      businessId: string,
      _branchId: string,
      _actorName: string,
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

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const slug = slugifyCategory(parsed.data.category) || 'general';
      const { data: catRow, error: catErr } = await client
        .from('categories')
        .upsert(
          { business_id: businessId, name: parsed.data.category, slug },
          { onConflict: 'business_id,slug' },
        )
        .select('id')
        .single();

      if (catErr || !catRow) {
        return {
          data: null,
          error: mapSupabaseError(catErr, 'Failed to resolve product category.'),
        };
      }

      const { data: updatedRow, error: updErr } = await client
        .from('products')
        .update({
          category_id: catRow.id,
          name: parsed.data.name,
          description: parsed.data.description,
          sku: parsed.data.sku,
          base_price: parsed.data.price,
          cost_price: parsed.data.costPrice,
          tax_category: parsed.data.taxCategory,
          tax_rate: getTaxRate(parsed.data.taxCategory),
          default_station_name: parsed.data.station,
          image_path: parsed.data.imageUrl ?? null,
          image_preset: parsed.data.imagePreset,
          is_active: parsed.data.available,
        })
        .eq('id', productId)
        .eq('business_id', businessId)
        .select('id, updated_at')
        .single();

      if (updErr || !updatedRow) {
        return {
          data: null,
          error: mapSupabaseError(updErr, 'Failed to update product.'),
        };
      }

      await client.from('product_variants').delete().eq('product_id', productId);
      if (parsed.data.variants.length > 0) {
        await client.from('product_variants').insert(
          parsed.data.variants.map((v, idx) => ({
            business_id: businessId,
            product_id: productId,
            name: v.name,
            price_delta: v.priceDelta,
            sort_order: idx,
          })),
        );
      }

      await client.from('product_modifiers').delete().eq('product_id', productId);
      if (parsed.data.addons.length > 0) {
        await client.from('product_modifiers').insert(
          parsed.data.addons.map((a, idx) => ({
            business_id: businessId,
            product_id: productId,
            name: a.name,
            price: a.price,
            sort_order: idx,
          })),
        );
      }

      return okResult({
        ...parsed.data,
        id: productId,
        businessId,
        updatedAt: updatedRow.updated_at,
      });
    },

    async toggleAvailability(
      businessId: string,
      _branchId: string,
      _actorName: string,
      productId: string,
    ): Promise<ServiceResult<Product>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data: current, error: readErr } = await client
        .from('products')
        .select('id, is_active')
        .eq('id', productId)
        .eq('business_id', businessId)
        .single();

      if (readErr || !current) {
        return {
          data: null,
          error: mapSupabaseError(readErr, 'Product not found.'),
        };
      }

      const { error: updErr } = await client
        .from('products')
        .update({ is_active: !current.is_active })
        .eq('id', productId)
        .eq('business_id', businessId);

      if (updErr) {
        return {
          data: null,
          error: mapSupabaseError(updErr, 'Failed to toggle availability.'),
        };
      }

      const refreshed = await this.listProducts(businessId, { pageSize: 200 });
      const found = refreshed.data?.items.find((p) => p.id === productId);
      if (!found) {
        return errResult('NOT_FOUND', 'Updated product not found.');
      }
      return okResult(found);
    },
  },

  inventory: {
    async listIngredients(
      businessId: string,
      branchIds: string[],
      query: IngredientFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<Ingredient>>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) {
        return okResult({ items: [], totalCount: 0, page: 1, pageSize: 50 });
      }

      const page = Math.max(1, query.page ?? 1);
      const pageSize = Math.max(1, Math.min(200, query.pageSize ?? 100));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      return withRetry(async () => {
        const { data, count, error } = await client
          .from('stock_balances')
          .select(
            'id, branch_id, quantity, reorder_threshold, unit_cost, last_restocked_at, updated_at, ingredients!inner(id, name, sku, category, unit)',
            { count: 'exact' },
          )
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .range(from, to);

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load branch stock.'),
          };
        }

        const items: Ingredient[] = (data ?? []).map((row) => {
          const ing = Array.isArray(row.ingredients)
            ? row.ingredients[0]
            : row.ingredients;
          return {
            id: row.id,
            ingredientId: ing?.id,
            branchId: row.branch_id,
            name: ing?.name ?? 'Ingredient',
            sku: ing?.sku ?? '',
            category: (ing?.category ?? 'Dairy') as IngredientCategory,
            quantity: Number(row.quantity),
            unit: (ing?.unit ?? 'kg') as StockUnit,
            reorderThreshold: Number(row.reorder_threshold),
            unitCost: Number(row.unit_cost),
            lastRestockedAt: row.last_restocked_at ?? row.updated_at,
          };
        });

        return okResult({
          items,
          totalCount: count ?? items.length,
          page,
          pageSize,
        });
      });
    },

    async listAdjustments(
      businessId: string,
      branchIds: string[],
      limit = 50,
    ): Promise<ServiceResult<StockAdjustment[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) return okResult([]);

      return withRetry(async () => {
        const { data, error } = await client
          .from('stock_adjustments')
          .select(
            'id, branch_id, ingredient_id, adjustment_mode, previous_qty, new_qty, reason, created_at, ingredients(name, unit), profiles(full_name)',
          )
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .order('created_at', { ascending: false })
          .limit(limit);

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load stock adjustments.'),
          };
        }

        const items: StockAdjustment[] = (data ?? []).map((row) => {
          const ing = Array.isArray(row.ingredients)
            ? row.ingredients[0]
            : row.ingredients;
          const prof = Array.isArray(row.profiles)
            ? row.profiles[0]
            : row.profiles;
          const prev = Number(row.previous_qty);
          const next = Number(row.new_qty);
          return {
            id: row.id,
            branchId: row.branch_id,
            ingredientId: row.ingredient_id,
            ingredientName: ing?.name ?? 'Ingredient',
            type: row.adjustment_mode,
            previousQty: prev,
            deltaQty: Math.round((next - prev) * 1000) / 1000,
            newQty: next,
            unit: (ing?.unit ?? 'kg') as StockUnit,
            reason: row.reason,
            actor: prof?.full_name ?? 'Staff',
            timestamp: row.created_at,
          };
        });

        return okResult(items);
      });
    },

    async listMovements(
      businessId: string,
      branchIds: string[],
      query: StockMovementFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<StockMovement>>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) {
        return okResult({ items: [], totalCount: 0, page: 1, pageSize: 25 });
      }

      const page = Math.max(1, query.page ?? 1);
      const pageSize = Math.max(1, Math.min(200, query.pageSize ?? 25));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      return withRetry(async () => {
        let req = client
          .from('stock_movements')
          .select(
            'id, business_id, branch_id, ingredient_id, movement_type, quantity_delta, unit, balance_after, reference_type, reference_id, notes, created_at, ingredients(name, sku), profiles(full_name)',
            { count: 'exact' },
          )
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .order('created_at', { ascending: false })
          .range(from, to);

        if (query.movementType && query.movementType !== 'All') {
          req = req.eq('movement_type', query.movementType);
        }

        const q = (query.search ?? '').trim();
        if (q) {
          req = req.ilike('notes', `%${q}%`);
        }

        const { data, count, error } = await req;
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load stock movement ledger.'),
          };
        }

        const items: StockMovement[] = (data ?? []).map((row) => {
          const ing = Array.isArray(row.ingredients)
            ? row.ingredients[0]
            : row.ingredients;
          const prof = Array.isArray(row.profiles)
            ? row.profiles[0]
            : row.profiles;
          return {
            id: row.id,
            businessId: row.business_id,
            branchId: row.branch_id,
            ingredientId: row.ingredient_id,
            ingredientName: ing?.name ?? 'Ingredient',
            sku: ing?.sku ?? '',
            movementType: row.movement_type as StockMovementType,
            quantityDelta: Number(row.quantity_delta),
            unit: row.unit as StockUnit,
            balanceAfter: Number(row.balance_after),
            referenceType: row.reference_type ?? undefined,
            referenceId: row.reference_id ?? undefined,
            notes: row.notes ?? undefined,
            actor: prof?.full_name ?? 'System',
            timestamp: row.created_at,
          };
        });

        return okResult({
          items,
          totalCount: count ?? items.length,
          page,
          pageSize,
        });
      });
    },

    async listRecipes(businessId: string): Promise<ServiceResult<Recipe[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      return withRetry(async () => {
        const { data, error } = await client
          .from('recipes')
          .select(
            'id, business_id, product_id, variant_id, yield_qty, notes, updated_at, products(name, sku), product_variants(name), recipe_items(id, ingredient_id, quantity, unit, wastage_pct, ingredients(name, sku))',
          )
          .eq('business_id', businessId)
          .order('updated_at', { ascending: false });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load product recipes.'),
          };
        }

        const recipes: Recipe[] = (data ?? []).map((row) => {
          const prod = Array.isArray(row.products)
            ? row.products[0]
            : row.products;
          const variant = Array.isArray(row.product_variants)
            ? row.product_variants[0]
            : row.product_variants;
          return {
            id: row.id,
            businessId: row.business_id,
            productId: row.product_id,
            productName: prod?.name ?? 'Product',
            productSku: prod?.sku ?? '',
            variantId: row.variant_id ?? undefined,
            variantName: variant?.name ?? undefined,
            yieldQty: Number(row.yield_qty),
            notes: row.notes ?? undefined,
            updatedAt: row.updated_at,
            items: Array.isArray(row.recipe_items)
              ? row.recipe_items.map((item) => {
                  const ing = Array.isArray(item.ingredients)
                    ? item.ingredients[0]
                    : item.ingredients;
                  return {
                    id: item.id,
                    ingredientId: item.ingredient_id,
                    ingredientName: ing?.name ?? 'Ingredient',
                    ingredientSku: ing?.sku ?? '',
                    quantity: Number(item.quantity),
                    unit: item.unit as StockUnit,
                    wastagePct: Number(item.wastage_pct),
                  };
                })
              : [],
          };
        });

        return okResult(recipes);
      });
    },

    async upsertRecipe(
      businessId: string,
      _branchId: string,
      _actorName: string,
      rawInput: RecipeUpsertInput,
    ): Promise<ServiceResult<Recipe>> {
      const parsed = recipeUpsertSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid recipe specification.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('upsert_product_recipe', {
        p_business_id: businessId,
        p_product_id: parsed.data.productId,
        p_variant_id: parsed.data.variantId ?? null,
        p_yield_qty: parsed.data.yieldQty,
        p_notes: parsed.data.notes ?? null,
        p_items: parsed.data.items.map((item) => ({
          ingredient_id: item.ingredientId,
          quantity: item.quantity,
          unit: item.unit,
          wastage_pct: item.wastagePct,
        })),
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to save product recipe.'),
        };
      }

      const refreshed = await this.listRecipes(businessId);
      const saved = refreshed.data?.find(
        (r) => r.id === (data as { id: string }).id,
      );
      if (!saved) {
        return errResult('NOT_FOUND', 'Saved recipe could not be reloaded.');
      }
      return okResult(saved);
    },

    async deleteRecipe(
      _businessId: string,
      _branchId: string,
      _actorName: string,
      recipeId: string,
    ): Promise<ServiceResult<{ id: string }>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('delete_product_recipe', {
        p_recipe_id: recipeId,
      });

      if (error) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to delete product recipe.'),
        };
      }

      return okResult({ id: (data as string) || recipeId });
    },

    async updateBusinessStockPolicy(
      businessId: string,
      allowNegativeStock: boolean,
    ): Promise<ServiceResult<Business>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client
        .from('businesses')
        .update({ negative_stock_allowed: allowNegativeStock })
        .eq('id', businessId)
        .select('id, name, legal_name, gstin, business_type, negative_stock_allowed')
        .single();

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(
            error,
            'Failed to update negative stock policy.',
          ),
        };
      }

      return okResult({
        id: data.id,
        name: data.name,
        legalName: data.legal_name,
        gstin: data.gstin ?? '',
        type: data.business_type as BusinessType,
        negativeStockAllowed: Boolean(data.negative_stock_allowed),
      });
    },

    async addIngredient(
      businessId: string,
      defaultBranchId: string,
      _actorName: string,
      rawInput: IngredientCreateInput,
    ): Promise<ServiceResult<Ingredient>> {
      const parsed = ingredientInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid ingredient input.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const targetBranchId = parsed.data.branchId ?? defaultBranchId;
      const { data, error } = await client.rpc('create_branch_ingredient', {
        p_business_id: businessId,
        p_branch_id: targetBranchId,
        p_name: parsed.data.name,
        p_sku: parsed.data.sku,
        p_category: parsed.data.category,
        p_quantity: parsed.data.quantity,
        p_unit: parsed.data.unit,
        p_reorder_threshold: parsed.data.reorderThreshold,
        p_unit_cost: parsed.data.unitCost,
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to create ingredient.'),
        };
      }

      return okResult({
        id: row.stock_balance_id,
        ingredientId: row.ingredient_id,
        branchId: row.branch_id,
        name: row.name,
        sku: row.sku,
        category: row.category as IngredientCategory,
        quantity: Number(row.quantity),
        unit: row.unit as StockUnit,
        reorderThreshold: Number(row.reorder_threshold),
        unitCost: Number(row.unit_cost),
        lastRestockedAt: row.last_restocked_at,
      });
    },

    async adjustStock(
      businessId: string,
      _actorName: string,
      rawInput: StockAdjustmentInput,
    ): Promise<ServiceResult<{ ingredient: Ingredient; adjustment: StockAdjustment }>> {
      const parsed = stockAdjustmentSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid stock adjustment.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('adjust_branch_stock', {
        p_stock_balance_id: parsed.data.ingredientId,
        p_adjustment_mode: parsed.data.type,
        p_movement_type: parsed.data.movementType ?? 'manual_adjustment',
        p_amount: parsed.data.amount,
        p_reason: parsed.data.reason || 'Manual stock adjustment',
      });

      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to adjust stock.'),
        };
      }

      const refreshed = await this.listIngredients(businessId, [row.branch_id], {
        pageSize: 200,
      });
      const updatedIngredient = refreshed.data?.items.find(
        (i) => i.id === row.stock_balance_id,
      );
      if (!updatedIngredient) {
        return errResult('NOT_FOUND', 'Updated ingredient could not be reloaded.');
      }

      return okResult({
        ingredient: updatedIngredient,
        adjustment: {
          id: row.adjustment_id,
          branchId: row.branch_id,
          ingredientId: row.ingredient_id,
          ingredientName: updatedIngredient.name,
          type: parsed.data.type,
          movementType: parsed.data.movementType,
          previousQty: Number(row.previous_qty),
          deltaQty: Number(row.delta_qty),
          newQty: Number(row.new_qty),
          unit: row.unit as StockUnit,
          reason: row.reason,
          actor: 'Staff',
          timestamp: row.created_at,
        },
      });
    },
  },

  orders: {
    async listOrders(
      businessId: string,
      branchIds: string[],
      query: OrderFilterQuery = {},
    ): Promise<ServiceResult<PaginatedResult<Order>>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) {
        return okResult({ items: [], totalCount: 0, page: 1, pageSize: 50 });
      }

      const page = Math.max(1, query.page ?? 1);
      const pageSize = Math.max(1, Math.min(200, query.pageSize ?? 50));
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      return withRetry(async () => {
        let req = client
          .from('orders')
          .select(
            'id, order_number, business_id, branch_id, created_at, updated_at, order_type, channel_label, table_or_ref, customer_name, idempotency_key, order_status, fulfillment_status, subtotal, tax_amount, discount_amount, total_amount, payment_status, kitchen_status, order_items(id, product_id, product_name, sku, station_name, quantity, unit_price, tax_rate, variant_name, variant_delta, special_instructions, item_kitchen_status, order_item_modifiers(name, price)), payments(method, status, amount), refunds(amount, status), order_status_history(id, status_domain, from_status, to_status, reason, created_at)',
            { count: 'exact' },
          )
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .order('created_at', { ascending: false })
          .range(from, to);

        if (query.kitchenStatus && query.kitchenStatus !== 'All') {
          req = req.eq('kitchen_status', query.kitchenStatus);
        }
        if (query.orderType && query.orderType !== 'All') {
          req = req.eq('order_type', query.orderType);
        }

        const q = (query.search ?? '').trim();
        if (q) {
          req = req.or(`order_number.ilike.%${q}%,customer_name.ilike.%${q}%`);
        }

        const { data, count, error } = await req;
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to fetch orders.'),
          };
        }

        const items: Order[] = ((data ?? []) as unknown as SupabaseOrderRow[]).map(
          mapSupabaseOrderRow,
        );

        return okResult({
          items,
          totalCount: count ?? items.length,
          page,
          pageSize,
        });
      });
    },

    async getOrderById(orderId: string): Promise<ServiceResult<Order>> {
      return fetchSupabaseOrderById(orderId);
    },

    async placeOrder(
      businessId: string,
      branchId: string,
      _actorName: string,
      rawInput: OrderCreateInput,
    ): Promise<ServiceResult<Order>> {
      const parsed = placeOrderSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid order payload.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const idempotencyKey =
        parsed.data.idempotencyKey?.trim() || crypto.randomUUID();

      const { data, error } = await client.rpc('create_pos_order', {
        p_business_id: businessId,
        p_branch_id: branchId,
        p_idempotency_key: idempotencyKey,
        p_order_type: parsed.data.orderType,
        p_channel_label: parsed.data.channelLabel,
        p_table_or_ref: parsed.data.tableOrRef ?? null,
        p_customer_name: parsed.data.customerName ?? 'Walk-in Guest',
        p_payment_method: parsed.data.paymentMethod,
        p_payment_collected: parsed.data.paymentCollected,
        p_discount_type: parsed.data.discountType,
        p_discount_value: parsed.data.discountValue,
        p_items: parsed.data.items.map((item) => ({
          product_id: item.productId,
          variant_id: item.variantId ?? null,
          modifier_ids: item.addons.map((a) => a.id),
          quantity: item.quantity,
          special_instructions: item.specialInstructions ?? null,
        })),
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to place POS order.'),
        };
      }

      return fetchSupabaseOrderById((data as { id: string }).id);
    },

    async updateKitchenStatus(
      orderId: string,
      status: KitchenStatus,
      actorName: string,
      reason?: string,
    ): Promise<ServiceResult<Order>> {
      if (status === 'Cancelled') {
        return this.cancelOrder(
          orderId,
          actorName,
          reason?.trim() || 'Cancelled via kitchen/order screen',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('transition_order_kitchen_status', {
        p_order_id: orderId,
        p_to_status: status,
        p_reason: reason ?? null,
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to update kitchen status.'),
        };
      }

      return fetchSupabaseOrderById(orderId);
    },

    async updateOrderItemKitchenStatus(
      orderId: string,
      orderItemId: string,
      status: KitchenStatus,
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

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc(
        'transition_order_item_kitchen_status',
        {
          p_order_item_id: parsed.data.orderItemId,
          p_to_status: parsed.data.status,
        },
      );

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(
            error,
            'Failed to update kitchen item status.',
          ),
        };
      }

      return fetchSupabaseOrderById(parsed.data.orderId);
    },

    async cancelOrder(
      orderId: string,
      _actorName: string,
      reason: string,
    ): Promise<ServiceResult<Order>> {
      const parsed = cancelOrderSchema.safeParse({ orderId, reason });
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Cancellation reason is required.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('cancel_order_authorized', {
        p_order_id: parsed.data.orderId,
        p_reason: parsed.data.reason,
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to cancel order.'),
        };
      }

      return fetchSupabaseOrderById(parsed.data.orderId);
    },

    async refundOrder(
      _actorName: string,
      rawInput: OrderRefundInput,
    ): Promise<ServiceResult<Order>> {
      const parsed = refundOrderSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid refund payload.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('process_order_refund', {
        p_order_id: parsed.data.orderId,
        p_amount: parsed.data.amount,
        p_reason: parsed.data.reason,
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to process order refund.'),
        };
      }

      return fetchSupabaseOrderById(parsed.data.orderId);
    },

    async settlePayment(
      orderId: string,
      paymentMethod: PaymentMethod,
      _actorName: string,
      providerRef?: string,
    ): Promise<ServiceResult<Order>> {
      const parsed = settleOrderPaymentSchema.safeParse({
        orderId,
        paymentMethod,
        providerRef,
      });
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid payment settlement input.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('settle_order_payment', {
        p_order_id: parsed.data.orderId,
        p_payment_method: parsed.data.paymentMethod,
        p_provider_ref: parsed.data.providerRef ?? null,
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to settle order payment.'),
        };
      }

      return fetchSupabaseOrderById(parsed.data.orderId);
    },

    async getOrderStatusHistory(
      orderId: string,
    ): Promise<ServiceResult<OrderStatusHistoryEntry[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      return withRetry(async () => {
        const { data, error } = await client
          .from('order_status_history')
          .select('id, status_domain, from_status, to_status, reason, created_at')
          .eq('order_id', orderId)
          .order('created_at', { ascending: true });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load order status history.'),
          };
        }

        const list: OrderStatusHistoryEntry[] = (data ?? []).map((h) => ({
          id: h.id,
          domain: (h.status_domain === 'order' ||
          h.status_domain === 'kitchen' ||
          h.status_domain === 'payment' ||
          h.status_domain === 'fulfillment'
            ? h.status_domain
            : 'order') as OrderStatusHistoryEntry['domain'],
          fromStatus: h.from_status ?? undefined,
          toStatus: h.to_status,
          reason: h.reason ?? undefined,
          timestamp: h.created_at,
        }));
        return okResult(list);
      });
    },

    async updatePaymentStatus(
      orderId: string,
      status: PaymentStatus,
    ): Promise<ServiceResult<Order>> {
      if (status === 'Paid') {
        return this.settlePayment(orderId, 'cash', 'Staff');
      }
      return errResult(
        'VALIDATION_ERROR',
        'Use the verified Refund workflow with amount and reason to refund an order.',
      );
    },
  },

  activities: {
    async listActivities(
      businessId: string,
      branchIds: string[],
      limit = 20,
    ): Promise<ServiceResult<ActivityEvent[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) return okResult([]);

      return withRetry(async () => {
        const { data, error } = await client
          .from('activity_logs')
          .select('id, business_id, branch_id, created_at, category, title, detail, actor_label')
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .order('created_at', { ascending: false })
          .limit(limit);

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load activity log.'),
          };
        }

        const list: ActivityEvent[] = (data ?? []).map((row) => ({
          id: row.id,
          businessId: row.business_id,
          branchId: row.branch_id ?? branchIds[0],
          timestamp: row.created_at,
          category: (row.category === 'order' ||
          row.category === 'kitchen' ||
          row.category === 'menu' ||
          row.category === 'inventory'
            ? row.category
            : 'order') as ActivityEvent['category'],
          title: row.title,
          detail: row.detail ?? '',
          actor: row.actor_label ?? 'System',
        }));

        return okResult(list);
      });
    },
  },
};
