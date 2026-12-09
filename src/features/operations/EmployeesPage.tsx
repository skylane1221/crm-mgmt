import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  MailPlus,
  Search,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuth } from '../../state/AuthContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import {
  ALL_PERMISSIONS,
  authorizationService,
  isBusinessAdminRole,
  ROLE_DEFINITIONS,
} from '../../services/auth/authorizationService';
import type {
  BusinessMemberRecord,
  MembershipStatus,
  RoleCode,
} from '../../types/auth';
import { formatDateTimeShort, formatRelativeTime } from '../../utils/format';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Badge, type BadgeTone } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { DataStateNotice } from '../../components/ui/DataStateNotice';

const STATUS_META: Record<MembershipStatus, { label: string; tone: BadgeTone }> = {
  active: { label: 'Active', tone: 'success' },
  invited: { label: 'Invited', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
};

const ALL_ROLE_CODES = Object.keys(ROLE_DEFINITIONS) as RoleCode[];

export function EmployeesPage() {
  const { authMode } = useAuth();
  const {
    selectedBusiness,
    selectedBranch,
    businessBranches,
    scopedActivities,
    scopedStockMovements,
  } = useFoodos();
  const {
    demoMembers,
    hasPermission,
    updateDemoMemberAccess,
  } = useAuthorization();

  const canManageMembers = hasPermission(
    selectedBusiness.id,
    selectedBranch?.id ?? null,
    'members.manage',
  );

  // Async directory state for supabase mode (no synchronous setState inside useEffect)
  const [liveState, setLiveState] = useState<{
    businessId: string | null;
    members: BusinessMemberRecord[];
    error: string | null;
  }>({ businessId: null, members: [], error: null });

  const loadLiveDirectory = useCallback(async (businessId: string) => {
    const res = await authorizationService.listBusinessMembers(businessId);
    setLiveState({
      businessId,
      members: res.data ?? [],
      error: res.error,
    });
  }, []);

  useEffect(() => {
    if (authMode !== 'supabase') return;
    let cancelled = false;
    void authorizationService
      .listBusinessMembers(selectedBusiness.id)
      .then((res) => {
        if (cancelled) return;
        setLiveState({
          businessId: selectedBusiness.id,
          members: res.data ?? [],
          error: res.error,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [authMode, selectedBusiness.id]);

  const loadingLive =
    authMode === 'supabase' && liveState.businessId !== selectedBusiness.id;
  const members =
    authMode === 'supabase' ? liveState.members : demoMembers;

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'All' | RoleCode>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | MembershipStatus>('All');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Edit Access Modal
  const [editingMember, setEditingMember] = useState<BusinessMemberRecord | null>(
    null,
  );
  const [editRole, setEditRole] = useState<RoleCode>('cashier');
  const [editStatus, setEditStatus] = useState<MembershipStatus>('active');
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingAccess, setSavingAccess] = useState(false);

  // Employee Activity & Permissions Drawer
  const [inspectingMember, setInspectingMember] =
    useState<BusinessMemberRecord | null>(null);

  const branchMap = useMemo(
    () => new Map(businessBranches.map((b) => [b.id, b])),
    [businessBranches],
  );

  const branchScopedMembers = useMemo(() => {
    if (!selectedBranch) return members;
    return members.filter(
      (m) =>
        isBusinessAdminRole(m.roleCode) || m.branchIds.includes(selectedBranch.id),
    );
  }, [members, selectedBranch]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branchScopedMembers.filter((m) => {
      if (roleFilter !== 'All' && m.roleCode !== roleFilter) return false;
      if (statusFilter !== 'All' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        ROLE_DEFINITIONS[m.roleCode].name.toLowerCase().includes(q)
      );
    });
  }, [branchScopedMembers, roleFilter, search, statusFilter]);

  const kpis = useMemo(() => {
    const active = branchScopedMembers.filter((m) => m.status === 'active').length;
    const invited = branchScopedMembers.filter((m) => m.status === 'invited').length;
    const suspended = branchScopedMembers.filter(
      (m) => m.status === 'suspended',
    ).length;
    return {
      total: branchScopedMembers.length,
      active,
      invited,
      suspended,
    };
  }, [branchScopedMembers]);

  const memberActivityEvents = useMemo(() => {
    if (!inspectingMember) return [];
    const nameNeedle = inspectingMember.fullName.trim().toLowerCase();
    const emailNeedle = inspectingMember.email.trim().toLowerCase();
    const firstToken = nameNeedle.split(/\s+/)[0] ?? '';

    const matchesActor = (actor: string) => {
      const a = actor.trim().toLowerCase();
      return (
        a === nameNeedle ||
        a === emailNeedle ||
        (firstToken.length >= 3 && a.includes(firstToken))
      );
    };

    const actRows = scopedActivities
      .filter((ev) => matchesActor(ev.actor))
      .map((ev) => ({
        id: ev.id,
        category: ev.category,
        title: ev.title,
        detail: ev.detail,
        timestamp: ev.timestamp,
      }));

    const moveRows = scopedStockMovements
      .filter((mov) => matchesActor(mov.actor))
      .map((mov) => ({
        id: `mov-${mov.id}`,
        category: 'stock_ledger',
        title: `${mov.movementType.replace('_', ' ')} · ${mov.ingredientName}`,
        detail: `${mov.quantityDelta >= 0 ? '+' : ''}${mov.quantityDelta} ${mov.unit} (${mov.notes ?? mov.referenceType})`,
        timestamp: mov.timestamp,
      }));

    return [...actRows, ...moveRows].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
  }, [inspectingMember, scopedActivities, scopedStockMovements]);

  const openEditMember = (member: BusinessMemberRecord) => {
    setEditingMember(member);
    setEditRole(member.roleCode);
    setEditStatus(member.status);
    setEditBranchIds(member.branchIds);
    setEditError(null);
  };

  const toggleEditBranch = (branchId: string) => {
    setEditBranchIds((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId],
    );
  };

  const handleSaveMemberAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setEditError(null);

    if (!isBusinessAdminRole(editRole) && editBranchIds.length === 0) {
      setEditError('Assign at least one branch for branch-scoped roles.');
      return;
    }

    if (authMode === 'supabase') {
      setSavingAccess(true);
      const res = await authorizationService.updateMemberAccess({
        businessId: selectedBusiness.id,
        targetUserId: editingMember.userId,
        roleCode: editRole,
        branchIds: isBusinessAdminRole(editRole) ? [] : editBranchIds,
        status: editStatus,
      });
      setSavingAccess(false);

      if (res.error) {
        setEditError(res.error);
        return;
      }
      await loadLiveDirectory(selectedBusiness.id);
    } else {
      updateDemoMemberAccess({
        targetUserId: editingMember.userId,
        roleCode: editRole,
        branchIds: editBranchIds,
        status: editStatus,
      });
    }

    setFeedback(
      `Updated access role (${ROLE_DEFINITIONS[editRole].name}) and status for ${editingMember.fullName}.`,
    );
    setEditingMember(null);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Employees & Branch Access"
        subtitle={`${selectedBusiness.name} · ${
          selectedBranch ? `${selectedBranch.name} (${selectedBranch.code})` : 'All Branches'
        } · Operational staffing, RBAC roles & activity log`}
        demoBadgeLabel={
          authMode === 'supabase'
            ? 'Supabase Live Directory'
            : 'Demonstration Directory · RBAC Synced'
        }
        actions={
          canManageMembers ? (
            <Link to="/users-permissions">
              <Button variant="primary" size="sm">
                <MailPlus className="h-3.5 w-3.5" />
                Invite Staff / Tokens
              </Button>
            </Link>
          ) : null
        }
      />

      <DataStateNotice
        loading={loadingLive}
        error={authMode === 'supabase' ? liveState.error : null}
        onRetry={() => void loadLiveDirectory(selectedBusiness.id)}
        loadingLabel="Loading staff directory..."
      />

      {feedback && (
        <div
          role="status"
          className="rounded-[8px] border border-[var(--color-primary-border)] bg-[var(--color-primary-soft)] px-4 py-2.5 flex items-center justify-between text-xs text-[var(--color-primary)]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Staff in Scope</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {kpis.total}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            {selectedBranch ? `Assigned to ${selectedBranch.code}` : 'Across all outlets'}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Active Employees</div>
          <div className="text-[22px] font-semibold text-[var(--color-success)] mt-1 tabular-nums">
            {kpis.active}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Authorized for POS / KDS / Ops
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Pending Invites</div>
          <div className="text-[22px] font-semibold text-[var(--color-warning-text)] mt-1 tabular-nums">
            {kpis.invited}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Awaiting onboarding
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[var(--color-text-muted)]">Suspended Access</div>
          <div className="text-[22px] font-semibold text-[var(--color-text)] mt-1 tabular-nums">
            {kpis.suspended}
          </div>
          <div className="text-[11px] text-[var(--color-text-muted)] mt-1">
            Session access revoked
          </div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee name, email, or role..."
            aria-label="Search employees"
            className="w-full h-9 pl-8.5 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'All' | RoleCode)}
            className="h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          >
            <option value="All">All Roles</option>
            {ALL_ROLE_CODES.map((code) => (
              <option key={code} value={code}>
                {ROLE_DEFINITIONS[code].name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by employment status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'All' | MembershipStatus)
            }
            className="h-8.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
          >
            <option value="All">All Statuses</option>
            <option value="active">Active</option>
            <option value="invited">Invited</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </Card>

      {/* Employees Table */}
      <Card className="overflow-hidden">
        {filteredMembers.length === 0 ? (
          <EmptyState
            icon={UserCog}
            title="No staff members match the selected filter"
            description="Adjust role/status filters or invite new team members via Users & Permissions."
            action={
              canManageMembers ? (
                <Link to="/users-permissions">
                  <Button variant="primary" size="sm">
                    <MailPlus className="h-3.5 w-3.5" />
                    Go to Users &amp; Permissions
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]">
                  <th className="py-2.5 px-4 font-medium">Employee</th>
                  <th className="py-2.5 px-3 font-medium">Role &amp; Scope</th>
                  <th className="py-2.5 px-3 font-medium">Branch Assignments</th>
                  <th className="py-2.5 px-3 font-medium">Access Grants</th>
                  <th className="py-2.5 px-3 font-medium">Employment Status</th>
                  <th className="py-2.5 px-3 font-medium">Updated</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {filteredMembers.map((member) => {
                  const roleDef = ROLE_DEFINITIONS[member.roleCode];
                  const statusMeta = STATUS_META[member.status];
                  const orgWide = isBusinessAdminRole(member.roleCode);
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
                      <td className="py-3 px-3">
                        <div className="font-medium text-[var(--color-text)]">
                          {roleDef.name}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)]">
                          {orgWide ? 'Organization-wide' : 'Branch-scoped'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        {orgWide ? (
                          <Badge tone="primary">All Branches ({businessBranches.length})</Badge>
                        ) : member.branchIds.length === 0 ? (
                          <span className="text-[11px] text-[var(--color-danger)]">
                            No branch assigned
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {member.branchIds.map((bid) => {
                              const br = branchMap.get(bid);
                              return (
                                <Badge key={bid} tone="neutral">
                                  {br ? br.code : bid}
                                </Badge>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-[var(--color-text-subtle)] tabular-nums">
                        {roleDef.permissions.length} permissions
                      </td>
                      <td className="py-3 px-3">
                        <Badge tone={statusMeta.tone} dot>
                          {statusMeta.label}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-[var(--color-text-muted)] tabular-nums whitespace-nowrap">
                        {formatDateTimeShort(member.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setInspectingMember(member)}
                          >
                            <Activity className="h-3.5 w-3.5" />
                            Activity &amp; Perms
                          </Button>
                          {canManageMembers && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditMember(member)}
                            >
                              Edit Access
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Edit Role, Branches & Employment Status Modal */}
      <Modal
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={
          editingMember
            ? `Manage Staff Access · ${editingMember.fullName}`
            : 'Manage Staff Access'
        }
        subtitle="Update operational role, employment status, and outlet assignments."
        maxWidthClass="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingMember(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="employee-access-form"
              disabled={savingAccess}
            >
              {savingAccess ? 'Saving...' : 'Save Access'}
            </Button>
          </>
        }
      >
        {editingMember && (
          <form
            id="employee-access-form"
            onSubmit={handleSaveMemberAccess}
            className="space-y-4"
          >
            {editError && (
              <div
                role="alert"
                className="rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]"
              >
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Role
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as RoleCode)}
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                >
                  {ALL_ROLE_CODES.map((code) => (
                    <option key={code} value={code}>
                      {ROLE_DEFINITIONS[code].name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1">
                  Employment Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) =>
                    setEditStatus(e.target.value as MembershipStatus)
                  }
                  className="w-full h-9 px-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
                >
                  <option value="active">Active</option>
                  <option value="invited">Invited</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            {!isBusinessAdminRole(editRole) && (
              <div>
                <label className="block text-xs font-medium text-[var(--color-text)] mb-1.5">
                  Authorized Outlets
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {businessBranches.map((br) => (
                    <label
                      key={br.id}
                      className="flex items-center gap-2 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={editBranchIds.includes(br.id)}
                        onChange={() => toggleEditBranch(br.id)}
                      />
                      <span>
                        {br.name} ({br.code})
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3">
              <div className="text-[11px] font-semibold text-[var(--color-text)] mb-1.5">
                Effective Permissions ({ROLE_DEFINITIONS[editRole].permissions.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {ROLE_DEFINITIONS[editRole].permissions.map((perm) => {
                  const meta = ALL_PERMISSIONS.find((p) => p.code === perm);
                  return (
                    <Badge key={perm} tone="neutral">
                      {meta?.label ?? perm}
                    </Badge>
                  );
                })}
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Employee Activity History & Permissions Drawer */}
      <Modal
        open={Boolean(inspectingMember)}
        onClose={() => setInspectingMember(null)}
        variant="drawer"
        maxWidthClass="max-w-xl"
        title={
          inspectingMember
            ? `${inspectingMember.fullName} · Activity & Permissions`
            : 'Employee Activity'
        }
        subtitle={
          inspectingMember
            ? `${ROLE_DEFINITIONS[inspectingMember.roleCode].name} · ${inspectingMember.email}`
            : undefined
        }
      >
        {inspectingMember && (
          <div className="space-y-5">
            <div className="rounded-[6px] border border-[var(--color-border)] p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--color-text)] flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  Granted Permissions ({ROLE_DEFINITIONS[inspectingMember.roleCode].permissions.length})
                </span>
                <Badge tone={STATUS_META[inspectingMember.status].tone}>
                  {STATUS_META[inspectingMember.status].label}
                </Badge>
              </div>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                {ROLE_DEFINITIONS[inspectingMember.roleCode].description}
              </p>
              <div className="flex flex-wrap gap-1 pt-1">
                {ROLE_DEFINITIONS[inspectingMember.roleCode].permissions.map(
                  (perm) => {
                    const meta = ALL_PERMISSIONS.find((p) => p.code === perm);
                    return (
                      <Badge key={perm} tone="primary">
                        {meta?.label ?? perm}
                      </Badge>
                    );
                  },
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-[var(--color-text)]">
                Recorded Operational Activity ({memberActivityEvents.length})
              </h3>
              <div className="rounded-[6px] border border-[var(--color-border)] divide-y divide-[var(--color-border)] text-xs">
                {memberActivityEvents.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-[var(--color-text-muted)]">
                    No POS, kitchen, or stock movements attributed to this staff member in current branch scope.
                  </div>
                ) : (
                  memberActivityEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="px-3 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Badge tone="neutral">{ev.category}</Badge>
                          <span className="font-medium text-[var(--color-text)] truncate">
                            {ev.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                          {ev.detail}
                        </div>
                      </div>
                      <span className="text-[11px] text-[var(--color-text-muted)] shrink-0 tabular-nums">
                        {formatRelativeTime(ev.timestamp)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
