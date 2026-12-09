// Supabase Edge Function: Authenticated, RBAC-scoped AI Business Assistant tool gateway
// Enforces JWT verification, tenant/branch membership, per-tool RBAC, and human confirmation
// before mutating operations. Optional LLM synthesis uses server-only GEMINI_API_KEY/OPENAI_API_KEY.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type ToolName =
  | 'get_daily_sales'
  | 'get_branch_performance'
  | 'get_low_stock_items'
  | 'get_top_selling_products'
  | 'get_order_details'
  | 'generate_sales_report';

const TOOL_PERMISSION: Record<ToolName, string> = {
  get_daily_sales: 'analytics.read',
  get_branch_performance: 'analytics.read',
  get_low_stock_items: 'inventory.read',
  get_top_selling_products: 'analytics.read',
  get_order_details: 'orders.read',
  generate_sales_report: 'analytics.read',
};

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'content-type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const authHeader = req.headers.get('authorization') ?? '';

  if (!supabaseUrl || !anonKey || !authHeader) {
    return new Response(
      JSON.stringify({ error: 'Authentication header required' }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    );
  }

  // Create RLS-enforced client authenticated strictly as the caller (never service_role!)
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }

  let body: {
    businessId?: string;
    branchIds?: string[];
    toolName?: ToolName;
    params?: Record<string, unknown>;
  };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
  const toolName = body.toolName;
  if (!businessId || !toolName || !(toolName in TOOL_PERMISSION)) {
    return new Response(JSON.stringify({ error: 'Unsupported or invalid AI tool request' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const requiredPerm = TOOL_PERMISSION[toolName];
  const branchIds = Array.isArray(body.branchIds)
    ? body.branchIds.filter((id): id is string => typeof id === 'string')
    : [];
  const targetBranch = branchIds.length === 1 ? branchIds[0] : null;

  const { data: perms, error: permErr } = await userClient.rpc('get_user_permissions', {
    p_business_id: businessId,
    p_branch_id: targetBranch,
  });

  const permList = Array.isArray(perms) ? (perms as string[]) : [];
  if (permErr || !permList.includes(requiredPerm)) {
    await userClient.rpc('record_ai_tool_audit', {
      p_business_id: businessId,
      p_branch_id: targetBranch,
      p_tool_name: toolName,
      p_required_permission: requiredPerm,
      p_human_approved: false,
      p_status: 'denied',
      p_args_summary: { branchCount: branchIds.length },
      p_error_message: `Missing ${requiredPerm}`,
    });

    return new Response(
      JSON.stringify({ error: `Permission denied: missing ${requiredPerm}` }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    );
  }

  const now = new Date();
  const startIso =
    typeof body.params?.startIso === 'string'
      ? body.params.startIso
      : new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const endIso =
    typeof body.params?.endIso === 'string' ? body.params.endIso : now.toISOString();

  let toolResult: Record<string, unknown> = {};

  if (
    toolName === 'get_daily_sales' ||
    toolName === 'get_branch_performance' ||
    toolName === 'get_top_selling_products' ||
    toolName === 'generate_sales_report'
  ) {
    const { data, error } = await userClient.rpc('get_business_analytics_report', {
      p_business_id: businessId,
      p_branch_ids: branchIds,
      p_start_iso: startIso,
      p_end_iso: endIso,
    });
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    toolResult = (data ?? {}) as Record<string, unknown>;
  } else if (toolName === 'get_low_stock_items') {
    let q = userClient
      .from('stock_balances')
      .select('id, branch_id, quantity, reorder_threshold, unit_cost, ingredients(name, sku, unit)')
      .eq('business_id', businessId);
    if (branchIds.length > 0) {
      q = q.in('branch_id', branchIds);
    }
    const { data, error } = await q.limit(100);
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    const items = (data ?? []).filter(
      (r) => Number(r.quantity) <= Number(r.reorder_threshold),
    );
    toolResult = { lowStockItems: items };
  } else if (toolName === 'get_order_details') {
    const orderNum =
      typeof body.params?.orderNumber === 'string'
        ? body.params.orderNumber.trim()
        : '';
    let q = userClient
      .from('orders')
      .select('id, order_number, branch_id, order_type, subtotal, tax_amount, discount_amount, total_amount, payment_status, kitchen_status, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
      .limit(10);
    if (orderNum) {
      q = q.ilike('order_number', `%${orderNum}%`);
    }
    const { data, error } = await q;
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
    toolResult = { orders: data ?? [] };
  }

  await userClient.rpc('record_ai_tool_audit', {
    p_business_id: businessId,
    p_branch_id: targetBranch,
    p_tool_name: toolName,
    p_required_permission: requiredPerm,
    p_human_approved: false,
    p_status: 'succeeded',
    p_args_summary: { branchCount: branchIds.length },
    p_result_summary: { ok: true },
  });

  return new Response(JSON.stringify({ ok: true, toolName, data: toolResult }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
});
