import { getSupabaseClient } from '../../../lib/supabase';
import { resolveAnalyticsDateWindow } from '../../analytics/analyticsReportService';
import {
  billingPlanChangeSchema,
  SAAS_ENTITLEMENT_MATRIX,
  SAAS_PLAN_CATALOG,
  walletTopUpSchema,
} from '../../billing/entitlementService';
import { validateDashboardLayoutAst } from '../../dashboards/dashboardLayoutService';
import { resolveBusinessFeatureFlags } from '../../featureFlags/featureFlagService';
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
  BusinessType,
  Customer,
  CustomerSegment,
  FeatureFlagKey,
  FeatureFlagRecord,
  FulfillmentStatus,
  GoodsReceivedNote,
  Ingredient,
  IngredientCategory,
  KitchenStation,
  KitchenStatus,
  LoyaltyTier,
  NotificationItem,
  Order,
  OrderLifecycleStatus,
  OrderStatusHistoryEntry,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  Product,
  ProductImagePreset,
  PurchaseOrder,
  PurchaseOrderStatus,
  Recipe,
  ScheduledJobKey,
  ScheduledJobRun,
  StockAdjustment,
  StockMovement,
  StockMovementType,
  StockUnit,
  Supplier,
  SupplierStatus,
  TaxCategory,
  WebhookEventRecord,
  WebhookEventStatus,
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
  CreditWalletTxType,
  EntitlementEvaluation,
  EntitlementKey,
  PlanCode,
  PlanDefinition,
  PlanEntitlement,
  SaasInvoice,
  SaasInvoiceStatus,
  SubscriptionStatus,
} from '../../../types/billing';
import { getTaxRate } from '../../../utils/format';
import {
  errResult,
  okResult,
  type PaginatedResult,
  type ServiceResult,
} from '../interfaces/types';
import type {
  CustomerUpsertInput,
  DashboardLayoutSaveInput,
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

  procurement: {
    async listSuppliers(businessId: string): Promise<ServiceResult<Supplier[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      return withRetry(async () => {
        const { data, error } = await client
          .from('suppliers')
          .select(
            'id, business_id, name, contact_name, phone, email, gstin, status, updated_at, supplier_items(ingredient_id, contracted_unit_cost, lead_time_days, supplier_sku, ingredients(name, sku, unit))',
          )
          .eq('business_id', businessId)
          .is('deleted_at', null)
          .order('name', { ascending: true });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load suppliers.'),
          };
        }

        const items: Supplier[] = (data ?? []).map((row) => ({
          id: row.id,
          businessId: row.business_id,
          name: row.name,
          contactName: row.contact_name ?? undefined,
          phone: row.phone ?? undefined,
          email: row.email ?? undefined,
          gstin: row.gstin ?? undefined,
          status: row.status as SupplierStatus,
          updatedAt: row.updated_at,
          items: Array.isArray(row.supplier_items)
            ? row.supplier_items.map((si) => {
                const ing = Array.isArray(si.ingredients)
                  ? si.ingredients[0]
                  : si.ingredients;
                return {
                  ingredientId: si.ingredient_id,
                  ingredientName: ing?.name ?? 'Ingredient',
                  ingredientSku: ing?.sku ?? '',
                  unit: (ing?.unit ?? 'kg') as StockUnit,
                  contractedUnitCost: Number(si.contracted_unit_cost),
                  leadTimeDays: si.lead_time_days,
                  supplierSku: si.supplier_sku ?? undefined,
                };
              })
            : [],
        }));
        return okResult(items);
      });
    },

    async upsertSupplier(
      businessId: string,
      _branchId: string,
      _actorName: string,
      rawInput: SupplierUpsertInput,
    ): Promise<ServiceResult<Supplier>> {
      const parsed = supplierUpsertSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid supplier input.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('upsert_supplier_authorized', {
        p_business_id: businessId,
        p_supplier_id: parsed.data.id ?? null,
        p_name: parsed.data.name,
        p_contact_name: parsed.data.contactName ?? null,
        p_phone: parsed.data.phone ?? null,
        p_email: parsed.data.email ?? null,
        p_gstin: parsed.data.gstin ?? null,
        p_status: parsed.data.status,
        p_items: parsed.data.items.map((i) => ({
          ingredient_id: i.ingredientId,
          contracted_unit_cost: i.contractedUnitCost,
          lead_time_days: i.leadTimeDays,
          supplier_sku: i.supplierSku ?? null,
        })),
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to save supplier profile.'),
        };
      }

      const refreshed = await this.listSuppliers(businessId);
      const saved = refreshed.data?.find(
        (s) => s.id === (data as { id: string }).id,
      );
      if (!saved) {
        return errResult('NOT_FOUND', 'Saved supplier could not be reloaded.');
      }
      return okResult(saved);
    },

    async listPurchaseOrders(
      businessId: string,
      branchIds: string[],
    ): Promise<ServiceResult<PurchaseOrder[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) return okResult([]);

      return withRetry(async () => {
        const { data, error } = await client
          .from('purchase_orders')
          .select(
            'id, business_id, branch_id, supplier_id, po_number, status, expected_date, subtotal, tax_amount, total_amount, created_at, updated_at, suppliers(name), purchase_order_items(id, ingredient_id, ordered_qty, received_qty, unit, unit_cost, line_total, ingredients(name, sku))',
          )
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .order('created_at', { ascending: false });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load purchase orders.'),
          };
        }

        const items: PurchaseOrder[] = (data ?? []).map((row) => {
          const sup = Array.isArray(row.suppliers)
            ? row.suppliers[0]
            : row.suppliers;
          return {
            id: row.id,
            businessId: row.business_id,
            branchId: row.branch_id,
            supplierId: row.supplier_id,
            supplierName: sup?.name ?? 'Supplier',
            poNumber: row.po_number,
            status: row.status as PurchaseOrderStatus,
            expectedDate: row.expected_date ?? undefined,
            subtotal: Number(row.subtotal),
            taxAmount: Number(row.tax_amount),
            totalAmount: Number(row.total_amount),
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            items: Array.isArray(row.purchase_order_items)
              ? row.purchase_order_items.map((pi) => {
                  const ing = Array.isArray(pi.ingredients)
                    ? pi.ingredients[0]
                    : pi.ingredients;
                  return {
                    id: pi.id,
                    ingredientId: pi.ingredient_id,
                    ingredientName: ing?.name ?? 'Ingredient',
                    ingredientSku: ing?.sku ?? '',
                    unit: pi.unit as StockUnit,
                    orderedQty: Number(pi.ordered_qty),
                    receivedQty: Number(pi.received_qty),
                    unitCost: Number(pi.unit_cost),
                    lineTotal: Number(pi.line_total),
                  };
                })
              : [],
          };
        });
        return okResult(items);
      });
    },

    async listGrns(
      businessId: string,
      branchIds: string[],
    ): Promise<ServiceResult<GoodsReceivedNote[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      if (branchIds.length === 0) return okResult([]);

      return withRetry(async () => {
        const { data, error } = await client
          .from('goods_received_notes')
          .select(
            'id, business_id, branch_id, purchase_order_id, grn_number, supplier_invoice_ref, notes, received_at, purchase_orders(po_number, suppliers(name)), profiles(full_name)',
          )
          .eq('business_id', businessId)
          .in('branch_id', branchIds)
          .order('received_at', { ascending: false });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load GRNs.'),
          };
        }

        const list: GoodsReceivedNote[] = (data ?? []).map((row) => {
          const po = Array.isArray(row.purchase_orders)
            ? row.purchase_orders[0]
            : row.purchase_orders;
          const sup = po?.suppliers
            ? Array.isArray(po.suppliers)
              ? po.suppliers[0]
              : po.suppliers
            : undefined;
          const prof = Array.isArray(row.profiles)
            ? row.profiles[0]
            : row.profiles;
          return {
            id: row.id,
            businessId: row.business_id,
            branchId: row.branch_id,
            purchaseOrderId: row.purchase_order_id,
            poNumber: po?.po_number ?? '',
            supplierName: sup?.name ?? 'Supplier',
            grnNumber: row.grn_number,
            supplierInvoiceRef: row.supplier_invoice_ref ?? undefined,
            notes: row.notes ?? undefined,
            receivedBy: prof?.full_name ?? 'Staff',
            receivedAt: row.received_at,
          };
        });
        return okResult(list);
      });
    },

    async createPurchaseOrder(
      businessId: string,
      _actorName: string,
      rawInput: PurchaseOrderCreateInput,
    ): Promise<ServiceResult<PurchaseOrder>> {
      const parsed = purchaseOrderCreateSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid purchase order.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('create_purchase_order', {
        p_business_id: businessId,
        p_branch_id: parsed.data.branchId,
        p_supplier_id: parsed.data.supplierId,
        p_expected_date: parsed.data.expectedDate || null,
        p_tax_amount: parsed.data.taxAmount,
        p_items: parsed.data.items.map((i) => ({
          ingredient_id: i.ingredientId,
          ordered_qty: i.orderedQty,
          unit_cost: i.unitCost,
        })),
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to create purchase order.'),
        };
      }

      const refreshed = await this.listPurchaseOrders(businessId, [
        parsed.data.branchId,
      ]);
      const created = refreshed.data?.find(
        (p) => p.id === (data as { id: string }).id,
      );
      if (!created) {
        return errResult('NOT_FOUND', 'Created purchase order could not be loaded.');
      }
      return okResult(created);
    },

    async receiveGrn(
      businessId: string,
      _actorName: string,
      rawInput: GrnReceiveInput,
    ): Promise<ServiceResult<GoodsReceivedNote>> {
      const parsed = grnReceiveSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid GRN receipt.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('receive_purchase_order_grn', {
        p_purchase_order_id: parsed.data.purchaseOrderId,
        p_supplier_invoice_ref: parsed.data.supplierInvoiceRef ?? null,
        p_notes: parsed.data.notes ?? null,
        p_receipts: parsed.data.receipts.map((r) => ({
          po_item_id: r.poItemId,
          received_qty: r.receivedQty,
        })),
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to post goods received note.'),
        };
      }

      const grnRow = data as { id: string; branch_id: string };
      const refreshed = await this.listGrns(businessId, [grnRow.branch_id]);
      const created = refreshed.data?.find((g) => g.id === grnRow.id);
      if (!created) {
        return errResult('NOT_FOUND', 'Posted GRN could not be reloaded.');
      }
      return okResult(created);
    },

    async cancelPurchaseOrder(
      businessId: string,
      _actorName: string,
      purchaseOrderId: string,
    ): Promise<ServiceResult<PurchaseOrder>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('cancel_purchase_order', {
        p_purchase_order_id: purchaseOrderId,
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to cancel purchase order.'),
        };
      }

      const row = data as { id: string; branch_id: string };
      const refreshed = await this.listPurchaseOrders(businessId, [row.branch_id]);
      const updated = refreshed.data?.find((p) => p.id === row.id);
      if (!updated) {
        return errResult('NOT_FOUND', 'Cancelled PO could not be reloaded.');
      }
      return okResult(updated);
    },
  },

  crm: {
    async listCustomers(businessId: string): Promise<ServiceResult<Customer[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      return withRetry(async () => {
        const { data, error } = await client
          .from('customers')
          .select(
            'id, business_id, full_name, phone, email, segment, marketing_opt_in, consent_updated_at, notes, created_at, updated_at, loyalty_accounts(points_balance, tier, loyalty_transactions(id, points_delta, reason, order_id, created_at)), customer_visits(id, branch_id, order_id, spend_amount, visited_at)',
          )
          .eq('business_id', businessId)
          .is('deleted_at', null)
          .order('updated_at', { ascending: false });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load customers.'),
          };
        }

        const list: Customer[] = (data ?? []).map((row) => {
          const loyalty = Array.isArray(row.loyalty_accounts)
            ? row.loyalty_accounts[0]
            : row.loyalty_accounts;
          const visits = Array.isArray(row.customer_visits)
            ? row.customer_visits
            : [];
          const txs = Array.isArray(loyalty?.loyalty_transactions)
            ? loyalty.loyalty_transactions
            : [];

          return {
            id: row.id,
            businessId: row.business_id,
            fullName: row.full_name,
            phone: row.phone ?? undefined,
            email: row.email ?? undefined,
            segment: row.segment as CustomerSegment,
            marketingOptIn: Boolean(row.marketing_opt_in),
            consentUpdatedAt: row.consent_updated_at ?? undefined,
            notes: row.notes ?? undefined,
            pointsBalance: Number(loyalty?.points_balance ?? 0),
            loyaltyTier: (loyalty?.tier ?? 'bronze') as LoyaltyTier,
            visitsCount: visits.length,
            lifetimeSpend:
              Math.round(
                visits.reduce((sum, v) => sum + Number(v.spend_amount), 0) * 100,
              ) / 100,
            visits: visits.map((v) => ({
              id: v.id,
              branchId: v.branch_id,
              orderId: v.order_id ?? undefined,
              spendAmount: Number(v.spend_amount),
              visitedAt: v.visited_at,
            })),
            loyaltyHistory: txs.map((t) => ({
              id: t.id,
              pointsDelta: t.points_delta,
              reason: t.reason,
              orderId: t.order_id ?? undefined,
              timestamp: t.created_at,
            })),
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          };
        });
        return okResult(list);
      });
    },

    async upsertCustomer(
      businessId: string,
      _branchId: string,
      _actorName: string,
      rawInput: CustomerUpsertInput,
    ): Promise<ServiceResult<Customer>> {
      const parsed = customerUpsertSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid customer profile.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { data, error } = await client.rpc('upsert_customer_authorized', {
        p_business_id: businessId,
        p_customer_id: parsed.data.id ?? null,
        p_full_name: parsed.data.fullName,
        p_phone: parsed.data.phone ?? null,
        p_email: parsed.data.email ?? null,
        p_segment: parsed.data.segment,
        p_marketing_opt_in: parsed.data.marketingOptIn,
        p_notes: parsed.data.notes ?? null,
      });

      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to save customer profile.'),
        };
      }

      const refreshed = await this.listCustomers(businessId);
      const saved = refreshed.data?.find(
        (c) => c.id === (data as { id: string }).id,
      );
      if (!saved) {
        return errResult('NOT_FOUND', 'Saved customer could not be reloaded.');
      }
      return okResult(saved);
    },

    async adjustLoyaltyPoints(
      businessId: string,
      _branchId: string,
      _actorName: string,
      rawInput: LoyaltyAdjustInput,
    ): Promise<ServiceResult<Customer>> {
      const parsed = loyaltyAdjustSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid loyalty adjustment.',
        );
      }

      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { error } = await client.rpc('adjust_loyalty_points_authorized', {
        p_customer_id: parsed.data.customerId,
        p_points_delta: parsed.data.pointsDelta,
        p_reason: parsed.data.reason,
        p_order_id: null,
      });

      if (error) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to adjust loyalty points.'),
        };
      }

      const refreshed = await this.listCustomers(businessId);
      const updated = refreshed.data?.find(
        (c) => c.id === parsed.data.customerId,
      );
      if (!updated) {
        return errResult('NOT_FOUND', 'Updated customer could not be reloaded.');
      }
      return okResult(updated);
    },

    async anonymizeCustomer(
      _businessId: string,
      _branchId: string,
      _actorName: string,
      customerId: string,
      reason = 'Retention / erasure request',
    ): Promise<ServiceResult<{ id: string }>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { error } = await client.rpc('anonymize_customer_pii_authorized', {
        p_customer_id: customerId,
        p_reason: reason,
      });

      if (error) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to anonymize customer record.'),
        };
      }

      return okResult({ id: customerId });
    },
  },

  analytics: {
    async getAnalyticsReport({
      businessId,
      branchIds,
      dateFilter,
    }): Promise<ServiceResult<BusinessAnalyticsReport>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }

      const { startIso, endIso, label } = resolveAnalyticsDateWindow(dateFilter);

      return withRetry(async () => {
        const { data, error } = await client.rpc(
          'get_business_analytics_report',
          {
            p_business_id: businessId,
            p_branch_ids: branchIds,
            p_start_at: startIso,
            p_end_at: endIso,
          },
        );

        if (error || !data) {
          return {
            data: null,
            error: mapSupabaseError(
              error,
              'Failed to generate server analytics report.',
            ),
          };
        }

        const payload = data as {
          summary: Record<string, number | string>;
          by_branch: Array<{
            branch_id: string;
            branch_name: string;
            branch_code: string;
            orders_count: number;
            gross_sales: number;
            net_sales: number;
          }>;
          by_channel: Array<{
            order_type: OrderType;
            orders_count: number;
            gross_sales: number;
          }>;
          by_product: Array<{
            product_id: string;
            product_name: string;
            sku: string;
            category_name: string;
            units_sold: number;
            revenue: number;
            cogs: number;
          }>;
          by_category: Array<{
            category_name: string;
            units_sold: number;
            revenue: number;
          }>;
          daily_trend: Array<{
            date: string;
            gross_sales: number;
            net_sales: number;
            orders_count: number;
          }>;
        };

        const chanTotal = (payload.by_channel ?? []).reduce(
          (sum, c) => sum + Number(c.gross_sales),
          0,
        );
        const catTotal = (payload.by_category ?? []).reduce(
          (sum, c) => sum + Number(c.revenue),
          0,
        );

        return okResult({
          source: 'supabase_rpc',
          rangeLabel: label,
          startIso,
          endIso,
          summary: {
            grossSales: Number(payload.summary?.gross_sales ?? 0),
            netSales: Number(payload.summary?.net_sales ?? 0),
            taxes: Number(payload.summary?.taxes ?? 0),
            discounts: Number(payload.summary?.discounts ?? 0),
            refunds: Number(payload.summary?.refunds ?? 0),
            totalOrders: Number(payload.summary?.total_orders ?? 0),
            cancelledOrders: Number(payload.summary?.cancelled_orders ?? 0),
            avgOrderValue: Number(payload.summary?.avg_order_value ?? 0),
            cogsEstimate: Number(payload.summary?.cogs_estimate ?? 0),
            grossProfit: Number(payload.summary?.gross_profit ?? 0),
            foodCostPct: Number(payload.summary?.food_cost_pct ?? 0),
            inventoryValuation: Number(payload.summary?.inventory_valuation ?? 0),
            stockWastageValue: Number(payload.summary?.stock_wastage_value ?? 0),
          },
          byBranch: (payload.by_branch ?? []).map((b) => ({
            branchId: b.branch_id,
            branchName: b.branch_name,
            branchCode: b.branch_code,
            ordersCount: b.orders_count,
            grossSales: Number(b.gross_sales),
            netSales: Number(b.net_sales),
          })),
          byChannel: (payload.by_channel ?? []).map((c) => ({
            orderType: c.order_type,
            ordersCount: c.orders_count,
            grossSales: Number(c.gross_sales),
            sharePct:
              chanTotal > 0
                ? Math.round((Number(c.gross_sales) / chanTotal) * 1000) / 10
                : 0,
          })),
          byProduct: (payload.by_product ?? []).map((p) => {
            const rev = Number(p.revenue);
            const cogs = Number(p.cogs);
            return {
              productId: p.product_id,
              productName: p.product_name,
              sku: p.sku,
              categoryName: p.category_name,
              unitsSold: p.units_sold,
              revenue: rev,
              cogs,
              grossProfit: Math.round(Math.max(0, rev - cogs) * 100) / 100,
              foodCostPct: rev > 0 ? Math.round((cogs / rev) * 1000) / 10 : 0,
            };
          }),
          byCategory: (payload.by_category ?? []).map((c) => {
            const rev = Number(c.revenue);
            return {
              categoryName: c.category_name,
              unitsSold: c.units_sold,
              revenue: rev,
              sharePct:
                catTotal > 0 ? Math.round((rev / catTotal) * 1000) / 10 : 0,
            };
          }),
          dailyTrend: (payload.daily_trend ?? []).map((d) => ({
            date: d.date,
            grossSales: Number(d.gross_sales),
            netSales: Number(d.net_sales),
            ordersCount: d.orders_count,
          })),
        });
      });
    },
  },

  ops: {
    async listWebhookEvents(
      businessId: string,
      provider: WebhookProvider | 'all' = 'all',
    ): Promise<ServiceResult<WebhookEventRecord[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      return withRetry(async () => {
        const { data, error } = await client.rpc('list_webhook_events_authorized', {
          p_business_id: businessId,
          p_provider: provider === 'all' ? null : provider,
          p_status: null,
          p_limit: 50,
        });
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load webhook event logs.'),
          };
        }
        const rows = (data ?? []) as Array<{
          id: string;
          provider: string;
          external_event_id: string;
          event_type: string;
          business_id: string;
          signature_valid: boolean;
          status: string;
          attempts: number;
          correlation_id?: string | null;
          error_message?: string | null;
          received_at: string;
          processed_at?: string | null;
          next_retry_at?: string | null;
        }>;
        return okResult(
          rows.map((r) => ({
            id: r.id,
            provider: r.provider as WebhookProvider,
            externalEventId: r.external_event_id,
            eventType: r.event_type,
            businessId: r.business_id,
            signatureValid: r.signature_valid,
            status: r.status as WebhookEventStatus,
            attempts: r.attempts,
            correlationId: r.correlation_id ?? undefined,
            errorMessage: r.error_message ?? undefined,
            receivedAt: r.received_at,
            processedAt: r.processed_at ?? undefined,
            nextRetryAt: r.next_retry_at ?? undefined,
          })),
        );
      });
    },

    async verifyAndRecordWebhook(): Promise<ServiceResult<WebhookEventRecord>> {
      return errResult(
        'FORBIDDEN',
        'Production webhooks must arrive directly at the verified Edge Function (/functions/v1/webhook-ingest) with provider HMAC signatures.',
      );
    },

    async retryWebhookEvent(
      _businessId: string,
      _actorName: string,
      eventId: string,
    ): Promise<ServiceResult<WebhookEventRecord>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('retry_webhook_event_authorized', {
        p_event_id: eventId,
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to queue webhook retry.'),
        };
      }
      const r = data as {
        id: string;
        provider: string;
        external_event_id: string;
        event_type: string;
        business_id: string;
        signature_valid: boolean;
        status: string;
        attempts: number;
        correlation_id?: string | null;
        error_message?: string | null;
        received_at: string;
        processed_at?: string | null;
        next_retry_at?: string | null;
      };
      return okResult({
        id: r.id,
        provider: r.provider as WebhookProvider,
        externalEventId: r.external_event_id,
        eventType: r.event_type,
        businessId: r.business_id,
        signatureValid: r.signature_valid,
        status: r.status as WebhookEventStatus,
        attempts: r.attempts,
        correlationId: r.correlation_id ?? undefined,
        errorMessage: r.error_message ?? undefined,
        receivedAt: r.received_at,
        processedAt: r.processed_at ?? undefined,
        nextRetryAt: r.next_retry_at ?? undefined,
      });
    },

    async listJobRuns(
      businessId: string,
    ): Promise<ServiceResult<ScheduledJobRun[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      return withRetry(async () => {
        const { data, error } = await client
          .from('scheduled_job_runs')
          .select(
            'id, business_id, job_key, status, trigger_type, summary, error_message, started_at, completed_at',
          )
          .eq('business_id', businessId)
          .order('started_at', { ascending: false })
          .limit(25);
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load scheduled job runs.'),
          };
        }
        return okResult(
          (data ?? []).map((row) => ({
            id: row.id,
            businessId: row.business_id,
            jobKey: row.job_key as ScheduledJobKey,
            status: row.status as ScheduledJobRun['status'],
            triggerType: row.trigger_type as ScheduledJobRun['triggerType'],
            summary: (row.summary ?? {}) as Record<string, string | number>,
            errorMessage: row.error_message ?? undefined,
            startedAt: row.started_at,
            completedAt: row.completed_at ?? undefined,
          })),
        );
      });
    },

    async runOperationalDigest(
      businessId: string,
      _actorName: string,
      triggerType: 'manual' | 'scheduled' = 'manual',
    ): Promise<ServiceResult<ScheduledJobRun>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('run_operational_digest_jobs', {
        p_business_id: businessId,
        p_trigger_type: triggerType,
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to run operational digest job.'),
        };
      }
      const row = data as {
        id: string;
        business_id: string;
        job_key: string;
        status: string;
        trigger_type: string;
        summary: Record<string, string | number>;
        error_message?: string | null;
        started_at: string;
        completed_at?: string | null;
      };
      return okResult({
        id: row.id,
        businessId: row.business_id,
        jobKey: row.job_key as ScheduledJobKey,
        status: row.status as ScheduledJobRun['status'],
        triggerType: row.trigger_type as ScheduledJobRun['triggerType'],
        summary: row.summary ?? {},
        errorMessage: row.error_message ?? undefined,
        startedAt: row.started_at,
        completedAt: row.completed_at ?? undefined,
      });
    },

    async listFeatureFlags(
      businessId: string,
    ): Promise<ServiceResult<FeatureFlagRecord[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      return withRetry(async () => {
        const { data, error } = await client
          .from('feature_flags')
          .select('flag_key, enabled, updated_at')
          .eq('business_id', businessId);
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load feature flags.'),
          };
        }
        const overrides = (data ?? []).map((row) => ({
          key: row.flag_key as FeatureFlagKey,
          enabled: Boolean(row.enabled),
          updatedAt: row.updated_at,
        }));
        return okResult(resolveBusinessFeatureFlags(businessId, overrides));
      });
    },

    async setFeatureFlag(
      businessId: string,
      _actorName: string,
      flagKey: FeatureFlagKey,
      enabled: boolean,
    ): Promise<ServiceResult<FeatureFlagRecord>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('set_feature_flag_authorized', {
        p_business_id: businessId,
        p_flag_key: flagKey,
        p_enabled: enabled,
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to update feature flag.'),
        };
      }
      const resolved = resolveBusinessFeatureFlags(businessId, [
        {
          key: flagKey,
          enabled: Boolean((data as { enabled?: boolean }).enabled),
          updatedAt:
            (data as { updated_at?: string }).updated_at ??
            new Date().toISOString(),
        },
      ]);
      const match = resolved.find((f) => f.key === flagKey);
      if (!match) {
        return errResult('SERVER_ERROR', 'Updated flag missing from catalog.');
      }
      return okResult(match);
    },

    async listPersistentNotifications(
      businessId: string,
      branchIds: string[],
    ): Promise<ServiceResult<NotificationItem[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const branchSet = new Set(branchIds);
      return withRetry(async () => {
        const { data, error } = await client
          .from('notifications')
          .select(
            'id, branch_id, title, description, severity, link_to, is_read, created_at',
          )
          .eq('business_id', businessId)
          .order('created_at', { ascending: false })
          .limit(25);
        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load persistent notifications.'),
          };
        }
        const list: NotificationItem[] = (data ?? [])
          .filter((row) => !row.branch_id || branchSet.has(row.branch_id))
          .map((row) => ({
            id: row.id,
            title: row.title,
            description: row.description ?? '',
            severity: (row.severity === 'danger' || row.severity === 'warning'
              ? row.severity
              : 'info') as NotificationItem['severity'],
            timestamp: row.created_at,
            linkTo: row.link_to ?? '/',
            isRead: Boolean(row.is_read),
            source: 'persistent_digest',
          }));
        return okResult(list);
      });
    },

    async markPersistentNotificationsRead(
      businessId: string,
      notificationIds?: string[],
    ): Promise<ServiceResult<{ updatedCount: number }>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc(
        'mark_notifications_read_authorized',
        {
          p_business_id: businessId,
          p_notification_ids: notificationIds ?? null,
        },
      );
      if (error) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to mark notifications read.'),
        };
      }
      return okResult({ updatedCount: Number(data ?? 0) });
    },

    async getBackendHealthStatus(businessId: string) {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const { data, error } = await client.rpc('get_system_health_summary', {
        p_business_id: businessId,
      });
      const elapsed =
        Math.round(
          ((typeof performance !== 'undefined' ? performance.now() : Date.now()) -
            started) *
            10,
        ) / 10;

      if (error || !data) {
        return okResult({
          databaseHealthy: false,
          latencyMs: elapsed,
          unreadNotifications: 0,
        });
      }
      const summary = data as {
        database?: string;
        unread_notifications?: number;
      };
      return okResult({
        databaseHealthy: summary.database === 'healthy',
        latencyMs: elapsed,
        unreadNotifications: Number(summary.unread_notifications ?? 0),
      });
    },
  },

  dashboards: {
    async listLayouts(
      businessId: string,
      userId: string,
    ): Promise<ServiceResult<SavedDashboardLayout[]>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      return withRetry(async () => {
        const { data, error } = await client
          .from('dashboard_layouts')
          .select(
            'id, business_id, user_id, name, layout_schema_version, layout_json, updated_at',
          )
          .eq('business_id', businessId)
          .order('updated_at', { ascending: false });

        if (error) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load custom dashboard layouts.'),
          };
        }

        const parsedList: SavedDashboardLayout[] = [];
        for (const row of data ?? []) {
          if (row.user_id && row.user_id !== userId) continue;
          const validation = validateDashboardLayoutAst(row.layout_json);
          if (!validation.valid || !validation.data) continue;
          parsedList.push({
            id: row.id,
            businessId: row.business_id,
            scope: row.user_id ? 'user' : 'business',
            userId: row.user_id ?? undefined,
            name: row.name,
            schemaVersion: row.layout_schema_version,
            layout: validation.data,
            updatedAt: row.updated_at,
          });
        }
        return okResult(parsedList);
      });
    },

    async saveLayout(
      businessId: string,
      _userId: string,
      _actorName: string,
      input: DashboardLayoutSaveInput,
    ): Promise<ServiceResult<SavedDashboardLayout>> {
      const validation = validateDashboardLayoutAst(input.layout);
      if (!validation.valid || !validation.data) {
        return errResult(
          'VALIDATION_ERROR',
          validation.error ?? 'Invalid dashboard layout configuration.',
        );
      }
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('save_dashboard_layout_authorized', {
        p_business_id: businessId,
        p_scope: input.scope,
        p_name: input.name.trim(),
        p_layout_json: validation.data as unknown as Record<string, unknown>,
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to save dashboard layout.'),
        };
      }
      const row = data as {
        id: string;
        business_id: string;
        user_id?: string | null;
        name: string;
        layout_schema_version: number;
        layout_json: DashboardLayoutAst;
        updated_at: string;
      };
      return okResult({
        id: row.id,
        businessId: row.business_id,
        scope: row.user_id ? 'user' : 'business',
        userId: row.user_id ?? undefined,
        name: row.name,
        schemaVersion: row.layout_schema_version,
        layout: validation.data,
        updatedAt: row.updated_at,
      });
    },

    async resetLayout(
      businessId: string,
      _userId: string,
      scope: DashboardLayoutScope,
    ): Promise<ServiceResult<{ reset: boolean }>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { error } = await client.rpc('reset_dashboard_layout_authorized', {
        p_business_id: businessId,
        p_scope: scope,
      });
      if (error) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to reset dashboard layout.'),
        };
      }
      return okResult({ reset: true });
    },
  },

  billing: {
    async getBillingSummary(
      businessId: string,
      branchCount: number,
      seatCount: number,
    ): Promise<ServiceResult<BusinessBillingSummary>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      return withRetry(async () => {
        const { data, error } = await client.rpc('get_business_billing_summary', {
          p_business_id: businessId,
        });
        if (error || !data) {
          return {
            data: null,
            error: mapSupabaseError(error, 'Failed to load SaaS billing summary.'),
          };
        }
        const payload = data as {
          plans?: Array<Record<string, unknown>>;
          entitlements?: Array<Record<string, unknown>>;
          subscription?: Record<string, unknown> | null;
          usage?: { active_branches?: number; allocated_seats?: number };
          wallet?: Record<string, unknown> | null;
          wallet_transactions?: Array<Record<string, unknown>>;
          invoices?: Array<Record<string, unknown>>;
          can_manage_billing?: boolean;
        };

        const plans: PlanDefinition[] =
          payload.plans && payload.plans.length > 0
            ? payload.plans.map((p) => ({
                code: String(p.code ?? 'starter') as PlanCode,
                name: String(p.name ?? 'Starter'),
                description: String(p.description ?? ''),
                monthlyPriceInr: Number(p.monthly_price_inr ?? 0),
                maxBranches: p.max_branches === null ? null : Number(p.max_branches),
                maxEmployees: p.max_employees === null ? null : Number(p.max_employees),
                perBranchAddonInr: Number(p.per_branch_addon_inr ?? 0),
                perSeatAddonInr: Number(p.per_seat_addon_inr ?? 0),
                includedAiCredits: Number(p.included_ai_credits ?? 0),
                lagoPlanCode: String(p.lago_plan_code ?? ''),
                isActive: Boolean(p.is_active ?? true),
              }))
            : SAAS_PLAN_CATALOG;

        const entitlements: PlanEntitlement[] =
          payload.entitlements && payload.entitlements.length > 0
            ? payload.entitlements.map((e) => ({
                planCode: String(e.plan_code ?? 'starter') as PlanCode,
                featureKey: String(e.feature_key ?? 'employee_seats') as EntitlementKey,
                isEnabled: Boolean(e.is_enabled),
                limitValue: e.limit_value === null ? null : Number(e.limit_value),
              }))
            : SAAS_ENTITLEMENT_MATRIX;

        const nowIso = new Date().toISOString();
        const subRow = payload.subscription;
        const subscription: BusinessSubscription = subRow
          ? {
              id: String(subRow.id),
              businessId,
              planCode: String(subRow.plan_code ?? 'starter') as PlanCode,
              planName: String(subRow.plan_name ?? 'Starter'),
              status: String(subRow.status ?? 'trialing') as SubscriptionStatus,
              billingCycle: String(subRow.billing_cycle ?? 'monthly') as BillingCycle,
              billableBranches: Number(subRow.billable_branches ?? branchCount),
              billableSeats: Number(subRow.billable_seats ?? seatCount),
              externalProvider: String(subRow.external_provider ?? 'manual_sandbox'),
              externalSubscriptionId: subRow.external_subscription_id
                ? String(subRow.external_subscription_id)
                : undefined,
              externalCustomerId: subRow.external_customer_id
                ? String(subRow.external_customer_id)
                : undefined,
              currentPeriodStart: String(subRow.current_period_start ?? nowIso),
              currentPeriodEnd: String(subRow.current_period_end ?? nowIso),
              trialEndsAt: subRow.trial_ends_at ? String(subRow.trial_ends_at) : undefined,
              cancelAtPeriodEnd: Boolean(subRow.cancel_at_period_end ?? false),
              updatedAt: String(subRow.updated_at ?? nowIso),
            }
          : {
              id: `unprovisioned-${businessId}`,
              businessId,
              planCode: 'starter',
              planName: 'Starter',
              status: 'trialing',
              billingCycle: 'monthly',
              billableBranches: Math.max(1, branchCount),
              billableSeats: Math.max(1, seatCount),
              externalProvider: 'manual_sandbox',
              currentPeriodStart: nowIso,
              currentPeriodEnd: nowIso,
              cancelAtPeriodEnd: false,
              updatedAt: nowIso,
            };

        const walletRow = payload.wallet;
        const wallet: CreditWallet | null = walletRow
          ? {
              id: String(walletRow.id),
              businessId,
              balanceCredits: Number(walletRow.balance_credits ?? 0),
              currencyCode: String(walletRow.currency_code ?? 'INR'),
              externalWalletId: walletRow.external_wallet_id
                ? String(walletRow.external_wallet_id)
                : undefined,
              autoTopupEnabled: Boolean(walletRow.auto_topup_enabled ?? false),
              updatedAt: String(walletRow.updated_at ?? nowIso),
            }
          : null;

        const walletTransactions: CreditWalletTransaction[] = (
          payload.wallet_transactions ?? []
        ).map((tx) => ({
          id: String(tx.id),
          businessId,
          walletId: String(tx.wallet_id),
          txType: String(tx.tx_type ?? 'adjustment') as CreditWalletTxType,
          creditsDelta: Number(tx.credits_delta ?? 0),
          referenceId: tx.reference_id ? String(tx.reference_id) : undefined,
          description: String(tx.description ?? ''),
          createdAt: String(tx.created_at ?? nowIso),
        }));

        const invoices: SaasInvoice[] = (payload.invoices ?? []).map((inv) => ({
          id: String(inv.id),
          businessId,
          subscriptionId: inv.subscription_id ? String(inv.subscription_id) : undefined,
          invoiceNumber: String(inv.invoice_number),
          externalInvoiceId: inv.external_invoice_id
            ? String(inv.external_invoice_id)
            : undefined,
          externalProvider: String(inv.external_provider ?? 'manual_sandbox'),
          periodStart: String(inv.period_start ?? nowIso),
          periodEnd: String(inv.period_end ?? nowIso),
          baseAmountInr: Number(inv.base_amount_inr ?? 0),
          branchAddonInr: Number(inv.branch_addon_inr ?? 0),
          seatAddonInr: Number(inv.seat_addon_inr ?? 0),
          usageAmountInr: Number(inv.usage_amount_inr ?? 0),
          taxGstInr: Number(inv.tax_gst_inr ?? 0),
          totalInr: Number(inv.total_inr ?? 0),
          status: String(inv.status ?? 'finalized') as SaasInvoiceStatus,
          issuedAt: String(inv.issued_at ?? nowIso),
          paidAt: inv.paid_at ? String(inv.paid_at) : undefined,
        }));

        return okResult({
          plans,
          entitlements,
          subscription,
          usage: {
            activeBranches: Number(payload.usage?.active_branches ?? branchCount),
            allocatedSeats: Number(payload.usage?.allocated_seats ?? seatCount),
          },
          wallet,
          walletTransactions,
          invoices,
          canManageBilling: Boolean(payload.can_manage_billing),
        });
      });
    },

    async checkEntitlement(
      businessId: string,
      featureKey: EntitlementKey,
    ): Promise<ServiceResult<EntitlementEvaluation>> {
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('check_business_entitlement', {
        p_business_id: businessId,
        p_feature_key: featureKey,
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to verify plan entitlement.'),
        };
      }
      const row = data as Record<string, unknown>;
      return okResult({
        allowed: Boolean(row.allowed),
        reason: String(row.reason ?? ''),
        planCode: String(row.plan_code ?? 'starter') as PlanCode,
        subscriptionStatus: String(
          row.subscription_status ?? 'trialing',
        ) as SubscriptionStatus,
        featureKey: String(row.feature_key ?? featureKey) as EntitlementKey,
        isEnabled: Boolean(row.is_enabled),
        limitValue: row.limit_value === null ? null : Number(row.limit_value),
        currentUsage: row.current_usage === null ? null : Number(row.current_usage),
        remaining: row.remaining === null ? null : Number(row.remaining),
        source: 'supabase_rpc',
      });
    },

    async changePlan(
      businessId: string,
      _actorName: string,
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
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('change_subscription_plan_authorized', {
        p_business_id: businessId,
        p_plan_code: parsed.data.planCode,
        p_billing_cycle: parsed.data.billingCycle,
        p_billable_branches: parsed.data.billableBranches ?? branchCount,
        p_billable_seats: parsed.data.billableSeats ?? seatCount,
        p_external_provider: parsed.data.externalProvider ?? 'manual_sandbox',
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to update subscription plan.'),
        };
      }
      const resPayload = data as {
        subscription: Record<string, unknown>;
        invoice: Record<string, unknown>;
        wallet: Record<string, unknown> | null;
      };
      const planMatch = SAAS_PLAN_CATALOG.find(
        (p) => p.code === parsed.data.planCode,
      );
      const subRow = resPayload.subscription;
      const invRow = resPayload.invoice;
      const wRow = resPayload.wallet;
      const nowIso = new Date().toISOString();

      return okResult({
        subscription: {
          id: String(subRow.id),
          businessId,
          planCode: parsed.data.planCode,
          planName: planMatch?.name ?? parsed.data.planCode,
          status: String(subRow.status ?? 'active') as SubscriptionStatus,
          billingCycle: String(
            subRow.billing_cycle ?? parsed.data.billingCycle,
          ) as BillingCycle,
          billableBranches: Number(subRow.billable_branches ?? branchCount),
          billableSeats: Number(subRow.billable_seats ?? seatCount),
          externalProvider: String(subRow.external_provider ?? 'manual_sandbox'),
          currentPeriodStart: String(subRow.current_period_start ?? nowIso),
          currentPeriodEnd: String(subRow.current_period_end ?? nowIso),
          cancelAtPeriodEnd: Boolean(subRow.cancel_at_period_end ?? false),
          updatedAt: String(subRow.updated_at ?? nowIso),
        },
        invoice: {
          id: String(invRow.id),
          businessId,
          subscriptionId: invRow.subscription_id
            ? String(invRow.subscription_id)
            : undefined,
          invoiceNumber: String(invRow.invoice_number),
          externalProvider: String(invRow.external_provider ?? 'manual_sandbox'),
          periodStart: String(invRow.period_start ?? nowIso),
          periodEnd: String(invRow.period_end ?? nowIso),
          baseAmountInr: Number(invRow.base_amount_inr ?? 0),
          branchAddonInr: Number(invRow.branch_addon_inr ?? 0),
          seatAddonInr: Number(invRow.seat_addon_inr ?? 0),
          usageAmountInr: Number(invRow.usage_amount_inr ?? 0),
          taxGstInr: Number(invRow.tax_gst_inr ?? 0),
          totalInr: Number(invRow.total_inr ?? 0),
          status: String(invRow.status ?? 'finalized') as SaasInvoiceStatus,
          issuedAt: String(invRow.issued_at ?? nowIso),
          paidAt: invRow.paid_at ? String(invRow.paid_at) : undefined,
        },
        wallet: wRow
          ? {
              id: String(wRow.id),
              businessId,
              balanceCredits: Number(wRow.balance_credits ?? 0),
              currencyCode: String(wRow.currency_code ?? 'INR'),
              autoTopupEnabled: Boolean(wRow.auto_topup_enabled ?? false),
              updatedAt: String(wRow.updated_at ?? nowIso),
            }
          : null,
      });
    },

    async topUpWallet(
      businessId: string,
      _actorName: string,
      rawInput: WalletTopUpInput,
    ) {
      const parsed = walletTopUpSchema.safeParse(rawInput);
      if (!parsed.success) {
        return errResult(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid wallet top-up input.',
        );
      }
      const client = getSupabaseClient();
      if (!client) {
        return errResult('NOT_CONFIGURED', 'Supabase client is not configured.');
      }
      const { data, error } = await client.rpc('top_up_billing_wallet_authorized', {
        p_business_id: businessId,
        p_credits: parsed.data.credits,
        p_reason: parsed.data.reason,
      });
      if (error || !data) {
        return {
          data: null,
          error: mapSupabaseError(error, 'Failed to top up credit wallet.'),
        };
      }
      const payload = data as {
        wallet: Record<string, unknown>;
        transaction: Record<string, unknown>;
      };
      const wRow = payload.wallet;
      const tRow = payload.transaction;
      const nowIso = new Date().toISOString();
      return okResult({
        wallet: {
          id: String(wRow.id),
          businessId,
          balanceCredits: Number(wRow.balance_credits ?? 0),
          currencyCode: String(wRow.currency_code ?? 'INR'),
          autoTopupEnabled: Boolean(wRow.auto_topup_enabled ?? false),
          updatedAt: String(wRow.updated_at ?? nowIso),
        },
        transaction: {
          id: String(tRow.id),
          businessId,
          walletId: String(tRow.wallet_id),
          txType: String(tRow.tx_type ?? 'topup') as CreditWalletTxType,
          creditsDelta: Number(tRow.credits_delta ?? 0),
          description: String(tRow.description ?? ''),
          createdAt: String(tRow.created_at ?? nowIso),
        },
      });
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
