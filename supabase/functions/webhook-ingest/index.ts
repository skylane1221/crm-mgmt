// Supabase Edge Function: Signature-verified, idempotent webhook ingestion
// Deploy with: supabase functions deploy webhook-ingest --no-verify-jwt
// Required Supabase Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// WEBHOOK_SECRET_RAZORPAY / WEBHOOK_SECRET_STRIPE / WEBHOOK_SECRET_SWIGGY / WEBHOOK_SECRET_ZOMATO / WEBHOOK_SECRET_LAGO

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

type SupportedProvider = 'razorpay' | 'stripe' | 'swiggy' | 'zomato' | 'lago';

const SUPPORTED_PROVIDERS = new Set<SupportedProvider>([
  'razorpay',
  'stripe',
  'swiggy',
  'zomato',
  'lago',
]);

function constantTimeEqualHex(a: string, b: string): boolean {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (cleanA.length === 0 || cleanA.length !== cleanB.length) return false;
  let diff = 0;
  for (let i = 0; i < cleanA.length; i += 1) {
    diff |= cleanA.charCodeAt(i) ^ cleanB.charCodeAt(i);
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'content-type': 'application/json' },
    });
  }

  const url = new URL(req.url);
  const providerRaw = (url.searchParams.get('provider') ?? req.headers.get('x-foodos-provider') ?? '')
    .trim()
    .toLowerCase();

  if (!SUPPORTED_PROVIDERS.has(providerRaw as SupportedProvider)) {
    return new Response(JSON.stringify({ error: 'Unsupported webhook provider' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }
  const provider = providerRaw as SupportedProvider;

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const signingSecret = Deno.env.get(`WEBHOOK_SECRET_${provider.toUpperCase()}`) ?? '';

  if (!supabaseUrl || !serviceRoleKey || !signingSecret) {
    return new Response(
      JSON.stringify({ error: 'Webhook endpoint missing server configuration' }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    );
  }

  const rawBody = await req.text();
  const correlationId =
    req.headers.get('x-correlation-id') ?? `wh-${crypto.randomUUID().slice(0, 12)}`;

  const incomingSig = (
    req.headers.get('x-razorpay-signature') ??
    req.headers.get('x-lago-signature') ??
    req.headers.get('x-webhook-signature') ??
    req.headers.get('x-signature') ??
    ''
  ).replace(/^sha256=/i, '');

  const expectedHex = await computeHmacSha256Hex(signingSecret, rawBody);
  const signatureValid = constantTimeEqualHex(incomingSig, expectedHex);

  let parsedPayload: Record<string, unknown>;
  try {
    parsedPayload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON webhook body' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  const externalEventId = String(
    parsedPayload.event_id ??
      parsedPayload.id ??
      req.headers.get('x-event-id') ??
      correlationId,
  );
  const eventType = String(parsedPayload.event ?? parsedPayload.type ?? 'unknown');
  const businessId =
    typeof parsedPayload.business_id === 'string' && parsedPayload.business_id.length > 0
      ? parsedPayload.business_id
      : null;

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await adminClient.rpc('process_verified_webhook_event', {
    p_provider: provider,
    p_external_event_id: externalEventId,
    p_event_type: eventType,
    p_business_id: businessId,
    p_signature_valid: signatureValid,
    p_payload: parsedPayload,
    p_correlation_id: correlationId,
  });

  if (error) {
    return new Response(
      JSON.stringify({ error: 'Failed to persist webhook event', correlationId }),
      { status: 500, headers: { 'content-type': 'application/json' } },
    );
  }

  if (!signatureValid) {
    return new Response(
      JSON.stringify({ error: 'Invalid webhook signature', correlationId }),
      { status: 401, headers: { 'content-type': 'application/json' } },
    );
  }

  return new Response(
    JSON.stringify({
      ok: true,
      correlationId,
      webhookId: data?.id,
      status: data?.status,
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
});
