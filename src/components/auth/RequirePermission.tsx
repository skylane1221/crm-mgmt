import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useAuthorization } from '../../state/AuthorizationContext';
import { useFoodos } from '../../state/FoodosContext';
import { ROLE_DEFINITIONS } from '../../services/auth/authorizationService';
import type { PermissionCode } from '../../types/auth';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

export function RequirePermission({
  permission,
  anyOf,
  children,
}: {
  permission?: PermissionCode;
  anyOf?: PermissionCode[];
  children: ReactNode;
}) {
  const { selectedBusiness, selectedBranch } = useFoodos();
  const { getPermissionsForScope, getRoleForScope } = useAuthorization();

  const branchScope = selectedBranch ? selectedBranch.id : null;
  const effectivePerms = getPermissionsForScope(selectedBusiness.id, branchScope);
  const roleCode = getRoleForScope(selectedBusiness.id, branchScope);

  const allowed = permission
    ? effectivePerms.has(permission)
    : anyOf
      ? anyOf.some((p) => effectivePerms.has(p))
      : true;

  if (allowed) {
    return <>{children}</>;
  }

  const requiredLabel = permission ?? (anyOf ? anyOf.join(' or ') : 'required');
  const roleName = roleCode ? ROLE_DEFINITIONS[roleCode].name : 'Unassigned';

  return (
    <div className="py-8 max-w-xl mx-auto">
      <Card className="p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-[8px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] text-[var(--color-danger)] flex items-center justify-center shrink-0">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold text-[var(--color-text)]">
                Access Restricted
              </h1>
              <Badge tone="danger">Permission Required</Badge>
            </div>
            <p className="text-xs text-[var(--color-text-muted)] mt-1 leading-relaxed">
              Your current role (<strong>{roleName}</strong>) does not have{' '}
              <code className="font-mono bg-[var(--color-surface-subtle)] px-1 py-0.5 rounded-[3px] border border-[var(--color-border)]">
                {requiredLabel}
              </code>{' '}
              permission for{' '}
              <strong>
                {selectedBranch
                  ? `${selectedBranch.name} (${selectedBranch.code})`
                  : selectedBusiness.name}
              </strong>
              .
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--color-border)] flex flex-wrap gap-2">
          <Link to="/">
            <Button variant="primary" size="sm">
              Go to Workspace Home
            </Button>
          </Link>
          {effectivePerms.has('pos.operate') && (
            <Link to="/pos">
              <Button variant="secondary" size="sm">
                Open POS Terminal
              </Button>
            </Link>
          )}
          {effectivePerms.has('kds.read') && (
            <Link to="/kds">
              <Button variant="secondary" size="sm">
                Open Kitchen Display
              </Button>
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
