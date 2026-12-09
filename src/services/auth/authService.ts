import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabase';
import type { SignInInput, SignUpInput } from '../../features/auth/authSchemas';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  avatarUrl: string | null;
}

export interface AuthResult<T = void> {
  data: T | null;
  error: string | null;
}

const PENDING_INVITE_STORAGE_KEY = 'foodos_pending_invite_token';

function normalizeAuthError(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message);
    if (msg.toLowerCase().includes('invalid login credentials')) {
      return 'Invalid email or password.';
    }
    if (msg.toLowerCase().includes('email not confirmed')) {
      return 'Please verify your email address before signing in.';
    }
    return msg;
  }
  return 'Authentication request failed. Please try again.';
}

export const authService = {
  savePendingInviteToken(token: string | undefined): void {
    if (typeof window === 'undefined') return;
    if (token && token.trim()) {
      window.sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, token.trim());
    }
  },

  consumePendingInviteToken(): string | null {
    if (typeof window === 'undefined') return null;
    const token = window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    if (token) {
      window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    }
    return token;
  },

  async getSession(): Promise<AuthResult<Session | null>> {
    const client = getSupabaseClient();
    if (!client) {
      return { data: null, error: 'Supabase client is not configured.' };
    }
    try {
      const { data, error } = await client.auth.getSession();
      if (error) return { data: null, error: normalizeAuthError(error) };
      return { data: data.session, error: null };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  async fetchUserProfile(user: User): Promise<UserProfile> {
    const fallback: UserProfile = {
      id: user.id,
      fullName:
        (typeof user.user_metadata?.full_name === 'string' &&
          user.user_metadata.full_name) ||
        user.email?.split('@')[0] ||
        'Team Member',
      email: user.email ?? '',
      phone: null,
      avatarUrl: null,
    };

    const client = getSupabaseClient();
    if (!client) return fallback;

    try {
      const { data, error } = await client
        .from('profiles')
        .select('id, full_name, email, phone, avatar_url')
        .eq('id', user.id)
        .maybeSingle();

      if (error || !data) return fallback;

      return {
        id: data.id,
        fullName: data.full_name || fallback.fullName,
        email: data.email || fallback.email,
        phone: data.phone ?? null,
        avatarUrl: data.avatar_url ?? null,
      };
    } catch {
      return fallback;
    }
  },

  async signInWithPassword(
    input: SignInInput,
  ): Promise<AuthResult<{ session: Session | null; user: User | null }>> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        data: null,
        error:
          'Supabase Auth is not configured. Populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
      };
    }

    try {
      const { data, error } = await client.auth.signInWithPassword({
        email: input.email.trim(),
        password: input.password,
      });
      if (error) return { data: null, error: normalizeAuthError(error) };
      return {
        data: { session: data.session, user: data.user },
        error: null,
      };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  async signUp(input: SignUpInput): Promise<
    AuthResult<{
      needsEmailVerification: boolean;
      user: User | null;
    }>
  > {
    const client = getSupabaseClient();
    if (!client) {
      return {
        data: null,
        error:
          'Supabase Auth is not configured. Populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
      };
    }

    if (input.inviteToken) {
      this.savePendingInviteToken(input.inviteToken);
    }

    try {
      const redirectOrigin =
        typeof window !== 'undefined' ? window.location.origin : undefined;

      const { data, error } = await client.auth.signUp({
        email: input.email.trim(),
        password: input.password,
        options: {
          data: {
            full_name: input.fullName.trim(),
          },
          emailRedirectTo: redirectOrigin ? `${redirectOrigin}/` : undefined,
        },
      });

      if (error) return { data: null, error: normalizeAuthError(error) };

      const needsEmailVerification = !data.session;
      if (data.session && input.inviteToken) {
        await this.acceptInvitationToken(input.inviteToken);
        this.consumePendingInviteToken();
      }

      return {
        data: {
          needsEmailVerification,
          user: data.user,
        },
        error: null,
      };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  async acceptInvitationToken(token: string): Promise<AuthResult> {
    const client = getSupabaseClient();
    if (!client) {
      return { data: null, error: 'Supabase client is not configured.' };
    }

    try {
      const { error } = await client.rpc('accept_business_invitation', {
        p_token: token.trim(),
      });
      if (error) return { data: null, error: normalizeAuthError(error) };
      return { data: undefined, error: null };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  async requestPasswordReset(email: string): Promise<AuthResult> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        data: null,
        error:
          'Supabase Auth is not configured. Populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.',
      };
    }

    try {
      const redirectTo =
        typeof window !== 'undefined'
          ? `${window.location.origin}/auth/reset-password`
          : undefined;
      const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
        redirectTo,
      });
      if (error) return { data: null, error: normalizeAuthError(error) };
      return { data: undefined, error: null };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  async updatePassword(newPassword: string): Promise<AuthResult> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        data: null,
        error: 'Supabase Auth is not configured.',
      };
    }

    try {
      const { error } = await client.auth.updateUser({
        password: newPassword,
      });
      if (error) return { data: null, error: normalizeAuthError(error) };
      return { data: undefined, error: null };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  async signOut(): Promise<AuthResult> {
    const client = getSupabaseClient();
    if (!client) return { data: undefined, error: null };

    try {
      const { error } = await client.auth.signOut();
      if (error) return { data: null, error: normalizeAuthError(error) };
      return { data: undefined, error: null };
    } catch (err) {
      return { data: null, error: normalizeAuthError(err) };
    }
  },

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: Session | null) => void,
  ): (() => void) | null {
    const client = getSupabaseClient();
    if (!client) return null;
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange(callback);
    return () => subscription.unsubscribe();
  },
};
