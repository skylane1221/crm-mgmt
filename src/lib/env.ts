export type DataMode = 'supabase' | 'demo';
export type AppEnvironment = 'development' | 'staging' | 'production';

export interface RuntimeEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  requestedDataMode: DataMode;
  effectiveDataMode: DataMode;
  isSupabaseConfigured: boolean;
  configError: string | null;
  appEnv: AppEnvironment;
  observabilityEndpoint: string | null;
}

function decodeJwtRoleUnsafe(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    const payload = JSON.parse(json) as { role?: unknown };
    return typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function parseRuntimeEnv(rawEnv: {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_DATA_MODE?: string;
  VITE_APP_ENV?: string;
  VITE_OBSERVABILITY_ENDPOINT?: string;
}): RuntimeEnv {
  const supabaseUrl = (rawEnv.VITE_SUPABASE_URL ?? '').trim();
  const supabaseAnonKey = (rawEnv.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const rawMode = (rawEnv.VITE_DATA_MODE ?? '').trim().toLowerCase();
  const rawAppEnv = (rawEnv.VITE_APP_ENV ?? '').trim().toLowerCase();
  const rawObsEndpoint = (rawEnv.VITE_OBSERVABILITY_ENDPOINT ?? '').trim();

  const appEnv: AppEnvironment =
    rawAppEnv === 'production' || rawAppEnv === 'staging'
      ? rawAppEnv
      : 'development';

  const observabilityEndpoint =
    rawObsEndpoint.length > 0 && isValidHttpUrl(rawObsEndpoint)
      ? rawObsEndpoint
      : null;

  const hasUrl = supabaseUrl.length > 0;
  const hasKey = supabaseAnonKey.length > 0;

  let configError: string | null = null;
  let isSupabaseConfigured = false;

  if (hasUrl || hasKey) {
    if (!hasUrl || !hasKey) {
      configError =
        'Both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set together.';
    } else if (!isValidHttpUrl(supabaseUrl)) {
      configError = 'VITE_SUPABASE_URL must be a valid http(s) URL.';
    } else if (decodeJwtRoleUnsafe(supabaseAnonKey) === 'service_role') {
      configError =
        'Security violation: service_role keys must never be exposed in frontend VITE_SUPABASE_ANON_KEY.';
    } else {
      isSupabaseConfigured = true;
    }
  }

  const requestedDataMode: DataMode =
    rawMode === 'supabase'
      ? 'supabase'
      : rawMode === 'demo'
        ? 'demo'
        : isSupabaseConfigured
          ? 'supabase'
          : 'demo';

  if (requestedDataMode === 'supabase' && !isSupabaseConfigured && !configError) {
    configError =
      'VITE_DATA_MODE=supabase requires VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.';
  }

  const effectiveDataMode: DataMode =
    configError !== null || (requestedDataMode === 'supabase' && isSupabaseConfigured)
      ? 'supabase'
      : requestedDataMode === 'demo'
        ? 'demo'
        : 'supabase';

  return {
    supabaseUrl,
    supabaseAnonKey,
    requestedDataMode,
    effectiveDataMode,
    isSupabaseConfigured,
    configError,
    appEnv,
    observabilityEndpoint,
  };
}

export const runtimeEnv: RuntimeEnv = parseRuntimeEnv({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_DATA_MODE: import.meta.env.VITE_DATA_MODE,
  VITE_APP_ENV: import.meta.env.VITE_APP_ENV,
  VITE_OBSERVABILITY_ENDPOINT: import.meta.env.VITE_OBSERVABILITY_ENDPOINT,
});
