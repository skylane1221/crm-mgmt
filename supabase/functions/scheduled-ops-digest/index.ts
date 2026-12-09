// Supabase Edge Function: Scheduled background digest & reconciliation runner
// Trigger via Supabase pg_cron or authenticated scheduler using CRON_SECRET

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function safeMatchSecret(incoming: string, expected: string): boolean {
  if (!incoming || !expected || incoming.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < incoming.length; i += 1) {
    diff |= incoming.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'content-type': 'application/json' },
    });
  }

  const cronSecret = Deno.env.get('CRON_SECRET') ?? '';
  const authHeader = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!cronSecret || !safeMatchSecret(authHeader, cronSecret)) {
    return new Response(JSON.stringify({ error: 'Unauthorized scheduled invocation' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase server credentials' }), {
      status: 503,
      headers: { 'content-type': 'application/json' },
    });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: businesses, error: bizError } = await adminClient
    .from('businesses')
    .select('id')
    .is('deleted_at', null);

  if (bizError) {
    return new Response(JSON.stringify({ error: 'Failed to enumerate businesses' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  const results: Array<{ businessId: string; ok: boolean }> = [];
  for (const biz of businesses ?? []) {
    const { error } = await adminClient.rpc('run_operational_digest_jobs', {
      p_business_id: biz.id,
      p_trigger_type: 'scheduled',
    });
    results.push({ businessId: biz.id, ok: !error });
  }

  return new Response(
    JSON.stringify({
      ok: true,
      processedBusinesses: results.length,
      failedCount: results.filter((r) => !r.ok).length,
      completedAt: new Date().toISOString(),
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
});
