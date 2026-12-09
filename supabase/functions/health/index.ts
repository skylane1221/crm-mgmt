// Supabase Edge Function: Public-safe operational health check endpoint
// Never returns credentials, environment secrets, or tenant PII.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

Deno.serve(async (): Promise<Response> => {
  const startedAt = Date.now();
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

  let dbStatus: 'healthy' | 'degraded' = 'degraded';
  if (supabaseUrl && anonKey) {
    const client = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await client.from('plans').select('code').limit(1);
    if (!error) {
      dbStatus = 'healthy';
    }
  }

  const overall = dbStatus === 'healthy' ? 'ok' : 'degraded';
  return new Response(
    JSON.stringify({
      status: overall,
      service: 'foodos-api',
      checks: {
        database: dbStatus,
      },
      latencyMs: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    }),
    {
      status: overall === 'ok' ? 200 : 503,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    },
  );
});
