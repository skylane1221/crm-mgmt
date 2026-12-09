import { z } from 'zod';
import type {
  DashboardLayoutAst,
  DashboardWidgetBlock,
  DashboardWidgetProps,
  DashboardWidgetType,
} from '../../types/dashboard';

export interface WidgetEditableField {
  name: keyof DashboardWidgetProps;
  label: string;
  fieldType: 'text' | 'select' | 'number' | 'boolean';
  options?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
}

export interface DashboardWidgetDefinition {
  type: DashboardWidgetType;
  label: string;
  category: 'Financials' | 'Operations' | 'Inventory' | 'CRM';
  description: string;
  defaultProps: DashboardWidgetProps;
  editableFields: WidgetEditableField[];
}

const UNSAFE_HTML_SCRIPT_RE = /<script|javascript:|onerror=|onload=/i;

const safeDisplayText = (maxLen: number) =>
  z
    .string()
    .trim()
    .min(1, 'Field cannot be empty.')
    .max(maxLen)
    .refine((v) => !UNSAFE_HTML_SCRIPT_RE.test(v), {
      message: 'Unsafe script or HTML attributes are prohibited.',
    });

const optionalSafeText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .refine((v) => !UNSAFE_HTML_SCRIPT_RE.test(v), {
      message: 'Unsafe script or HTML attributes are prohibited.',
    })
    .optional();

export const WIDGET_TYPES = [
  'RevenueOverview',
  'OrderVolume',
  'TopProducts',
  'LowStockAlerts',
  'BranchComparison',
  'ProfitTrends',
  'KitchenPerformance',
  'CustomerMetrics',
] as const;

export const dashboardWidgetBlockSchema = z.object({
  id: z.string().trim().min(1).max(64),
  type: z.enum(WIDGET_TYPES),
  props: z.object({
    title: safeDisplayText(80),
    subtitle: optionalSafeText(140),
    span: z.enum(['full', 'half']),
    limit: z.number().int().min(1).max(12).optional(),
    showChannelMix: z.boolean().optional(),
  }),
});

export const dashboardLayoutAstSchema = z.object({
  root: z.object({
    props: z.object({
      title: safeDisplayText(80),
      columns: z.literal(2),
    }),
  }),
  content: z
    .array(dashboardWidgetBlockSchema)
    .min(1, 'Dashboard layout must contain at least one widget.')
    .max(16, 'Dashboard layout cannot exceed 16 widgets.'),
});

export const DASHBOARD_COMPONENT_REGISTRY: Record<
  DashboardWidgetType,
  DashboardWidgetDefinition
