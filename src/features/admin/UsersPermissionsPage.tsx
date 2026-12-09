import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  MailPlus,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../state/AuthContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import { useFoodos } from '../../state/FoodosContext';
import {
  ALL_PERMISSIONS,
  authorizationService,
  inviteMemberSchema,
  isBusinessAdminRole,
  ROLE_DEFINITIONS,
} from '../../services/auth/authorizationService';
import type {
  BusinessInvitationRecord,
  BusinessMemberRecord,
  MembershipStatus,
  RoleCode,
} from '../../types/auth';
import { formatRelativeTime } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardHeader } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { EntitlementGateBanner } from '../../components/billing/EntitlementGateBanner';

const ROLE_CODES: RoleCode[] = [
  'owner',
  'admin',
  'branch_manager',
  'cashier',
  'kitchen_staff',
  'inventory_manager',
];

export function UsersPermissionsPage() {
  const { authMode } = useAuth();
  const {
    demoSimulatedRole,
    demoScopedBranchId,
    setDemoSimulation,
    branches,
    demoMembers,
    demoInvitations,
    addDemoInvitation,
    revokeDemoInvitation,
    updateDemoMemberAccess,
    hasPermission,
  } = useAuthorization();
  const { selectedBusiness, selectedBranch } = useFoodos();

  const [liveMembers, setLiveMembers] = useState<BusinessMemberRecord[]>([]);
  const [liveInvites, setLiveInvites] = useState<BusinessInvitationRecord[]>(
    [],
  );
  const [manualLoadingLive, setManualLoadingLive] = useState(false);
  const [loadedBizId, setLoadedBizId] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleCode>('cashier');
  const [inviteBranchId, setInviteBranchId] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInviteLink, setCreatedInviteLink] = useState<string | null>(
    null,
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const [editingMember, setEditingMember] =
    useState<BusinessMemberRecord | null>(null);
  const [editRole, setEditRole] = useState<RoleCode>('cashier');
  const [editStatus, setEditStatus] = useState<MembershipStatus>('active');
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  const [simRole, setSimRole] = useState<RoleCode>(demoSimulatedRole);
  const [simBranchId, setSimBranchId] = useState<string | 'all'>(
    demoScopedBranchId,
  );

  const businessBranches = useMemo(
    () => branches.filter((b) => b.businessId === selectedBusiness.id),
    [branches, selectedBusiness.id],
  );

  const branchNameMap = useMemo(
    () => new Map(businessBranches.map((b) => [b.id, `${b.name} (${b.code})`])),
    [businessBranches],
  );

  const canManageMembers = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'members.manage',
  );

  const loadLiveDirectory = useCallback(async () => {
    if (authMode !== 'supabase') return;
    setManualLoadingLive(true);
    setLiveError(null);
    const [mRes, iRes] = await Promise.all([
      authorizationService.listBusinessMembers(selectedBusiness.id),
      authorizationService.listBusinessInvitations(selectedBusiness.id),
    ]);
    setManualLoadingLive(false);
    setLoadedBizId(selectedBusiness.id);
    if (mRes.error || iRes.error) {
      setLiveError(mRes.error || iRes.error);
      return;
    }
    setLiveMembers(mRes.data);
    setLiveInvites(iRes.data);
  }, [authMode, selectedBusiness.id]);

  useEffect(() => {
    if (authMode !== 'supabase') return;
    let cancelled = false;
    const syncDirectory = async () => {
      const [mRes, iRes] = await Promise.all([
        authorizationService.listBusinessMembers(selectedBusiness.id),
        authorizationService.listBusinessInvitations(selectedBusiness.id),
      ]);
      if (cancelled) return;
      setLoadedBizId(selectedBusiness.id);
      if (mRes.error || iRes.error) {
        setLiveError(mRes.error || iRes.error);
        return;
      }
      setLiveError(null);
      setLiveMembers(mRes.data);
      setLiveInvites(iRes.data);
    };
    void syncDirectory();
    return () => {
      cancelled = true;
    };
  }, [authMode, selectedBusiness.id]);

  const loadingLive =
    manualLoadingLive ||
    (authMode === 'supabase' &&
      loadedBizId !== selectedBusiness.id &&
      !liveError);

  const members = authMode === 'supabase' ? liveMembers : demoMembers;
  const invitations =
    authMode === 'supabase'
      ? liveInvites
      : demoInvitations.filter((i) => i.businessId === selectedBusiness.id);

  const handleOpenInvite = () => {
    setInviteEmail('');
    setInviteRole('cashier');
    setInviteBranchId(businessBranches[0]?.id ?? '');
    setInviteError(null);
    setCreatedInviteLink(null);
    setInviteOpen(true);
  };

  const handleSubmitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);

    const parsed = inviteMemberSchema.safeParse({
      email: inviteEmail,
      roleCode: inviteRole,
      branchId: isBusinessAdminRole(inviteRole) ? undefined : inviteBranchId,
    });
    if (!parsed.success) {
      setInviteError(parsed.error.issues[0]?.message ?? 'Invalid invitation.');
      return;
    }

    if (
      !isBusinessAdminRole(parsed.data.roleCode) &&
      !parsed.data.branchId
    ) {
      setInviteError('Non-admin roles require selecting an assigned branch.');
      return;
    }

    if (authMode === 'supabase') {
      const res = await authorizationService.createInvitation({
        businessId: selectedBusiness.id,
        email: parsed.data.email,
        roleCode: parsed.data.roleCode,
        branchId: parsed.data.branchId ?? null,
      });
      if (res.error) {
        setInviteError(res.error);
        return;
      }
      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      setCreatedInviteLink(
        `${origin}/auth/sign-up?invite=${encodeURIComponent(res.rawToken ?? '')}&email=${encodeURIComponent(parsed.data.email)}`,
      );
      await loadLiveDirectory();
      return;
    }

    const record = addDemoInvitation({
      businessId: selectedBusiness.id,
      email: parsed.data.email,
      roleCode: parsed.data.roleCode,
      branchId: parsed.data.branchId ?? null,
    });
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    setCreatedInviteLink(
      `${origin}/auth/sign-up?invite=${encodeURIComponent(record.rawToken ?? '')}&email=${encodeURIComponent(record.email)}`,
    );
  };

  const openEditMember = (member: BusinessMemberRecord) => {
    setEditingMember(member);
    setEditRole(member.roleCode);
    setEditStatus(member.status);
    setEditBranchIds(member.branchIds);
    setEditError(null);
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setEditError(null);

    if (!isBusinessAdminRole(editRole) && editBranchIds.length === 0) {
      setEditError('Assign at least one branch for branch-scoped roles.');
      return;
    }

    if (authMode === 'supabase') {
      const res = await authorizationService.updateMemberAccess({
        businessId: selectedBusiness.id,
        targetUserId: editingMember.userId,
        roleCode: editRole,
        branchIds: isBusinessAdminRole(editRole) ? [] : editBranchIds,
        status: editStatus,
      });
      if (res.error) {
        setEditError(res.error);
        return;
      }
      await loadLiveDirectory();
      setEditingMember(null);
      return;
    }

    updateDemoMemberAccess({
      targetUserId: editingMember.userId,
      roleCode: editRole,
      branchIds: editBranchIds,
      status: editStatus,
    });
    setEditingMember(null);
  };

  const handleCopyInvite = async () => {
    if (!createdInviteLink || typeof navigator === 'undefined') return;
    await navigator.clipboard?.writeText(createdInviteLink);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Users & Permissions"
        subtitle={`${selectedBusiness.name} · Multi-tenant RBAC & branch access control`}
        demoBadgeLabel={
          authMode === 'supabase'
            ? 'Supabase RLS Enforced'
            : 'Demo RBAC Simulator · RLS Ready'
        }
        actions={
          canManageMembers ? (
            <Button variant="primary" size="sm" onClick={handleOpenInvite}>
              <MailPlus className="h-3.5 w-3.5" />
              Invite Staff Member
            </Button>
          ) : null
        }
      />

      <EntitlementGateBanner featureKey="employee_seats" />

      {/* Demo Role & Branch Isolation Simulator (visible only in demo mode) */}
      {authMode === 'demo' && (
        <Card className="p-4 border-[var(--color-primary-border)] bg-[var(--color-primary-soft)]/50">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-primary)]">
                <ShieldCheck className="h-4 w-4" />
                <span>Interactive Demo Role &amp; Branch Isolation Simulator</span>
              </div>
              <p className="text-[11px] text-[var(--color-text-subtle)] mt-0.5">
                Preview how sidebar visibility, branch selectors, and action
                permissions respond per role. In production Supabase mode,
                PostgreSQL RLS enforces these boundaries server-side.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Simulated demo role"
                value={simRole}
                onChange={(e) => setSimRole(e.target.value as RoleCode)}
                className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium"
              >
                {ROLE_CODES.map((code) => (
                  <option key={code} value={code}>
                    Role: {ROLE_DEFINITIONS[code].name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Simulated assigned branch"
                value={isBusinessAdminRole(simRole) ? 'all' : simBranchId}
                disabled={isBusinessAdminRole(simRole)}
                onChange={(e) => setSimBranchId(e.target.value)}
                className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs font-medium disabled:opacity-60"
              >
                <option value="all">
                  {isBusinessAdminRole(simRole)
                    ? 'Assigned: All Branches (Admin)'
                    : 'Assigned: All Demo Branches'}
                </option>
                {businessBranches.map((br) => (
                  <option key={br.id} value={br.id}>
                    Assigned: {br.name} ({br.code})
                  </option>
                ))}
              </select>

              <Button
                size="sm"
                variant="primary"
                onClick={() =>
                  setDemoSimulation(
                    simRole,
                    isBusinessAdminRole(simRole) ? 'all' : simBranchId,
                  )
                }
              >
                Apply Simulation
              </Button>
            </div>
          </div>
        </Card>
      )}

      {liveError && (
        <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--color-danger)]">
          {liveError}
        </div>
      )}

      {/* Team Members Directory */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Business & Branch Members"
          subtitle={
            loadingLive
              ? 'Loading workspace members...'
              : `${members.length} team member${members.length === 1 ? '' : 's'}`
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                <th className="py-2.5 px-4 font-medium">Member</th>
                <th className="py-2.5 px-3 font-medium">Role</th>
                <th className="py-2.5 px-3 font-medium">Branch Scope</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {members.map((member) => {
                const roleDef = ROLE_DEFINITIONS[member.roleCode];
                const scopeLabel = roleDef.isBusinessWide
                  ? 'All Business Branches'
                  : member.branchIds.length === 0
                    ? 'No branch assigned'
                    : member.branchIds
                        .map((id) => branchNameMap.get(id) ?? id)
                        .join(', ');

                return (
                  <tr
                    key={member.userId}
                    className="hover:bg-[var(--color-surface-subtle)]"
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--color-text)]">
                        {member.fullName}
                      </div>
                      <div className="text-[11px] text-[var(--color-text-muted)]">
                        {member.email}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <Badge
                        tone={roleDef.isBusinessWide ? 'primary' : 'neutral'}
                      >
                        {roleDef.name}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 text-[var(--color-text-subtle)] max-w-[260px] truncate">
                      {scopeLabel}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <Badge
                        tone={
                          member.status === 'active'
                            ? 'success'
                            : member.status === 'invited'
                              ? 'warning'
                              : 'danger'
                        }
                        dot
                      >
                        {member.status}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canManageMembers ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openEditMember(member)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit Access
                        </Button>
                      ) : (
                        <span className="text-[11px] text-[var(--color-text-muted)]">
                          Read-only
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Invitations Log */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Invitations"
          subtitle="Token-hashed invitations for staff onboarding"
        />
        {invitations.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--color-text-muted)]">
            No pending or historical invitations for this business.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Email</th>
                  <th className="py-2.5 px-3 font-medium">Role</th>
                  <th className="py-2.5 px-3 font-medium">Branch</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium">Created</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 px-4 font-medium text-[var(--color-text)]">
                      {inv.email}
                    </td>
                    <td className="py-2.5 px-3">
                      {ROLE_DEFINITIONS[inv.roleCode].name}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-subtle)]">
                      {inv.branchName ?? 'All Branches (Admin)'}
                    </td>
                    <td className="py-2.5 px-3">
                      <Badge
                        tone={
                          inv.status === 'accepted'
                            ? 'success'
                            : inv.status === 'pending'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--color-text-muted)]">
                      {formatRelativeTime(inv.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {inv.status === 'pending' && canManageMembers && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[var(--color-danger)]"
                          onClick={async () => {
                            if (authMode === 'supabase') {
                              await authorizationService.revokeInvitation(inv.id);
                              await loadLiveDirectory();
                            } else {
                              revokeDemoInvitation(inv.id);
                            }
                          }}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Role Permission Reference Matrix */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Role & Permission Matrix"
          subtitle="Authoritative RBAC permissions enforced in PostgreSQL RLS"
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                <th className="py-2.5 px-4 font-medium">Permission</th>
                {ROLE_CODES.map((code) => (
                  <th
                    key={code}
                    className="py-2.5 px-2.5 font-medium text-center whitespace-nowrap"
                  >
                    {ROLE_DEFINITIONS[code].name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {ALL_PERMISSIONS.map((perm) => (
                <tr key={perm.code}>
                  <td className="py-2 px-4">
                    <div className="font-medium text-[var(--color-text)]">
                      {perm.label}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--color-text-muted)]">
                      {perm.code}
                    </div>
                  </td>
                  {ROLE_CODES.map((code) => {
                    const granted =
                      ROLE_DEFINITIONS[code].permissions.includes(perm.code);
                    return (
                      <td key={code} className="py-2 px-2.5 text-center">
                        {granted ? (
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-[4px] bg-[var(--color-success-soft)] text-[var(--color-success)]">
                            <Check className="h-3.5 w-3.5" />
                          </span>
                        ) : (
                          <span className="text-[var(--color-text-muted)]">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Invite Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Team Member"
        subtitle={`Grant branch or organization access to ${selectedBusiness.name}`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Close
            </Button>
            {!createdInviteLink && (
              <Button type="submit" form="invite-member-form" variant="primary">
                Generate Invitation
              </Button>
            )}
          </>
        }
      >
        {createdInviteLink ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-[6px] border border-[var(--color-success-border)] bg-[var(--color-success-soft)] p-3 text-[var(--color-success)] font-medium flex items-center gap-2">
              <UserCheck className="h-4 w-4 shrink-0" />
              Invitation created for {inviteEmail}
            </div>
            <div>
              <div className="text-[11px] font-medium text-[var(--color-text-muted)] mb-1">
                One-time Sign-Up Link
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={createdInviteLink}
                  className="flex-1 h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] text-[11px] font-mono"
                />
                <Button size="sm" variant="secondary" onClick={handleCopyInvite}>
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5 text-[var(--color-success)]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedLink ? 'Copied' : 'Copy'}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <form
            id="invite-member-form"
            onSubmit={handleSubmitInvite}
            className="space-y-3.5"
          >
            {inviteError && (
              <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
                {inviteError}
              </div>
            )}

            <div>
              <label
                htmlFor="inv-email"
                className="block text-xs font-medium text-[var(--color-text)] mb-1"
              >
                Staff Email *
              </label>
              <input
                id="inv-email"
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="cashier@roastandhearth.in"
                className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] text-xs"
              />
            </div>

            <div>
              <label
                htmlFor="inv-role"
                className="block text-xs font-medium text-[var(--color-text)] mb-1"
              >
                Assigned Role
              </label>
              <select
                id="inv-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as RoleCode)}
                className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
              >
                {ROLE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_DEFINITIONS[code].name}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[var(--color-text-muted)] mt-1">
                {ROLE_DEFINITIONS[inviteRole].description}
              </p>
            </div>

            {!isBusinessAdminRole(inviteRole) && (
              <div>
                <label
                  htmlFor="inv-branch"
                  className="block text-xs font-medium text-[var(--color-text)] mb-1"
                >
                  Assigned Branch *
                </label>
                <select
                  id="inv-branch"
                  value={inviteBranchId}
                  onChange={(e) => setInviteBranchId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
                >
                  {businessBranches.map((br) => (
                    <option key={br.id} value={br.id}>
                      {br.name} ({br.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* Edit Member Access Modal */}
      <Modal
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={`Edit Access — ${editingMember?.fullName ?? ''}`}
        subtitle={editingMember?.email}
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setEditingMember(null)}
            >
              Cancel
            </Button>
            <Button type="submit" form="edit-member-form" variant="primary">
              Save Access
            </Button>
          </>
        }
      >
        <form
          id="edit-member-form"
          onSubmit={handleSaveMember}
          className="space-y-3.5"
        >
          {editError && (
            <div className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
              {editError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-role"
                className="block text-xs font-medium text-[var(--color-text)] mb-1"
              >
                Role
              </label>
              <select
                id="edit-role"
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as RoleCode)}
                className="w-full h-9 px-2 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
              >
                {ROLE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {ROLE_DEFINITIONS[code].name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-status"
                className="block text-xs font-medium text-[var(--color-text)] mb-1"
              >
                Membership Status
              </label>
              <select
                id="edit-status"
                value={editStatus}
                onChange={(e) =>
                  setEditStatus(e.target.value as MembershipStatus)
                }
                className="w-full h-9 px-2 rounded-[6px] border border-[var(--color-border-strong)] text-xs bg-[var(--color-surface)]"
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>

          {!isBusinessAdminRole(editRole) && (
            <div>
              <span className="block text-xs font-medium text-[var(--color-text)] mb-1.5">
                Authorized Branches
              </span>
              <div className="space-y-1.5">
                {businessBranches.map((br) => {
                  const checked = editBranchIds.includes(br.id);
                  return (
                    <label
                      key={br.id}
                      className="flex items-center gap-2 text-xs text-[var(--color-text)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setEditBranchIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== br.id)
                              : [...prev, br.id],
                          )
                        }
                        className="h-4 w-4 accent-[var(--color-primary)]"
                      />
                      <span>
                        {br.name} ({br.code})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}
