import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../state/AuthContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import { Card } from '../../components/ui/Card';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { status, configError, isPasswordRecovery } = useAuth();
  const { loading: accessLoading, needsOnboarding } = useAuthorization();
  const location = useLocation();

  if (status === 'loading' || (status === 'authenticated' && accessLoading)) {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center p-4">
        <div className="rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 shadow-[var(--shadow-xs)] text-xs font-medium text-[var(--color-text-muted)]">
          Verifying workspace session...
        </div>
      </div>
    );
  }

  if (status === 'config_error') {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-6 space-y-3">
          <div className="flex items-center gap-2 text-[var(--color-danger)]">
            <AlertTriangle className="h-5 w-5" />
            <h1 className="text-sm font-semibold">
              Backend Configuration Required
            </h1>
          </div>
          <p className="text-xs text-[var(--color-text-subtle)] leading-relaxed">
            {configError ||
              'Supabase environment configuration is invalid or missing.'}
          </p>
          <p className="text-[11px] text-[var(--color-text-muted)]">
            Check <code className="font-mono">.env.local</code> against{' '}
            <code className="font-mono">.env.example</code> and restart the dev
            server.
          </p>
        </Card>
      </div>
    );
  }

  if (isPasswordRecovery && location.pathname !== '/auth/reset-password') {
    return <Navigate to="/auth/reset-password" replace />;
  }

  if (status === 'unauthenticated') {
    return (
      <Navigate
        to="/auth/sign-in"
        state={{ from: location.pathname + location.search }}
        replace
      />
    );
  }

  if (needsOnboarding && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  return <>{children}</>;
}
