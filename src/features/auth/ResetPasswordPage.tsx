import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { resetPasswordSchema } from './authSchemas';
import { authService } from '../../services/auth/authService';
import { useAuth } from '../../state/AuthContext';
import { Button } from '../../components/ui/Button';

export function ResetPasswordPage() {
  const { isSupabaseConfigured, clearPasswordRecovery } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = resetPasswordSchema.safeParse({ password, confirmPassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid password.');
      return;
    }

    setSubmitting(true);
    const res = await authService.updatePassword(parsed.data.password);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    clearPasswordRecovery();
    navigate('/', { replace: true });
  };

  return (
    <AuthLayout
      title="Set new password"
      subtitle="Choose a strong password for your FOODOS operator account."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="reset-password"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            New Password
          </label>
          <input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>

        <div>
          <label
            htmlFor="reset-confirm"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Confirm New Password
          </label>
          <input
            id="reset-confirm"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter new password"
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
          <KeyRound className="h-4 w-4" />
          {submitting ? 'Updating password...' : 'Update Password'}
        </Button>

        <div className="pt-3 border-t border-[var(--color-border)] text-center text-xs text-[var(--color-text-muted)]">
          <Link
            to="/auth/sign-in"
            className="font-semibold text-[var(--color-primary)] hover:underline"
          >
            Return to Sign In
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
