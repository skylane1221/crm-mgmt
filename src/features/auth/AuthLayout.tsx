import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../state/AuthContext';
import { Badge } from '../../components/ui/Badge';

export function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { authMode, isSupabaseConfigured, configError } = useAuth();

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-text)] flex flex-col justify-center py-8 px-4">
      <div className="w-full max-w-md mx-auto space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[6px] bg-[var(--color-primary)] text-white flex items-center justify-center text-xs font-bold tracking-tight">
              FO
            </div>
            <div>
              <div className="text-[15px] font-bold tracking-tight leading-none">
                FOODOS
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                Hospitality ERP &amp; Operations
              </div>
            </div>
          </div>

          <Badge tone={isSupabaseConfigured ? 'primary' : 'warning'}>
            <ShieldCheck className="h-3 w-3" />
            {isSupabaseConfigured ? 'Supabase Auth' : 'Demo Mode'}
          </Badge>
        </div>

        {/* Config warning when Supabase keys are missing or invalid */}
        {configError && (
          <div className="rounded-[8px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] p-3.5 text-xs text-[var(--color-danger)] flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">Configuration Error</div>
              <div className="mt-0.5">{configError}</div>
            </div>
          </div>
        )}

        {!configError && authMode === 'demo' && (
          <div className="rounded-[8px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] p-3.5 text-xs text-[var(--color-warning-text)] space-y-1.5">
            <div className="font-semibold">
              Local Demo Mode Active (Supabase Not Configured)
            </div>
            <p className="leading-relaxed">
              Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in{' '}
              <code className="font-mono">.env.local</code> to enable live
              authentication.
            </p>
            <div>
              <Link
                to="/"
                className="font-semibold underline text-[var(--color-text)]"
              >
                Continue to Demo Workspace →
              </Link>
            </div>
          </div>
        )}

        {/* Auth Card */}
        <div className="rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)] p-6">
          <div className="mb-5">
            <h1 className="text-[18px] font-semibold tracking-tight text-[var(--color-text)]">
              {title}
            </h1>
            <p className="text-xs text-[var(--color-text-muted)] mt-1">
              {subtitle}
            </p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
