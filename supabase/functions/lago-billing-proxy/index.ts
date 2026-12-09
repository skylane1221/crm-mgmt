// Supabase Edge Function: Isolated Lago REST Billing Proxy (AGPL-3.0 Decoupled Adapter)
// Deploy with: supabase functions deploy lago-billing-proxy
// Required Supabase Secrets: SUPABASE_URL, SUPABASE_ANON_KEY
// Optional External Lago Secrets (strictly server-side): LAGO_API_URL, LAGO_API_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

interface ProxyRequestBody {
  businessId?: string;
  action?: 'sync_customer' | 'sync_subscription' | 'ingest_event' | 'fetch_invoices';
  payload?: Record<string, unknown>;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const authHeader = req.headers.get('authorization') ?? '';

  if (!supabaseUrl || !anonKey || !authHeader) {
    return new Response(JSON.stringify({ error: 'Missing authentication context' }), {
      status: 401,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
    });
  }

  let body: ProxyRequestBody;
  try {
    body = (await req.json()) as ProxyRequestBody;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON request body' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
    });
  }

  const businessId = typeof body.businessId === 'string' ? body.businessId.trim() : '';
  const action = body.action;
  if (!businessId || !action) {
    return new Response(JSON.stringify({ error: 'businessId and action are required' }), {
      status: 400,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
    });
  }

  // Forward caller JWT so PostgreSQL RLS & user_has_permission verify business.manage cleanly
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: permissions, error: permErr } = await userClient.rpc('get_user_permissions', {
    p_business_id: businessId,
    p_branch_id: null,
  });

  if (permErr || !Array.isArray(permissions) || !permissions.includes('business.manage')) {
    return new Response(
      JSON.stringify({ error: 'Permission denied: business.manage required for external billing sync' }),
      { status: 403, headers: { ...CORS_HEADERS, 'content-type': 'application/json' } },
    );
  }

  const lagoApiUrl = (Deno.env.get('LAGO_API_URL') ?? '').replace(/\/$/, '');
  const lagoApiKey = Deno.env.get('LAGO_API_KEY') ?? '';

  if (!lagoApiUrl || !lagoApiKey) {
    return new Response(
      JSON.stringify({
        configured: false,
        licensingBoundary: 'AGPL-3.0 decoupled external API only',
        message:
          'External Lago service not configured (LAGO_API_URL / LAGO_API_KEY unset). Native Supabase billing & entitlement tables remain active.',
      }),
      { status: 503, headers: { ...CORS_HEADERS, 'content-type': 'application/json' } },
    );
  }

  const endpointMap: Record<NonNullable<ProxyRequestBody['action']>, { method: string; path: string }> = {
    sync_customer: { method: 'POST', path: '/api/v1/customers' },
    sync_subscription: { method: 'POST', path: '/api/v1/subscriptions' },
    ingest_event: { method: 'POST', path: '/api/v1/events' },
    fetch_invoices: {
      method: 'GET',
      path: `/api/v1/invoices?external_customer_id=${encodeURIComponent(businessId)}`,
    },
  };

  const target = endpointMap[action];
  const upstreamResp = await fetch(`${lagoApiUrl}${target.path}`, {
    method: target.method,
    headers: {
      Authorization: `Bearer ${lagoApiKey}`,
      'Content-Type': 'application/json',
    },
    body: target.method === 'POST' ? JSON.stringify(body.payload ?? {}) : undefined,
  });

  const upstreamJson = await upstreamResp.json().catch(() => ({}));
  return new Response(
    JSON.stringify({
      configured: true,
      ok: upstreamResp.ok,
      status: upstreamResp.status,
      data: upstreamJson,
    }),
    {
      status: upstreamResp.ok ? 200 : upstreamResp.status,
      headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
    },
  );
});
