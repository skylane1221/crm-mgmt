import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Building2,
  Calendar,
  ChevronDown,
  Info,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  RotateCcw,
  Settings,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useAuthorization } from '../state/AuthorizationContext';
import { useFoodos } from '../state/FoodosContext';
import { ROLE_DEFINITIONS } from '../services/auth/authorizationService';
import { getDateRangeLabel } from '../services/dashboardAnalytics';
import type { DatePreset } from '../types/domain';
import { formatRelativeTime } from '../utils/format';

const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
];

export function TopBar({
  onOpenMobileMenu,
}: {
  onOpenMobileMenu: () => void;
}) {
  const navigate = useNavigate();
  const { status: authStatus, authMode, profile, signOut } = useAuth();
  const {
    getRoleForScope,
    hasPermission,
    demoSimulatedRole,
    demoScopedBranchId,
    setDemoSimulation,
  } = useAuthorization();
  const {
    businesses,
    businessBranches,
    selectedBusiness,
    selectedBranch,
    selectedBranchId,
    dateFilter,
    notifications,
    unreadNotificationCount,
    readNotificationIds,
    setSelectedBusinessId,
    setSelectedBranchId,
    setDateFilter,
    markAllNotificationsRead,
    resetDemoData,
  } = useFoodos();

  const branchScope = selectedBranch ? selectedBranch.id : null;
  const activeRoleCode = getRoleForScope(selectedBusiness.id, branchScope);
  const activeRoleName = activeRoleCode
    ? ROLE_DEFINITIONS[activeRoleCode].name
    : 'Member';
  const canManageBusiness = hasPermission(
    selectedBusiness.id,
    branchScope,
    'business.manage',
  );
  const canManageMembers = hasPermission(
    selectedBusiness.id,
    branchScope,
    'members.manage',
  );
  const effectiveBranchSelectValue =
    selectedBranchId === 'all' && businessBranches.length > 1
      ? 'all'
      : selectedBranch?.id ?? businessBranches[0]?.id ?? '';

  const [openMenu, setOpenMenu] = useState<
    'date' | 'notifications' | 'profile' | null
  >(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const readSet = new Set(readNotificationIds);

  return (
    <header
      ref={barRef}
      className="sticky top-0 z-20 bg-[var(--color-surface)] border-b border-[var(--color-border)]"
    >
      <div className="h-14 px-3 sm:px-5 flex items-center justify-between gap-2">
        {/* Left: mobile drawer button + business & branch selectors */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden inline-flex items-center justify-center h-9 w-9 rounded-[6px] border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)] cursor-pointer shrink-0"
          >
            <Menu className="h-4 w-4" />
          </button>

          {/* Business selector */}
          <div className="relative flex items-center">
            <Building2 className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 pointer-events-none" />
            <select
              aria-label="Select business"
              value={selectedBusiness.id}
              onChange={(e) => setSelectedBusinessId(e.target.value)}
              className="h-8.5 pl-8 pr-7 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs font-medium text-[var(--color-text)] hover:border-[var(--color-border-strong)] cursor-pointer max-w-[165px] sm:max-w-[215px] truncate"
            >
              {businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name}
                </option>
              ))}
            </select>
          </div>

          {/* Branch selector (desktop/tablet inline) */}
          <div className="relative hidden sm:flex items-center">
            <MapPin className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 pointer-events-none" />
            <select
              aria-label="Select branch"
              value={effectiveBranchSelectValue}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-8.5 pl-8 pr-7 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-text)] hover:border-[var(--color-border-strong)] cursor-pointer max-w-[190px] truncate"
            >
              {businessBranches.length > 1 && (
                <option value="all">
                  All Branches ({businessBranches.length})
                </option>
              )}
              {businessBranches.map((br) => (
                <option key={br.id} value={br.id}>
                  {br.name} ({br.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right: Date selector, Notifications, Profile dropdown */}
        <div className="flex items-center gap-2 shrink-0">
        {/* Global Date Selector */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setOpenMenu((prev) => (prev === 'date' ? null : 'date'))
            }
            aria-expanded={openMenu === 'date'}
            aria-label="Select date range"
            className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)] text-xs font-medium text-[var(--color-text)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Calendar className="h-3.5 w-3.5 text-[var(--color-primary)]" />
            <span className="hidden md:inline">
              {getDateRangeLabel(dateFilter)}
            </span>
            <ChevronDown className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
          </button>

          {openMenu === 'date' && (
            <div className="absolute right-0 mt-1.5 w-72 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-md)] p-3 z-40">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] mb-2">
                Reporting Window
              </div>
              <div className="space-y-1">
                {DATE_PRESETS.map((p) => {
                  const active = dateFilter.preset === p.value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => {
                        setDateFilter({ ...dateFilter, preset: p.value });
                        if (p.value !== 'custom') setOpenMenu(null);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer flex items-center justify-between ${
                        active
                          ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-semibold'
                          : 'text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]'
                      }`}
                    >
                      <span>{p.label}</span>
                      {active && (
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-primary)]" />
                      )}
                    </button>
                  );
                })}
              </div>

              {dateFilter.preset === 'custom' && (
                <div className="mt-3 pt-3 border-t border-[var(--color-border)] space-y-2">
                  <div>
                    <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                      Start date
                    </label>
                    <input
                      type="date"
                      value={dateFilter.customStart}
                      onChange={(e) =>
                        setDateFilter({
                          ...dateFilter,
                          customStart: e.target.value,
                        })
                      }
                      className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[var(--color-text-muted)] mb-1">
                      End date
                    </label>
                    <input
                      type="date"
                      value={dateFilter.customEnd}
                      onChange={(e) =>
                        setDateFilter({
                          ...dateFilter,
                          customEnd: e.target.value,
                        })
                      }
                      className="w-full h-8 px-2 rounded-[5px] border border-[var(--color-border-strong)] text-xs text-[var(--color-text)]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setOpenMenu((prev) =>
                prev === 'notifications' ? null : 'notifications',
              )
            }
            aria-label="Notifications"
            aria-expanded={openMenu === 'notifications'}
            className="relative h-8.5 w-8.5 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)] inline-flex items-center justify-center text-[var(--color-text-subtle)] cursor-pointer"
          >
            <Bell className="h-4 w-4" />
            {unreadNotificationCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--color-warning)] text-[#202923] text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotificationCount}
              </span>
            )}
          </button>

          {openMenu === 'notifications' && (
            <div className="absolute right-0 mt-1.5 w-80 sm:w-96 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-md)] z-40 overflow-hidden">
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
                <div>
                  <div className="text-xs font-semibold text-[var(--color-text)]">
                    Operational Alerts
                  </div>
                  <div className="text-[11px] text-[var(--color-text-muted)]">
                    {authMode === 'supabase'
                      ? 'Synced workspace & digest alerts'
                      : 'Live & scheduled demo alerts'}
                  </div>
                </div>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={markAllNotificationsRead}
                    className="text-[11px] font-medium text-[var(--color-primary)] hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-[var(--color-border)]">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--color-text-muted)]">
                    No active operational alerts for the selected outlet.
                  </div>
                ) : (
                  notifications.map((n) => {
                    const isRead = Boolean(n.isRead) || readSet.has(n.id);
                    return (
                      <Link
                        key={n.id}
                        to={n.linkTo}
                        onClick={() => setOpenMenu(null)}
                        className={`flex items-start gap-2.5 px-3.5 py-2.5 hover:bg-[var(--color-surface-subtle)] transition-colors ${
                          isRead ? 'opacity-65' : ''
                        }`}
                      >
                        <div
                          className={`mt-0.5 h-6 w-6 rounded-[5px] shrink-0 flex items-center justify-center ${
                            n.severity === 'danger'
                              ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]'
                              : n.severity === 'warning'
                                ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning-text)]'
                                : 'bg-[var(--color-info-soft)] text-[var(--color-info)]'
                          }`}
                        >
                          {n.severity === 'info' ? (
                            <Info className="h-3.5 w-3.5" />
                          ) : (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[var(--color-text)] truncate">
                            {n.title}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                            {n.description}
                          </div>
                          <div className="text-[10px] text-[var(--color-text-muted)] mt-0.5">
                            {formatRelativeTime(n.timestamp)}
                          </div>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* User profile dropdown */}
        <div className="relative">
          {(() => {
            const displayName =
              authStatus === 'authenticated' && profile
                ? profile.fullName
                : 'Aarav Sharma';
            const displaySubtitle =
              authStatus === 'authenticated' && profile
                ? profile.email
                : 'Operations Lead · Demo Session';
            const initials = displayName
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase() ?? '')
              .join('') || 'FO';

            return (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setOpenMenu((prev) =>
                      prev === 'profile' ? null : 'profile',
                    )
                  }
                  aria-label="User profile menu"
                  aria-expanded={openMenu === 'profile'}
                  className="h-8.5 pl-1.5 pr-2 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)] inline-flex items-center gap-2 cursor-pointer"
                >
                  <span className="h-6 w-6 rounded-[5px] bg-[var(--color-primary-soft)] text-[var(--color-primary)] text-[11px] font-semibold flex items-center justify-center">
                    {initials}
                  </span>
                  <span className="hidden md:block text-left leading-tight">
                    <span className="block text-xs font-medium text-[var(--color-text)] max-w-[130px] truncate">
                      {displayName}
                    </span>
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                </button>

                {openMenu === 'profile' && (
                  <div className="absolute right-0 mt-1.5 w-64 rounded-[8px] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-md)] z-40 overflow-hidden">
                    <div className="px-3.5 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
                      <div className="flex items-center gap-2.5">
                        <div className="h-8 w-8 rounded-[6px] bg-[var(--color-primary)] text-white flex items-center justify-center text-xs font-semibold shrink-0">
                          <User className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--color-text)] truncate">
                            {displayName}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)] truncate">
                            {displaySubtitle}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 text-[10px] text-[var(--color-text-muted)] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[4px] px-2 py-1">
                        {authStatus === 'authenticated'
                          ? `Supabase Auth · Role: ${activeRoleName}`
                          : `Demo Role: ${activeRoleName}`}
                      </div>
                    </div>

                    <div className="p-1.5 space-y-0.5">
                      {canManageBusiness && (
                        <Link
                          to="/settings"
                          onClick={() => setOpenMenu(null)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-xs text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
                        >
                          <Settings className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                          <span>Workspace Settings</span>
                        </Link>
                      )}
                      {canManageMembers && (
                        <Link
                          to="/users-permissions"
                          onClick={() => setOpenMenu(null)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-xs text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-text-muted)]" />
                          <span>Users &amp; Permissions</span>
                        </Link>
                      )}
                      {authMode === 'demo' && (
                        <div className="px-2.5 py-2 space-y-1.5 border-t border-[var(--color-border)] mt-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                            Demo Role Scope
                          </div>
                          <select
                            aria-label="Switch demo role"
                            value={demoSimulatedRole}
                            onChange={(e) =>
                              setDemoSimulation(
                                e.target.value as typeof demoSimulatedRole,
                                demoScopedBranchId,
                              )
                            }
                            className="w-full h-7.5 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[11px]"
                          >
                            {Object.values(ROLE_DEFINITIONS).map((r) => (
                              <option key={r.code} value={r.code}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                          {demoSimulatedRole !== 'owner' && (
                            <button
                              type="button"
                              onClick={() => {
                                setDemoSimulation('owner', 'all');
                                setOpenMenu(null);
                              }}
                              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[5px] text-xs font-medium text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)] cursor-pointer"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>Restore Demo Role to Owner</span>
                            </button>
                          )}
                        </div>
                      )}
                      {authStatus !== 'authenticated' && (
                        <Link
                          to="/auth/sign-in"
                          onClick={() => setOpenMenu(null)}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-xs font-medium text-[var(--color-primary)] hover:bg-[var(--color-primary-soft)]"
                        >
                          <LogIn className="h-3.5 w-3.5" />
                          <span>Sign In / Auth Setup</span>
                        </Link>
                      )}
                    </div>

                    <div className="border-t border-[var(--color-border)] p-1.5 space-y-0.5">
                      {authMode === 'demo' && (
                        <button
                          type="button"
                          onClick={() => {
                            resetDemoData();
                            setOpenMenu(null);
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-xs font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reset Demo Sample Data</span>
                        </button>
                      )}
                      {authStatus === 'authenticated' && (
                        <button
                          type="button"
                          onClick={async () => {
                            setOpenMenu(null);
                            await signOut();
                            navigate('/auth/sign-in', { replace: true });
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[5px] text-xs font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] cursor-pointer"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>Sign Out</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>
      </div>

      {/* Mobile compact branch selector strip */}
      <div className="sm:hidden border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-1.5 flex items-center gap-2">
        <MapPin className="h-3.5 w-3.5 text-[var(--color-text-muted)] shrink-0" />
        <select
          aria-label="Select branch mobile"
          value={effectiveBranchSelectValue}
          onChange={(e) => setSelectedBranchId(e.target.value)}
          className="flex-1 h-7.5 px-2 rounded-[5px] border border-[var(--color-border)] bg-[var(--color-surface)] text-xs font-medium text-[var(--color-text)]"
        >
          {businessBranches.length > 1 && (
            <option value="all">
              All Branches ({businessBranches.length})
            </option>
          )}
          {businessBranches.map((br) => (
            <option key={br.id} value={br.id}>
              {br.name} ({br.code})
            </option>
          ))}
        </select>
      </div>
    </header>
  );
}
