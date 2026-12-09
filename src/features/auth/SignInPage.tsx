import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { signInSchema } from './authSchemas';
import { authService } from '../../services/auth/authService';
import { useAuth } from '../../state/AuthContext';
import { Button } from '../../components/ui/Button';

export function SignInPage() {
  const {
    status,
    isSupabaseConfigured,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from =
    (location.state as { from?: string } | null)?.from || '/';

  if (status === 'authenticated') {
    return <Navigate to={from} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    clearSessionExpiredNotice();

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid credentials.');
      return;
    }

    setSubmitting(true);
    const res = await authService.signInWithPassword(parsed.data);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    navigate(from, { replace: true });
  };

  return (
    <AuthLayout
      title="Sign in to FOODOS"
      subtitle="Access your outlets, POS terminals, KDS, and inventory ledger."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {sessionExpiredNotice && (
          <div className="rounded-[6px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] px-3 py-2 text-xs text-[var(--color-warning-text)]">
            Your session expired or was signed out. Please sign in again.
          </div>
        )}

        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="signin-email"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Work Email
          </label>
          <input
            id="signin-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="aarav@roastandhearth.in"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="signin-password"
              className="block text-xs font-medium text-[var(--color-text)]"
            >
              Password
            </label>
            <Link
              to="/auth/forgot-password"
              className="text-[11px] font-medium text-[var(--color-primary)] hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="signin-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-9 pl-3 pr-9 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={submitting || !isSupabaseConfigured}
          className="w-full"
        >
          <LogIn className="h-4 w-4" />
          {submitting ? 'Signing in...' : 'Sign In'}
        </Button>

        <div className="pt-3 border-t border-[var(--color-border)] text-center text-xs text-[var(--color-text-muted)]">
          New organization or invited teammate?{' '}
          <Link
            to="/auth/sign-up"
            className="font-semibold text-[var(--color-primary)] hover:underline"
          >
            Create account
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
