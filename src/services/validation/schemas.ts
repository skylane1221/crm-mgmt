import { z } from 'zod';

const safeHttpUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Image URL must start with https:// or http://' },
  );

export const productVariantSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, 'Variant name cannot be empty.').max(60),
  priceDelta: z.number().finite('Variant price delta must be a valid number.'),
});

export const productAddonSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, 'Add-on name cannot be empty.').max(60),
  price: z
    .number()
    .finite()
    .min(0, 'Add-on price cannot be negative.'),
});

export const productInputSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required.').max(100),
  description: z.string().trim().max(500).default('Freshly prepared to order.'),
  category: z.string().trim().min(1, 'Category is required.'),
  sku: z
    .string()
    .trim()
    .min(2, 'SKU is required.')
    .max(40)
    .transform((s) => s.toUpperCase()),
  price: z.number().finite().positive('Selling price must be greater than ₹0.'),
  costPrice: z
    .number()
    .finite()
    .min(0, 'Food cost cannot be negative.'),
  taxCategory: z.enum(['GST_5', 'GST_12', 'GST_18', 'EXEMPT']),
  available: z.boolean(),
  station: z.enum(['Hot Bar', 'Cold Bar', 'Grill & Bakery', 'Pizza Oven']),
  imageUrl: safeHttpUrlSchema.optional().transform((v) => (v ? v : undefined)),
  imagePreset: z.enum([
    'coffee',
    'cold-drink',
    'sandwich',
    'pizza',
    'bakery',
    'bowl',
  ]),
  variants: z.array(productVariantSchema),
  addons: z.array(productAddonSchema),
});

export const ingredientInputSchema = z.object({
  name: z.string().trim().min(2, 'Ingredient name is required.').max(100),
  sku: z
    .string()
    .trim()
    .min(2, 'Ingredient SKU is required.')
    .max(40)
    .transform((s) => s.toUpperCase()),
  category: z.enum([
    'Dairy',
    'Coffee & Tea',
    'Bakery & Grains',
    'Produce & Herbs',
    'Cheese & Sauces',
    'Packaging',
  ]),
  quantity: z.number().finite().min(0, 'Initial quantity must be 0 or greater.'),
  unit: z.enum(['kg', 'g', 'L', 'ml', 'pcs', 'packs']),
  reorderThreshold: z
    .number()
    .finite()
    .min(0, 'Reorder threshold must be 0 or greater.'),
  unitCost: z.number().finite().min(0, 'Unit cost must be 0 or greater.'),
  branchId: z.string().min(1).optional(),
});

export const stockAdjustmentSchema = z.object({
  ingredientId: z.string().min(1, 'Ingredient selection is required.'),
  type: z.enum(['add', 'deduct', 'set']),
  movementType: z
    .enum([
      'purchase_received',
      'sale_consumption',
      'manual_adjustment',
      'waste',
      'transfer',
      'return',
      'stock_correction',
    ])
    .optional()
    .default('manual_adjustment'),
  amount: z.number().finite().min(0, 'Adjustment quantity must be 0 or greater.'),
  reason: z.string().trim().max(240),
});

export const placeOrderSchema = z
  .object({
    orderType: z.enum(['Dine-In', 'Takeaway', 'Delivery']),
    channelLabel: z.string().trim().min(1, 'Channel label is required.').max(80),
    tableOrRef: z.string().trim().max(40).optional(),
    customerName: z.string().trim().max(80).optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
    paymentMethod: z
      .enum(['cash', 'upi', 'card', 'aggregator', 'demo'])
      .optional()
      .default('demo'),
    paymentCollected: z.boolean().optional().default(true),
    discountType: z.enum(['none', 'flat', 'percent']).optional().default('none'),
    discountValue: z
      .number()
      .finite('Discount must be a valid number.')
      .min(0, 'Discount cannot be negative.')
      .optional()
      .default(0),
    items: z
      .array(
        z.object({
          cartKey: z.string().min(1),
          productId: z.string().min(1),
          productName: z.string().min(1),
          sku: z.string().min(1),
          station: z.enum(['Hot Bar', 'Cold Bar', 'Grill & Bakery', 'Pizza Oven']),
          basePrice: z.number().finite().min(0),
          taxRate: z.number().finite().min(0).max(1),
          quantity: z.number().int().positive('Item quantity must be at least 1.').max(500),
          variantId: z.string().optional(),
          variantName: z.string().optional(),
          variantDelta: z.number().finite(),
          addons: z.array(productAddonSchema),
          specialInstructions: z.string().max(200).optional(),
        }),
      )
      .min(1, 'Order must contain at least one item.'),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === 'percent' && data.discountValue > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discountValue'],
        message: 'Percentage discount cannot exceed 100%.',
      });
    }
  });

