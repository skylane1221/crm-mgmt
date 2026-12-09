import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, UserPlus } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { signUpSchema } from './authSchemas';
import { authService } from '../../services/auth/authService';
import { useAuth } from '../../state/AuthContext';
import { Button } from '../../components/ui/Button';

export function SignUpPage() {
  const { status, isSupabaseConfigured } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const initialInvite = searchParams.get('invite') ?? '';
  const initialEmail = searchParams.get('email') ?? '';

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteToken, setInviteToken] = useState(initialInvite);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);

  if (status === 'authenticated') {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = signUpSchema.safeParse({
      fullName,
      email,
      password,
      confirmPassword,
      inviteToken: inviteToken || undefined,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check your input.');
      return;
    }

    setSubmitting(true);
    const res = await authService.signUp(parsed.data);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    if (res.data?.needsEmailVerification) {
      setVerificationSent(true);
    } else {
      navigate('/', { replace: true });
    }
  };

  if (verificationSent) {
    return (
      <AuthLayout
        title="Verify your email"
        subtitle="Confirm your account to complete FOODOS onboarding."
      >
        <div className="space-y-4 text-xs">
          <div className="rounded-[6px] border border-[var(--color-success-border)] bg-[var(--color-success-soft)] p-3.5 flex items-start gap-2.5 text-[var(--color-success)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Confirmation email sent</div>
              <div className="text-[var(--color-text-subtle)] mt-1">
                We sent a verification link to <strong>{email}</strong>. Open
                the link to activate your account
                {inviteToken ? ' and accept your team invitation' : ''}.
              </div>
            </div>
          </div>

          <Link to="/auth/sign-in" className="block">
            <Button variant="secondary" size="md" className="w-full">
              Return to Sign In
            </Button>
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={inviteToken ? 'Accept Team Invitation' : 'Create FOODOS Account'}
      subtitle={
        inviteToken
          ? 'Register with the invited email to join your organization.'
          : 'Set up your operator credentials to manage outlets.'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="signup-name"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Full Name
          </label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Aarav Sharma"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>

        <div>
          <label
            htmlFor="signup-email"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Work Email
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="aarav@roastandhearth.in"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="signup-password"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Password
            </label>
            <input
              id="signup-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 chars"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
            />
          </div>

          <div>
            <label
              htmlFor="signup-confirm"
              className="block text-xs font-medium text-[var(--color-text)] mb-1"
            >
              Confirm Password
            </label>
            <input
              id="signup-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repeat password"
              className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="signup-invite"
            className="block text-xs font-medium text-[var(--color-text)] mb-1"
          >
            Invitation Code (Optional)
          </label>
          <input
            id="signup-invite"
            type="text"
            value={inviteToken}
            onChange={(e) => setInviteToken(e.target.value)}
            placeholder="Paste branch invitation token if provided"
            className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs font-mono"
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={submitting || !isSupabaseConfigured}
          className="w-full"
        >
          <UserPlus className="h-4 w-4" />
          {submitting ? 'Creating account...' : 'Create Account'}
        </Button>

        <div className="pt-3 border-t border-[var(--color-border)] text-center text-xs text-[var(--color-text-muted)]">
          Already have an account?{' '}
          <Link
            to="/auth/sign-in"
            className="font-semibold text-[var(--color-primary)] hover:underline"
          >
            Sign in
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
