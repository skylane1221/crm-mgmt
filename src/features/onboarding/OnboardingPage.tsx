import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, CheckCircle2 } from 'lucide-react';
import { createBusinessSchema } from '../../services/auth/authorizationService';
import { useAuthorization } from '../../state/AuthorizationContext';
import { useAuth } from '../../state/AuthContext';
import type { BusinessType } from '../../types/domain';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

const BUSINESS_TYPES: BusinessType[] = [
  'Cafe & Bakery',
  'Multi-Outlet Restaurant',
  'QSR & Cloud Kitchen',
];

export function OnboardingPage() {
  const { authMode, signOut, profile } = useAuth();
  const { createBusiness } = useAuthorization();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [businessType, setBusinessType] =
    useState<BusinessType>('Cafe & Bakery');
  const [gstin, setGstin] = useState('');
  const [branchName, setBranchName] = useState('Main Flagship');
  const [branchCode, setBranchCode] = useState('MAIN-01');
  const [city, setCity] = useState('Bengaluru');
  const [stateCode, setStateCode] = useState('KA');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = createBusinessSchema.safeParse({
      name,
      legalName: legalName || name,
      businessType,
      gstin: gstin || undefined,
      branchName,
      branchCode,
      city,
      state: stateCode,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid organization fields.');
      return;
    }

    setSubmitting(true);
    const res = await createBusiness(parsed.data);
    setSubmitting(false);

    if (res.error) {
      setError(res.error);
      return;
    }

    navigate('/', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[var(--color-bg)] py-10 px-4 flex items-center justify-center">
      <div className="w-full max-w-xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-[6px] bg-[var(--color-primary)] text-white flex items-center justify-center text-xs font-bold">
              FO
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--color-text)]">
                FOODOS Organization Setup
              </div>
              <div className="text-[11px] text-[var(--color-text-muted)]">
                Signed in as {profile?.email ?? 'Operator'}
              </div>
            </div>
          </div>

          {authMode === 'supabase' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void signOut()}
            >
              Sign Out
            </Button>
          )}
        </div>

        <Card className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-[18px] font-semibold text-[var(--color-text)]">
                Create your business &amp; first outlet
              </h1>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">
                Provisioning uses an atomic PostgreSQL RPC assigning you as the
                Business Owner.
              </p>
            </div>
            <Badge tone="primary">
              <Building2 className="h-3 w-3" />
              Tenant Setup
            </Badge>
          </div>

          {error && (
            <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="ob-name"
                  className="block text-xs font-medium text-[var(--color-text)] mb-1"
                >
                  Brand / Business Name *
                </label>
                <input
                  id="ob-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Roast & Hearth Hospitality"
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="ob-legal"
                  className="block text-xs font-medium text-[var(--color-text)] mb-1"
                >
                  Legal Entity Name *
                </label>
                <input
                  id="ob-legal"
                  type="text"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="Roast & Hearth Pvt. Ltd."
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="ob-type"
                  className="block text-xs font-medium text-[var(--color-text)] mb-1"
                >
                  Business Type
                </label>
                <select
                  id="ob-type"
                  value={businessType}
                  onChange={(e) =>
                    setBusinessType(e.target.value as BusinessType)
                  }
                  className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
                >
                  {BUSINESS_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ob-gstin"
                  className="block text-xs font-medium text-[var(--color-text)] mb-1"
                >
                  GSTIN (Optional)
                </label>
                <input
                  id="ob-gstin"
                  type="text"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="29AABCR4819K1Z4"
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs uppercase"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--color-border)] space-y-3">
              <div className="text-xs font-semibold text-[var(--color-text)]">
                Primary Branch / Outlet
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="ob-branch-name"
                    className="block text-xs font-medium text-[var(--color-text)] mb-1"
                  >
                    Branch Name *
                  </label>
                  <input
                    id="ob-branch-name"
                    type="text"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ob-branch-code"
                    className="block text-xs font-medium text-[var(--color-text)] mb-1"
                  >
                    Branch Code *
                  </label>
                  <input
                    id="ob-branch-code"
                    type="text"
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value)}
                    className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs uppercase"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ob-city"
                    className="block text-xs font-medium text-[var(--color-text)] mb-1"
                  >
                    City *
                  </label>
                  <input
                    id="ob-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ob-state"
                    className="block text-xs font-medium text-[var(--color-text)] mb-1"
                  >
                    State *
                  </label>
                  <input
                    id="ob-state"
                    type="text"
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value)}
                    className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs uppercase"
                  />
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <Button type="submit" variant="primary" size="lg" disabled={submitting}>
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Provisioning Workspace...' : 'Create Workspace'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