export const refundOrderSchema = z.object({
  orderId: z.string().min(1, 'Order ID is required.'),
  amount: z.number().finite('Refund amount must be valid.').positive('Refund amount must be greater than ₹0.'),
  reason: z.string().trim().min(2, 'Please provide a refund reason.').max(240),
});

export const cancelOrderSchema = z.object({
  orderId: z.string().min(1, 'Order ID is required.'),
  reason: z.string().trim().min(2, 'Please provide a cancellation reason.').max(240),
});

export const settleOrderPaymentSchema = z.object({
  orderId: z.string().min(1, 'Order ID is required.'),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'aggregator', 'demo']),
  providerRef: z.string().trim().max(80).optional(),
});

export const updateOrderItemKitchenStatusSchema = z.object({
  orderId: z.string().min(1, 'Order ID is required.'),
  orderItemId: z.string().min(1, 'Order item ID is required.'),
  status: z.enum(['New', 'Preparing', 'Ready', 'Completed']),
});

export const recipeItemInputSchema = z.object({
  ingredientId: z.string().min(1, 'Ingredient selection is required.'),
  quantity: z
    .number()
    .finite('Quantity must be a valid number.')
    .positive('Ingredient quantity must be greater than zero.'),
  unit: z.enum(['kg', 'g', 'L', 'ml', 'pcs', 'packs']),
  wastagePct: z
    .number()
    .finite()
    .min(0, 'Wastage % cannot be negative.')
    .max(100, 'Wastage % cannot exceed 100.')
    .default(0),
});

export const recipeUpsertSchema = z
  .object({
    productId: z.string().min(1, 'Product selection is required.'),
    variantId: z.string().optional(),
    yieldQty: z
      .number()
      .finite()
      .positive('Yield quantity must be greater than zero.')
      .default(1),
    notes: z.string().trim().max(240).optional(),
    items: z
      .array(recipeItemInputSchema)
      .min(1, 'Recipe must include at least one ingredient.'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < data.items.length; i += 1) {
      const id = data.items[i].ingredientId;
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['items', i, 'ingredientId'],
          message: 'Duplicate ingredient in recipe.',
        });
      }
      seen.add(id);
    }
  });

export const supplierItemInputSchema = z.object({
  ingredientId: z.string().min(1, 'Ingredient is required.'),
  contractedUnitCost: z.number().finite().min(0, 'Unit cost cannot be negative.'),
  leadTimeDays: z.number().int().min(0).max(90).default(2),
  supplierSku: z.string().trim().max(40).optional(),
});

export const supplierUpsertSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, 'Supplier name is required.').max(120),
  contactName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(30).optional(),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
      message: 'Enter a valid contact email.',
    })
    .optional(),
  gstin: z.string().trim().max(20).optional(),
  status: z.enum(['active', 'inactive']).default('active'),
  items: z.array(supplierItemInputSchema).default([]),
});

export const purchaseOrderCreateSchema = z.object({
  branchId: z.string().min(1, 'Receiving outlet is required.'),
  supplierId: z.string().min(1, 'Supplier selection is required.'),
  expectedDate: z.string().trim().max(20).optional(),
  taxAmount: z.number().finite().min(0).default(0),
  items: z
    .array(
      z.object({
        ingredientId: z.string().min(1),
        orderedQty: z.number().finite().positive('Ordered quantity must be positive.'),
        unitCost: z.number().finite().min(0, 'Unit cost cannot be negative.'),
      }),
    )
    .min(1, 'Add at least one line item to the purchase order.'),
});

export const grnReceiveSchema = z.object({
  purchaseOrderId: z.string().min(1),
  supplierInvoiceRef: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(240).optional(),
  receipts: z
    .array(
      z.object({
        poItemId: z.string().min(1),
        receivedQty: z.number().finite().min(0),
      }),
    )
    .refine((arr) => arr.some((r) => r.receivedQty > 0), {
      message: 'Enter at least one positive received quantity.',
    }),
});

export const customerUpsertSchema = z.object({
  id: z.string().optional(),
  fullName: z.string().trim().min(2, 'Customer name is required.').max(100),
  phone: z.string().trim().max(30).optional(),
  email: z
    .string()
    .trim()
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
      message: 'Enter a valid email address.',
    })
    .optional(),
  segment: z.enum(['vip', 'regular', 'new', 'at_risk']).default('regular'),
  marketingOptIn: z.boolean().default(false),
  notes: z.string().trim().max(300).optional(),
});

export const loyaltyAdjustSchema = z.object({
  customerId: z.string().min(1),
  pointsDelta: z
    .number()
    .int('Points adjustment must be a whole number.')
    .refine((v) => v !== 0, { message: 'Points delta cannot be zero.' }),
  reason: z.string().trim().min(2, 'Reason is required.').max(160),
});
