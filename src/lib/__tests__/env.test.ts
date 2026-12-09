import { describe, expect, it } from 'vitest';
import { parseRuntimeEnv } from '../env';

function makeFakeJwt(role: string): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ role, iss: 'supabase' }));
  return `${header}.${payload}.sig`;
}

describe('parseRuntimeEnv', () => {
  it('defaults to demo mode when no env vars are provided', () => {
    const env = parseRuntimeEnv({});
    expect(env.effectiveDataMode).toBe('demo');
    expect(env.isSupabaseConfigured).toBe(false);
    expect(env.configError).toBeNull();
  });

  it('enables supabase mode when valid URL and anon JWT are supplied', () => {
    const env = parseRuntimeEnv({
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: makeFakeJwt('anon'),
    });
    expect(env.effectiveDataMode).toBe('supabase');
    expect(env.isSupabaseConfigured).toBe(true);
    expect(env.configError).toBeNull();
  });

  it('rejects service_role keys in frontend environment variables', () => {
    const env = parseRuntimeEnv({
      VITE_SUPABASE_URL: 'https://example-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: makeFakeJwt('service_role'),
    });
    expect(env.isSupabaseConfigured).toBe(false);
    expect(env.configError).toMatch(/service_role/i);
    expect(env.effectiveDataMode).toBe('supabase');
  });

  it('does not silently fall back to demo mode when VITE_DATA_MODE=supabase is missing keys', () => {
    const env = parseRuntimeEnv({
      VITE_DATA_MODE: 'supabase',
    });
    expect(env.effectiveDataMode).toBe('supabase');
    expect(env.configError).toMatch(/requires VITE_SUPABASE_URL/i);
  });
});
