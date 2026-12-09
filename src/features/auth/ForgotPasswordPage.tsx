import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Mail } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { forgotPasswordSchema } from './authSchemas';
import { authService } from '../../services/auth/authService';
import { useAuth } from '../../state/AuthContext';
import { Button } from '../../components/ui/Button';

export function ForgotPasswordPage() {
  const { isSupabaseConfigured } = useAuth();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = forgotPasswordSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email.');
      return;
    }

    setSubmitting(true);
    const res = await authService.requestPasswordReset(parsed.data.email);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    setSent(true);
  };

  return (
    <AuthLayout
      title="Reset your password"
      subtitle="We'll send a password recovery link to your registered email."
    >
      {sent ? (
        <div className="space-y-4 text-xs">
          <div className="rounded-[6px] border border-[var(--color-success-border)] bg-[var(--color-success-soft)] p-3.5 flex items-start gap-2.5 text-[var(--color-success)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Recovery email requested</div>
              <div className="text-[var(--color-text-subtle)] mt-1">
                If an account exists for <strong>{email}</strong>, a recovery
                link has been dispatched.
              </div>
            </div>
          </div>

          <Link to="/auth/sign-in" className="block">
            <Button variant="secondary" size="md" className="w-full">
              Back to Sign In
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="forgot-email"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Work Email
            </label>
            <input
              id="forgot-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="aarav@roastandhearth.in"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={submitting || !isSupabaseConfigured}
            className="w-full"
          >
            <Mail className="h-4 w-4" />
            {submitting ? 'Sending link...' : 'Send Recovery Link'}
          </Button>

          <div className="pt-3 border-t border-[var(--color-border)] text-center text-xs text-[var(--color-text-muted)]">
            Remembered your password?{' '}
            <Link
              to="/auth/sign-in"
              className="font-semibold text-[var(--color-primary)] hover:underline"
            >
              Back to Sign In
            </Link>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
