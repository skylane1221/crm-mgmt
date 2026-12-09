import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { runtimeEnv } from './env';

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the browser Supabase client when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
 * are validly configured. Never falls back to hardcoded keys or service-role credentials.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!runtimeEnv.isSupabaseConfigured || runtimeEnv.configError) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createClient(
      runtimeEnv.supabaseUrl,
      runtimeEnv.supabaseAnonKey,
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
          storageKey: 'foodos_supabase_auth_v1',
        },
      },
    );
  }

  return cachedClient;
}
