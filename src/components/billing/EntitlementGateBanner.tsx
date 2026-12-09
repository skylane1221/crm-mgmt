import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { ENTITLEMENT_METADATA } from '../../services/billing/entitlementService';
import type { EntitlementKey } from '../../types/billing';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface EntitlementGateBannerProps {
  featureKey: EntitlementKey;
  className?: string;
}

/**
 * Surfaces centralized SaaS plan & capacity status cleanly without duplicating
 * plan calculations or replacing RBAC checks (`ADR-005`).
 */
export function EntitlementGateBanner({
  featureKey,
  className = '',
}: EntitlementGateBannerProps) {
  const { evaluateEntitlement, billingSummary } = useFoodos();
  const evaluation = evaluateEntitlement(featureKey);
  if (evaluation.allowed) return null;

  const meta = ENTITLEMENT_METADATA[featureKey];
  const currentPlanLabel = billingSummary?.subscription.planName ?? evaluation.planCode;

  return (
    <Card
      className={`p-3.5 border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs">
          <Lock className="h-4 w-4 text-[var(--color-warning-text)] shrink-0 mt-0.5" />
          <div>
            <div className="flex flex-wrap items-center gap-2 font-semibold text-[var(--color-text)]">
              <span>{meta.label}</span>
              <Badge tone="warning">Plan: {currentPlanLabel}</Badge>
              {evaluation.currentUsage !== null && evaluation.limitValue !== null && (
                <span className="text-[11px] font-mono text-[var(--color-text-muted)] tabular-nums">
                  ({evaluation.currentUsage}/{evaluation.limitValue})
                </span>
              )}
            </div>
            <p className="text-[11px] text-[var(--color-text-subtle)] mt-0.5">
              {evaluation.reason} Plan entitlements are evaluated independently of RBAC permissions.
            </p>
          </div>
        </div>
        <Link to="/billing" className="shrink-0">
          <Button size="sm" variant="secondary">
            Manage Plan &amp; Quotas
          </Button>
        </Link>
      </div>
    </Card>
  );
}
