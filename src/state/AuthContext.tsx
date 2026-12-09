import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { runtimeEnv, type DataMode } from '../lib/env';
import { authService, type UserProfile } from '../services/auth/authService';

export type AuthStatus =
  | 'loading'
  | 'authenticated'
  | 'unauthenticated'
  | 'demo'
  | 'config_error';

interface AuthContextValue {
  status: AuthStatus;
  authMode: DataMode;
  isSupabaseConfigured: boolean;
  configError: string | null;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  sessionExpiredNotice: boolean;
  isPasswordRecovery: boolean;
  clearSessionExpiredNotice: () => void;
  clearPasswordRecovery: () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const isSupabaseMode = runtimeEnv.effectiveDataMode === 'supabase';

  const [status, setStatus] = useState<AuthStatus>(() => {
    if (runtimeEnv.configError) return 'config_error';
    if (!isSupabaseMode) return 'demo';
    return 'loading';
  });
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  const hadActiveSessionRef = useRef(false);
  const manualSignOutRef = useRef(false);

  const applyAuthenticatedSession = useCallback(async (nextSession: Session) => {
    hadActiveSessionRef.current = true;
    setSession(nextSession);
    setUser(nextSession.user);
    setStatus('authenticated');
    setSessionExpiredNotice(false);

    const pendingToken = authService.consumePendingInviteToken();
    if (pendingToken) {
      await authService.acceptInvitationToken(pendingToken);
    }

    const loadedProfile = await authService.fetchUserProfile(nextSession.user);
    setProfile(loadedProfile);
  }, []);

  useEffect(() => {
    if (runtimeEnv.configError || !isSupabaseMode) {
      return;
    }

    let mounted = true;

    const init = async () => {
      const res = await authService.getSession();
      if (!mounted) return;

      if (res.data) {
        await applyAuthenticatedSession(res.data);
      } else {
        setSession(null);
        setUser(null);
        setProfile(null);
        setStatus('unauthenticated');
      }
    };

    void init();

    const unsubscribe = authService.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }

      if (nextSession) {
        void applyAuthenticatedSession(nextSession);
      } else {
        const unexpectedDrop =
          hadActiveSessionRef.current && !manualSignOutRef.current;
        hadActiveSessionRef.current = false;
        manualSignOutRef.current = false;
        setSession(null);
        setUser(null);
        setProfile(null);
        setStatus('unauthenticated');
        if (unexpectedDrop) {
          setSessionExpiredNotice(true);
        }
      }
    });

    return () => {
      mounted = false;
      unsubscribe?.();
    };
  }, [applyAuthenticatedSession, isSupabaseMode]);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    const loaded = await authService.fetchUserProfile(user);
    setProfile(loaded);
  }, [user]);

  const signOut = useCallback(async () => {
    manualSignOutRef.current = true;
    await authService.signOut();
    hadActiveSessionRef.current = false;
    setSession(null);
    setUser(null);
    setProfile(null);
    setStatus(isSupabaseMode ? 'unauthenticated' : 'demo');
  }, [isSupabaseMode]);

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(false);
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        status,
        authMode: runtimeEnv.effectiveDataMode,
        isSupabaseConfigured: runtimeEnv.isSupabaseConfigured,
        configError: runtimeEnv.configError,
        session,
        user,
        profile,
        sessionExpiredNotice,
        isPasswordRecovery,
        clearSessionExpiredNotice,
        clearPasswordRecovery,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