> = {
  RevenueOverview: {
    type: 'RevenueOverview',
    label: 'Revenue Overview',
    category: 'Financials',
    description:
      'Displays gross sales, net revenue ex-GST, tax collected, and gross margin trend chart.',
    defaultProps: {
      title: 'Revenue Overview & Trend',
      subtitle: 'Gross vs net sales & tax breakdown (INR)',
      span: 'full',
      showChannelMix: false,
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'full', label: 'Full Width (2 Columns)' },
          { value: 'half', label: 'Half Width (1 Column)' },
        ],
      },
    ],
  },
  OrderVolume: {
    type: 'OrderVolume',
    label: 'Order Volume & Channel Mix',
    category: 'Operations',
    description:
      'Active vs cancelled tickets, average order value (AOV), and optional channel split.',
    defaultProps: {
      title: 'Order Volume & Channel Mix',
      subtitle: 'Dine-In, Delivery & Takeaway share',
      span: 'half',
      showChannelMix: true,
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
      {
        name: 'showChannelMix',
        label: 'Show Channel Split Chart',
        fieldType: 'boolean',
      },
    ],
  },
  TopProducts: {
    type: 'TopProducts',
    label: 'Top-Selling Products',
    category: 'Financials',
    description: 'Revenue-ranked menu SKUs with units sold and gross profit.',
    defaultProps: {
      title: 'Top-Selling Products',
      subtitle: 'Ranked by revenue in selected window',
      span: 'half',
      limit: 5,
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
      {
        name: 'limit',
        label: 'Max Products Shown',
        fieldType: 'number',
        min: 2,
        max: 10,
      },
    ],
  },
  LowStockAlerts: {
    type: 'LowStockAlerts',
    label: 'Low-Stock Alerts',
    category: 'Inventory',
    description: 'Out-of-stock and low-stock ingredients below branch thresholds.',
    defaultProps: {
      title: 'Low-Stock Threshold Monitor',
      subtitle: 'Live branch inventory shortages',
      span: 'half',
      limit: 6,
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
      {
        name: 'limit',
        label: 'Max Alerts Shown',
        fieldType: 'number',
        min: 3,
        max: 12,
      },
    ],
  },
  BranchComparison: {
    type: 'BranchComparison',
    label: 'Branch Comparison',
    category: 'Operations',
    description: 'Side-by-side outlet order volume, gross sales, and net sales.',
    defaultProps: {
      title: 'Outlet-Wise Performance',
      subtitle: 'Orders and sales by branch',
      span: 'half',
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
    ],
  },
  ProfitTrends: {
    type: 'ProfitTrends',
    label: 'Profit & Food Cost Economics',
    category: 'Financials',
    description:
      'Gross profit, estimated BOM COGS, food cost percentage, and wastage value.',
    defaultProps: {
      title: 'Unit Economics & Profit',
      subtitle: 'COGS, Food Cost % & Gross Profit',
      span: 'half',
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
    ],
  },
  KitchenPerformance: {
    type: 'KitchenPerformance',
    label: 'Kitchen Performance & SLA',
    category: 'Operations',
    description:
      'Active ticket queue breakdown (New, Preparing, Ready) and >=15m SLA watch.',
    defaultProps: {
      title: 'Kitchen Queue & SLA Monitor',
      subtitle: 'Live prep stage backlog',
      span: 'half',
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
    ],
  },
  CustomerMetrics: {
    type: 'CustomerMetrics',
    label: 'Customer & Loyalty Metrics',
    category: 'CRM',
    description:
      'Registered guests, VIP count, marketing opt-in consent, and loyalty points.',
    defaultProps: {
      title: 'Customer CRM & Loyalty Snapshot',
      subtitle: 'Segmentation & consent metrics',
      span: 'half',
    },
    editableFields: [
      { name: 'title', label: 'Widget Title', fieldType: 'text' },
      { name: 'subtitle', label: 'Subtitle', fieldType: 'text' },
      {
        name: 'span',
        label: 'Grid Width',
        fieldType: 'select',
        options: [
          { value: 'half', label: 'Half Width (1 Column)' },
          { value: 'full', label: 'Full Width (2 Columns)' },
        ],
      },
    ],
  },
};

export const DEFAULT_DASHBOARD_LAYOUT_AST: DashboardLayoutAst = {
  root: {
    props: {
      title: 'Executive Custom Workspace',
      columns: 2,
    },
  },
  content: [
    {
      id: 'blk-revenue-overview',
      type: 'RevenueOverview',
      props: { ...DASHBOARD_COMPONENT_REGISTRY.RevenueOverview.defaultProps },
    },
    {
      id: 'blk-order-volume',
      type: 'OrderVolume',
      props: { ...DASHBOARD_COMPONENT_REGISTRY.OrderVolume.defaultProps },
    },
    {
      id: 'blk-profit-trends',
      type: 'ProfitTrends',
      props: { ...DASHBOARD_COMPONENT_REGISTRY.ProfitTrends.defaultProps },
    },
    {
      id: 'blk-top-products',
      type: 'TopProducts',
      props: { ...DASHBOARD_COMPONENT_REGISTRY.TopProducts.defaultProps },
    },
    {
      id: 'blk-low-stock',
      type: 'LowStockAlerts',
      props: { ...DASHBOARD_COMPONENT_REGISTRY.LowStockAlerts.defaultProps },
    },
    {
      id: 'blk-branch-comparison',
      type: 'BranchComparison',
      props: { ...DASHBOARD_COMPONENT_REGISTRY.BranchComparison.defaultProps },
    },
  ],
};

export function createWidgetBlock(type: DashboardWidgetType): DashboardWidgetBlock {
  const def = DASHBOARD_COMPONENT_REGISTRY[type];
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return {
    id: `blk-${type.toLowerCase()}-${suffix}`,
    type,
    props: { ...def.defaultProps },
  };
}

export function validateDashboardLayoutAst(raw: unknown): {
  valid: boolean;
  data?: DashboardLayoutAst;
  error?: string;
} {
  const parsed = dashboardLayoutAstSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      valid: false,
      error:
        parsed.error.issues[0]?.message ??
        'Invalid dashboard layout configuration.',
    };
  }
  return {
    valid: true,
    data: parsed.data,
  };
}
