import { getSupabaseClient } from '../../lib/supabase';
import type {
  AiChatMessage,
  AiPendingAction,
  AiToolInvocation,
} from '../../types/ai';
import type { PermissionCode } from '../../types/auth';
import type {
  Branch,
  Business,
  Customer,
  Ingredient,
  Order,
  Product,
  Recipe,
  StockMovement,
} from '../../types/domain';
import { formatINR, formatQuantity, getIngredientStatus } from '../../utils/format';
import { computeAnalyticsReportFromState } from '../analytics/analyticsReportService';
import { logger } from '../observability/logger';

export interface AssistantExecutionContext {
  dataMode: 'demo' | 'supabase';
  business: Business;
  branchScopeIds: string[];
  branches: Branch[];
  permissions: Set<PermissionCode>;
  orders: Order[];
  products: Product[];
  ingredients: Ingredient[];
  stockMovements: StockMovement[];
  recipes: Recipe[];
  customers: Customer[];
}

async function auditSupabaseToolCall(params: {
  businessId: string;
  branchId: string | null;
  toolName: string;
  requiredPermission: PermissionCode;
  humanApproved: boolean;
  status: 'succeeded' | 'denied' | 'failed';
  argsSummary: Record<string, unknown>;
  resultSummary?: Record<string, unknown>;
  errorMessage?: string;
}) {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.rpc('record_ai_tool_audit', {
      p_business_id: params.businessId,
      p_branch_id: params.branchId,
      p_tool_name: params.toolName,
      p_required_permission: params.requiredPermission,
      p_human_approved: params.humanApproved,
      p_status: params.status,
      p_args_summary: params.argsSummary,
      p_result_summary: params.resultSummary ?? {},
      p_error_message: params.errorMessage ?? null,
    });
  } catch (err) {
    logger.warn('unknown', 'Failed to persist AI tool audit log', {
      toolName: params.toolName,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function recordApprovedActionAudit(params: {
  dataMode: 'demo' | 'supabase';
  businessId: string;
  branchId: string | null;
  action: AiPendingAction;
  status: 'succeeded' | 'failed';
  errorMessage?: string;
}): Promise<void> {
  logger.info('system', `AI approved action ${params.status}: ${params.action.payload.type}`, {
    businessId: params.businessId,
    target: params.action.targetLabel,
    humanApproved: true,
    permission: params.action.requiredPermission,
  });

  if (params.dataMode === 'supabase') {
    await auditSupabaseToolCall({
      businessId: params.businessId,
      branchId: params.branchId,
      toolName: params.action.payload.type,
      requiredPermission: params.action.requiredPermission,
      humanApproved: true,
      status: params.status,
      argsSummary: { target: params.action.targetLabel },
      resultSummary: { outcome: params.status },
      errorMessage: params.errorMessage,
    });
  }
}

function detectMutatingProposal(
  prompt: string,
  ctx: AssistantExecutionContext,
): {
  deniedMessage?: string;
  pendingAction?: AiPendingAction;
  content?: string;
} {
  const lower = prompt.toLowerCase();

  // 1. Cancel Order Proposal
  const cancelMatch = lower.match(/\bcancel\b.*?(ord-\d+)/i);
  if (cancelMatch) {
    const orderNum = cancelMatch[1].toUpperCase();
    if (!ctx.permissions.has('orders.cancel')) {
      return {
        deniedMessage: `Authorization blocked: cancelling orders requires the \`orders.cancel\` permission for ${ctx.business.name}.`,
      };
    }
    const target = ctx.orders.find(
      (o) => o.orderNumber.toUpperCase() === orderNum,
    );
    if (!target) {
      return {
        deniedMessage: `Order ${orderNum} was not found in your active branch scope.`,
      };
    }
    if (target.kitchenStatus === 'Cancelled' || target.orderStatus === 'cancelled') {
      return {
        deniedMessage: `Order ${target.orderNumber} is already cancelled.`,
      };
    }
    return {
      content: `I found **${target.orderNumber}** (${target.orderType} · ${formatINR(target.totalAmount)}, current kitchen status: ${target.kitchenStatus}). Cancelling an order requires explicit human confirmation below.`,
      pendingAction: {
        id: `act-prop-${Date.now()}`,
        title: `Cancel Order ${target.orderNumber}`,
        description: `Cancel ${target.orderType} order ${target.orderNumber} (${formatINR(target.totalAmount)}) and record reason in order status history.`,
        requiredPermission: 'orders.cancel',
        targetLabel: target.orderNumber,
        payload: {
          type: 'cancel_order',
          orderId: target.id,
          orderNumber: target.orderNumber,
          reason: 'Requested via AI Assistant (Human Approved)',
        },
      },
    };
  }

  // 2. Refund Order Proposal
  const refundMatch =
    lower.match(/\brefund\b.*?(\d+(?:\.\d+)?)\s*(?:inr|₹|on|for)?\s*(ord-\d+)/i) ??
    lower.match(/\brefund\b.*?(ord-\d+).*?(\d+(?:\.\d+)?)/i);
  if (refundMatch) {
    const firstIsOrd = refundMatch[1].toUpperCase().startsWith('ORD-');
    const orderNum = (firstIsOrd ? refundMatch[1] : refundMatch[2]).toUpperCase();
    const amount = Number(firstIsOrd ? refundMatch[2] : refundMatch[1]);
    if (!ctx.permissions.has('orders.refund')) {
      return {
        deniedMessage: `Authorization blocked: issuing refunds requires the \`orders.refund\` permission.`,
      };
    }
    const target = ctx.orders.find(
      (o) => o.orderNumber.toUpperCase() === orderNum,
    );
    if (!target) {
      return {
        deniedMessage: `Order ${orderNum} was not found in your active branch scope.`,
      };
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > target.totalAmount) {
      return {
        deniedMessage: `Refund amount must be between ₹1 and ${formatINR(target.totalAmount)}.`,
      };
    }
    return {
      content: `Prepared a refund proposal of **${formatINR(amount, true)}** on **${target.orderNumber}** (Order Total: ${formatINR(target.totalAmount, true)}). Approve below to issue the refund cleanly through the payment ledger.`,
      pendingAction: {
        id: `act-prop-${Date.now()}`,
        title: `Issue ${formatINR(amount, true)} Refund on ${target.orderNumber}`,
        description: `Record partial/full refund transaction on ${target.orderNumber} without altering kitchen state.`,
        requiredPermission: 'orders.refund',
        targetLabel: target.orderNumber,
        payload: {
          type: 'refund_order',
          orderId: target.id,
          orderNumber: target.orderNumber,
          amount,
          reason: 'AI Assistant approved refund request',
        },
      },
    };
  }

  // 3. Product Price Change Proposal (e.g. "update/set/change price of Cappuccino to 240")
  const priceMatch = prompt.match(
    /(?:price\s+(?:of|for)\s+|reprice\s+)([a-zA-Z0-9\s&-]+?)\s+(?:to|at)\s+(?:₹|inr\s*)?(\d+(?:\.\d+)?)/i,
  );
  if (priceMatch) {
    const query = priceMatch[1].trim().toLowerCase();
    const newPrice = Math.round(Number(priceMatch[2]) * 100) / 100;
    if (!ctx.permissions.has('menu.write')) {
      return {
        deniedMessage: `Authorization blocked: updating menu prices requires \`menu.write\` permission.`,
      };
    }
    const product = ctx.products.find((p) =>
      p.name.toLowerCase().includes(query),
    );
    if (!product) {
      return {
        deniedMessage: `No menu item matching "${priceMatch[1].trim()}" was found in ${ctx.business.name}.`,
      };
    }
    if (!Number.isFinite(newPrice) || newPrice <= 0) {
      return { deniedMessage: 'Menu price must be greater than ₹0.' };
    }
    return {
      content: `Found **${product.name}** (SKU ${product.sku}) currently priced at **${formatINR(product.price)}**. Confirm below to update its catalog price to **${formatINR(newPrice)}**.`,
      pendingAction: {
        id: `act-prop-${Date.now()}`,
        title: `Update ${product.name} Price: ${formatINR(product.price)} -> ${formatINR(newPrice)}`,
        description: `Modifies catalog base selling price for ${product.name} (${product.sku}).`,
        requiredPermission: 'menu.write',
        targetLabel: product.name,
        payload: {
          type: 'update_product_price',
          productId: product.id,
          productName: product.name,
          oldPrice: product.price,
          newPrice,
        },
      },
    };
  }

  // 4. Stock Restock / Adjustment Proposal (e.g. "add/restock 5 to Arabica" or "deduct/waste 2 from Milk")
  const stockMatch = prompt.match(
    /\b(add|restock|deduct|waste)\s+(\d+(?:\.\d+)?)\s*(?:kg|g|l|ml|pcs|packs)?\s*(?:to|on|of|from)?\s*([a-zA-Z0-9\s&-]+)/i,
  );
  if (stockMatch) {
    const verb = stockMatch[1].toLowerCase();
    const amount = Number(stockMatch[2]);
    const ingNeedle = stockMatch[3].trim().toLowerCase();
    if (!ctx.permissions.has('inventory.adjust')) {
      return {
        deniedMessage: `Authorization blocked: modifying stock balances requires \`inventory.adjust\` permission.`,
      };
    }
    const ing = ctx.ingredients.find((i) =>
      i.name.toLowerCase().includes(ingNeedle),
    );
    if (!ing) {
      return {
        deniedMessage: `No ingredient matching "${stockMatch[3].trim()}" found in the current branch scope.`,
      };
    }
    const adjustmentType: 'add' | 'deduct' =
      verb === 'deduct' || verb === 'waste' ? 'deduct' : 'add';
    return {
      content: `Located **${ing.name}** (on hand: ${formatQuantity(ing.quantity, ing.unit)}, threshold: ${formatQuantity(ing.reorderThreshold, ing.unit)}). Confirm below to post an auditable stock ledger ${adjustmentType === 'add' ? 'addition' : 'deduction'} of **${formatQuantity(amount, ing.unit)}**.`,
      pendingAction: {
        id: `act-prop-${Date.now()}`,
        title: `${adjustmentType === 'add' ? 'Restock' : 'Deduct'} ${formatQuantity(amount, ing.unit)} · ${ing.name}`,
        description: `Updates branch stock balance and appends an immutable stock_movements ledger entry.`,
        requiredPermission: 'inventory.adjust',
        targetLabel: ing.name,
        payload: {
          type: 'adjust_stock',
          ingredientId: ing.id,
          ingredientName: ing.name,
          unit: ing.unit,
          adjustmentType,
          amount,
          reason:
            verb === 'waste'
              ? 'Waste logged via AI Assistant (Human Approved)'
              : 'Stock adjustment via AI Assistant (Human Approved)',
        },
      },
    };
  }

  // 5. Permission / Role edits must happen through RBAC screens (explicit governance guard)
  if (
    /\b(permission|role|grant admin|promote|suspend user|employee access)\b/i.test(
      lower,
    )
  ) {
    return {
      deniedMessage:
        'Employee role and permission changes must be performed explicitly inside Users & Permissions (/users-permissions) or Employees (/employees) with `members.manage` verification.',
    };
  }

  return {};
}

export async function processAssistantPrompt(
  prompt: string,
  ctx: AssistantExecutionContext,
): Promise<AiChatMessage> {
  const now = new Date().toISOString();
  const branchId = ctx.branchScopeIds.length === 1 ? ctx.branchScopeIds[0] : null;

  // Check mutating proposal first so AI never executes destructive side effects silently
  const mutating = detectMutatingProposal(prompt, ctx);
  if (mutating.deniedMessage) {
    return {
      id: `msg-ast-${Date.now()}`,
      role: 'assistant',
      content: mutating.deniedMessage,
      timestamp: now,
      approvalStatus: 'none',
    };
  }
  if (mutating.pendingAction && mutating.content) {
    return {
      id: `msg-ast-${Date.now()}`,
      role: 'assistant',
      content: mutating.content,
      timestamp: now,
      pendingAction: mutating.pendingAction,
      approvalStatus: 'pending',
    };
  }

  const lower = prompt.toLowerCase();
  const toolCalls: AiToolInvocation[] = [];
  const summaryLines: string[] = [];

  const wantsInventory =
    /\b(stock|inventory|low[- ]stock|out[- ]of[- ]stock|shortage\w*|reorder\w*|wastage|waste|ingredient\w*)\b/i.test(
      lower,
    );
  const wantsBranch =
    /\b(branch\w*|outlet\w*|store\w*|location\w*|indiranagar|koramangala|bandra|compare)\b/i.test(
      lower,
    );
  const wantsProducts =
    /\b(product\w*|top|best|selling|menu|margin\w*|food cost|sku\w*|coffee|pizza|chai)\b/i.test(
      lower,
    );
  const wantsOrderLookup = /\bord-\d+/i.test(lower);
  const wantsAnomaly =
    /\b(anomal\w*|cancel\w*|refund\w*|unpaid|pending|sla|delay\w*|overdue|risk\w*|issue\w*|audit\w*)\b/i.test(
      lower,
    );
  const wantsCustomer = /\b(customer\w*|crm|vip|loyalty|guest\w*|repeat)\b/i.test(
    lower,
  );
  const wantsReport =
    /\b(report\w*|summary|summaries|brief|daily|sales|revenue|gst|tax\w*|profit\w*)\b/i.test(
      lower,
    );

  // Compute deterministic analytics over scoped records (last 7 days + today)
  const todayReport = computeAnalyticsReportFromState({
    source: ctx.dataMode === 'supabase' ? 'supabase_rpc' : 'demo_computed',
    branchIds: ctx.branchScopeIds,
    branches: ctx.branches,
    dateFilter: { preset: 'today', customStart: '', customEnd: '' },
    orders: ctx.orders,
    products: ctx.products,
    ingredients: ctx.ingredients,
    stockMovements: ctx.stockMovements,
    recipes: ctx.recipes,
  });

  const yesterdayReport = computeAnalyticsReportFromState({
    source: ctx.dataMode === 'supabase' ? 'supabase_rpc' : 'demo_computed',
    branchIds: ctx.branchScopeIds,
    branches: ctx.branches,
    dateFilter: { preset: 'yesterday', customStart: '', customEnd: '' },
    orders: ctx.orders,
    products: ctx.products,
    ingredients: ctx.ingredients,
    stockMovements: ctx.stockMovements,
    recipes: ctx.recipes,
  });

  const weekReport = computeAnalyticsReportFromState({
    source: ctx.dataMode === 'supabase' ? 'supabase_rpc' : 'demo_computed',
    branchIds: ctx.branchScopeIds,
    branches: ctx.branches,
    dateFilter: { preset: '7d', customStart: '', customEnd: '' },
    orders: ctx.orders,
    products: ctx.products,
    ingredients: ctx.ingredients,
    stockMovements: ctx.stockMovements,
    recipes: ctx.recipes,
  });

  const runToolWithPermission = async (
    toolName: AiToolInvocation['toolName'],
    requiredPermission: PermissionCode,
    build: () => Omit<AiToolInvocation, 'id' | 'toolName' | 'requiredPermission' | 'status' | 'executedAt'>,
  ) => {
    if (!ctx.permissions.has(requiredPermission)) {
      toolCalls.push({
        id: `tc-${toolName}-${Date.now()}`,
        toolName,
        requiredPermission,
        status: 'denied',
        summary: `Denied: role lacks '${requiredPermission}' permission.`,
        executedAt: now,
      });
      if (ctx.dataMode === 'supabase') {
        await auditSupabaseToolCall({
          businessId: ctx.business.id,
          branchId,
          toolName,
          requiredPermission,
          humanApproved: false,
          status: 'denied',
          argsSummary: { branchCount: ctx.branchScopeIds.length },
          errorMessage: `Missing ${requiredPermission}`,
        });
      }
      return false;
    }

    const body = build();
    toolCalls.push({
      id: `tc-${toolName}-${Date.now()}-${toolCalls.length}`,
      toolName,
      requiredPermission,
      status: 'succeeded',
      executedAt: now,
      ...body,
    });
    if (ctx.dataMode === 'supabase') {
      await auditSupabaseToolCall({
        businessId: ctx.business.id,
        branchId,
        toolName,
        requiredPermission,
        humanApproved: false,
        status: 'succeeded',
        argsSummary: { branchCount: ctx.branchScopeIds.length },
        resultSummary: { summary: body.summary },
      });
    }
    return true;
  };

  if (wantsReport || (!wantsInventory && !wantsBranch && !wantsProducts && !wantsOrderLookup && !wantsAnomaly && !wantsCustomer)) {
    const ok = await runToolWithPermission('get_daily_sales', 'analytics.read', () => {
      const yGross = yesterdayReport.summary.grossSales;
      const deltaPct =
        yGross > 0
          ? `${(((todayReport.summary.grossSales - yGross) / yGross) * 100).toFixed(1)}% vs yesterday`
          : 'No yesterday baseline';
      return {
        summary: `Today: ${formatINR(todayReport.summary.grossSales)} gross (${todayReport.summary.totalOrders} orders) · 7d: ${formatINR(weekReport.summary.grossSales)}`,
        kpis: [
          {
            label: 'Today Gross Sales',
            value: formatINR(todayReport.summary.grossSales),
            note: deltaPct,
          },
          {
            label: 'Today Net (ex-GST)',
            value: formatINR(todayReport.summary.netSales),
            note: `GST ${formatINR(todayReport.summary.taxes)}`,
          },
          {
            label: 'AOV (Today)',
            value: formatINR(todayReport.summary.avgOrderValue),
            note: `${todayReport.summary.totalOrders} active orders`,
          },
          {
            label: '7-Day Gross Profit',
            value: formatINR(weekReport.summary.grossProfit),
            note: `Food Cost ${weekReport.summary.foodCostPct.toFixed(1)}%`,
          },
        ],
      };
    });
    if (ok) {
      summaryLines.push(
        `Today's revenue stands at **${formatINR(todayReport.summary.grossSales)}** gross (**${formatINR(todayReport.summary.netSales)}** net ex-GST across ${todayReport.summary.totalOrders} active orders, AOV **${formatINR(todayReport.summary.avgOrderValue)}**). Over the last 7 days, gross profit is **${formatINR(weekReport.summary.grossProfit)}** at **${weekReport.summary.foodCostPct.toFixed(1)}%** food cost.`,
      );
    }
  }

  if (wantsInventory) {
    const ok = await runToolWithPermission('get_low_stock_items', 'inventory.read', () => {
      const flagged = ctx.ingredients
        .filter((i) => getIngredientStatus(i) !== 'in_stock')
        .sort((a, b) => a.quantity - b.quantity);
      const branchMap = new Map(ctx.branches.map((b) => [b.id, b.code]));
      return {
        summary: `${flagged.length} ingredient balance(s) at or below reorder threshold · Stock wastage (7d): ${formatINR(weekReport.summary.stockWastageValue)}`,
        columns: ['Ingredient', 'Outlet', 'On Hand', 'Reorder At', 'Status'],
        rows: flagged.slice(0, 8).map((ing) => [
          ing.name,
          branchMap.get(ing.branchId) ?? ing.branchId,
          formatQuantity(ing.quantity, ing.unit),
          formatQuantity(ing.reorderThreshold, ing.unit),
          getIngredientStatus(ing) === 'out_of_stock' ? 'Out of Stock' : 'Low Stock',
        ]),
      };
    });
    if (ok) {
      const oos = ctx.ingredients.filter((i) => getIngredientStatus(i) === 'out_of_stock');
      const low = ctx.ingredients.filter((i) => getIngredientStatus(i) === 'low_stock');
      summaryLines.push(
        `Inventory scan shows **${oos.length} out-of-stock** and **${low.length} low-stock** item balances (7-day spoilage/waste cost: **${formatINR(weekReport.summary.stockWastageValue)}**). Recommend raising a PO or requesting a human-approved restock.`,
      );
    }
  }

  if (wantsBranch) {
    const ok = await runToolWithPermission('get_branch_performance', 'analytics.read', () => ({
      summary: `Comparing ${weekReport.byBranch.length} active branch(es) over Last 7 days`,
      columns: ['Branch', 'Code', 'Orders', 'Gross Sales', 'Net Sales'],
      rows: weekReport.byBranch.map((b) => [
        b.branchName,
        b.branchCode,
        b.ordersCount,
        formatINR(b.grossSales),
        formatINR(b.netSales),
      ]),
    }));
    if (ok && weekReport.byBranch.length > 0) {
      const top = [...weekReport.byBranch].sort((a, b) => b.grossSales - a.grossSales)[0];
      summaryLines.push(
        `Across ${weekReport.byBranch.length} scoped outlet(s) over the last 7 days, **${top.branchName} (${top.branchCode})** leads with **${formatINR(top.grossSales)}** gross across **${top.ordersCount}** orders.`,
      );
    }
  }

  if (wantsProducts) {
    const ok = await runToolWithPermission('get_top_selling_products', 'analytics.read', () => ({
      summary: `Top ${Math.min(5, weekReport.byProduct.length)} products ranked by 7-day revenue`,
      columns: ['Product', 'Units', 'Revenue', 'Gross Profit', 'Food Cost %'],
      rows: weekReport.byProduct.slice(0, 5).map((p) => [
        p.productName,
        p.unitsSold,
        formatINR(p.revenue),
        formatINR(p.grossProfit),
        `${p.foodCostPct.toFixed(1)}%`,
      ]),
    }));
    if (ok && weekReport.byProduct.length > 0) {
      const top = weekReport.byProduct[0];
      summaryLines.push(
        `Top revenue SKU (7d): **${top.productName}** with **${top.unitsSold} units** generating **${formatINR(top.revenue)}** (${top.foodCostPct.toFixed(1)}% food cost).`,
      );
    }
  }

  if (wantsOrderLookup) {
    const orderNumMatch = prompt.match(/ord-\d+/i);
    const needle = orderNumMatch ? orderNumMatch[0].toUpperCase() : '';
    const ok = await runToolWithPermission('get_order_details', 'orders.read', () => {
      const matches = ctx.orders
        .filter((o) => !needle || o.orderNumber.toUpperCase() === needle)
        .slice(0, 5);
      return {
        summary: matches.length
          ? `Retrieved ${matches.length} order record(s)`
          : `No order matching ${needle} found`,
        columns: ['Order #', 'Channel', 'Total', 'Payment', 'Kitchen'],
        rows: matches.map((o) => [
          o.orderNumber,
          o.orderType,
          formatINR(o.totalAmount, true),
          o.paymentStatus,
          o.kitchenStatus,
        ]),
      };
    });
    if (ok) {
      summaryLines.push(`Looked up order details for **${needle || 'recent orders'}**.`);
    }
  }

  if (wantsAnomaly) {
    const ok = await runToolWithPermission('detect_order_anomalies', 'orders.read', () => {
      const unpaid = ctx.orders.filter(
        (o) => o.paymentStatus === 'Pending' && o.kitchenStatus !== 'Cancelled',
      );
      const cancelled = ctx.orders.filter(
        (o) => o.kitchenStatus === 'Cancelled' || o.orderStatus === 'cancelled',
      );
      const refunded = ctx.orders.filter(
        (o) => o.paymentStatus === 'Refunded' || (o.refundedAmount ?? 0) > 0,
      );
      const nowMs = new Date().getTime();
      const delayed = ctx.orders.filter(
        (o) =>
          (o.kitchenStatus === 'New' || o.kitchenStatus === 'Preparing') &&
          (nowMs - new Date(o.createdAt).getTime()) / 60000 >= 15,
      );
      return {
        summary: `${unpaid.length} unpaid active · ${delayed.length} KDS >=15m · ${cancelled.length} cancelled · ${refunded.length} refunded`,
        kpis: [
          { label: 'Unpaid Active Orders', value: String(unpaid.length) },
          { label: 'Kitchen >= 15m SLA', value: String(delayed.length) },
          { label: 'Cancelled Orders', value: String(cancelled.length) },
          {
            label: 'Refunds (7d)',
            value: formatINR(weekReport.summary.refunds),
            note: `${refunded.length} order(s)`,
          },
        ],
      };
    });
    if (ok) {
      summaryLines.push(
        'Anomaly check complete: verify any pending unpaid tickets and KDS orders running past 15 minutes in Orders (/orders) and KDS (/kds).',
      );
    }
  }

  if (wantsCustomer && ctx.permissions.has('customers.manage')) {
    const vips = ctx.customers.filter((c) => c.segment === 'vip').length;
    const optedIn = ctx.customers.filter((c) => c.marketingOptIn).length;
    summaryLines.push(
      `Customer CRM holds **${ctx.customers.length} guest profiles** (${vips} VIP, ${optedIn} marketing opted-in).`,
    );
  }

  if (summaryLines.length === 0) {
    summaryLines.push(
      'Unable to summarize metrics because your active role lacks the required permissions (`analytics.read`, `inventory.read`, or `orders.read`).',
    );
  }

  return {
    id: `msg-ast-${Date.now()}`,
    role: 'assistant',
    content: summaryLines.join('\n\n'),
    timestamp: now,
    toolCalls,
    approvalStatus: 'none',
  };
}
