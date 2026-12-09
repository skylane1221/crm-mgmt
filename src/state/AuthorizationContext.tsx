import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { SEED_BRANCHES, SEED_BUSINESSES } from '../data/seedData';
import {
  authorizationService,
  filterAuthorizedBranches,
  isBusinessAdminRole,
  resolveEffectivePermissions,
  ROLE_DEFINITIONS,
} from '../services/auth/authorizationService';
import type {
  BranchMembershipSummary,
  BusinessInvitationRecord,
  BusinessMemberRecord,
  BusinessMembershipSummary,
  CreateBusinessPayload,
  MembershipStatus,
  PermissionCode,
  RoleCode,
} from '../types/auth';
import type { Branch, Business } from '../types/domain';
import { useAuth } from './AuthContext';

interface AuthorizationContextValue {
  loading: boolean;
  error: string | null;
  needsOnboarding: boolean;
  businesses: Business[];
  branches: Branch[];
  businessMemberships: BusinessMembershipSummary[];
  branchMemberships: BranchMembershipSummary[];
  demoSimulatedRole: RoleCode;
  demoScopedBranchId: string | 'all';
  setDemoSimulation: (role: RoleCode, branchId: string | 'all') => void;
  getAuthorizedBranchesForBusiness: (businessId: string) => Branch[];
  getRoleForScope: (businessId: string, branchId: string | null) => RoleCode | null;
  getPermissionsForScope: (
    businessId: string,
    branchId: string | null,
  ) => Set<PermissionCode>;
  hasPermission: (
    businessId: string,
    branchId: string | null,
    permission: PermissionCode,
  ) => boolean;
  refreshAccess: () => Promise<void>;
  createBusiness: (
    payload: CreateBusinessPayload,
  ) => Promise<{ businessId?: string; branchId?: string; error: string | null }>;
  // Local demo & live member/invitation controls
  demoMembers: BusinessMemberRecord[];
  demoInvitations: BusinessInvitationRecord[];
  addDemoInvitation: (params: {
    businessId: string;
    email: string;
    roleCode: RoleCode;
    branchId?: string | null;
  }) => BusinessInvitationRecord;
  revokeDemoInvitation: (invitationId: string) => void;
  updateDemoMemberAccess: (params: {
    targetUserId: string;
    roleCode: RoleCode;
    branchIds: string[];
    status: MembershipStatus;
  }) => void;
}

const AuthorizationContext = createContext<AuthorizationContextValue | null>(
  null,
);

const DEMO_MEMBERS_SEED: BusinessMemberRecord[] = [
  {
    userId: 'demo-user-owner',
    fullName: 'Aarav Sharma',
    email: 'aarav@roastandhearth.in',
    roleCode: 'owner',
    status: 'active',
    branchIds: SEED_BRANCHES.map((b) => b.id),
    updatedAt: new Date().toISOString(),
  },
  {
    userId: 'demo-user-mgr',
    fullName: 'Meera Iyer',
    email: 'meera@roastandhearth.in',
    roleCode: 'branch_manager',
    status: 'active',
    branchIds: ['br-blr-ind'],
    updatedAt: new Date().toISOString(),
  },
  {
    userId: 'demo-user-cashier',
    fullName: 'Rohan Nair',
    email: 'rohan@roastandhearth.in',
    roleCode: 'cashier',
    status: 'active',
    branchIds: ['br-blr-ind'],
    updatedAt: new Date().toISOString(),
  },
  {
    userId: 'demo-user-kitchen',
    fullName: 'Vikram Singh',
    email: 'vikram@roastandhearth.in',
    roleCode: 'kitchen_staff',
    status: 'active',
    branchIds: ['br-blr-ind', 'br-blr-kor'],
    updatedAt: new Date().toISOString(),
  },
];

export function AuthorizationProvider({ children }: { children: ReactNode }) {
  const { status: authStatus, authMode, user } = useAuth();

  const [manualLoading, setManualLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveBusinesses, setLiveBusinesses] = useState<Business[]>([]);
  const [liveBranches, setLiveBranches] = useState<Branch[]>([]);
  const [liveBizMemberships, setLiveBizMemberships] = useState<
    BusinessMembershipSummary[]
  >([]);
  const [liveBranchMemberships, setLiveBranchMemberships] = useState<
    BranchMembershipSummary[]
  >([]);

  // Demo mode simulation state (defaults to Owner; persisted in sessionStorage in demo mode only)
  const [demoSimulatedRole, setDemoSimulatedRole] = useState<RoleCode>(() => {
    if (typeof window === 'undefined' || authMode !== 'demo') return 'owner';
    try {
      const saved = window.sessionStorage.getItem('foodos_demo_sim_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { role?: RoleCode };
        if (parsed.role && parsed.role in ROLE_DEFINITIONS) return parsed.role;
      }
    } catch {
      // ignore storage errors
    }
    return 'owner';
  });
  const [demoScopedBranchId, setDemoScopedBranchId] = useState<string | 'all'>(() => {
    if (typeof window === 'undefined' || authMode !== 'demo') return 'all';
    try {
      const saved = window.sessionStorage.getItem('foodos_demo_sim_v1');
      if (saved) {
        const parsed = JSON.parse(saved) as { branchId?: string };
        if (parsed.branchId) return parsed.branchId;
      }
    } catch {
      // ignore storage errors
    }
    return 'all';
  });
  const [demoMembers, setDemoMembers] =
    useState<BusinessMemberRecord[]>(DEMO_MEMBERS_SEED);
  const [demoInvitations, setDemoInvitations] = useState<
    BusinessInvitationRecord[]
  >([]);

  const refreshAccess = useCallback(async () => {
    if (authMode !== 'supabase' || authStatus !== 'authenticated' || !user) {
      return;
    }
    setManualLoading(true);
    setError(null);
    const res = await authorizationService.fetchUserTenantAccess(user.id);
    setManualLoading(false);
    setLoadedUserId(user.id);
    if (res.error || !res.data) {
      setError(res.error ?? 'Failed to load workspace permissions.');
      return;
    }
    setLiveBusinesses(res.data.businesses);
    setLiveBranches(res.data.branches);
    setLiveBizMemberships(res.data.businessMemberships);
    setLiveBranchMemberships(res.data.branchMemberships);
  }, [authMode, authStatus, user]);

  useEffect(() => {
    if (authMode !== 'supabase' || authStatus !== 'authenticated' || !user) {
      return;
    }
    let cancelled = false;
    const syncAccess = async () => {
      const res = await authorizationService.fetchUserTenantAccess(user.id);
      if (cancelled) return;
      setLoadedUserId(user.id);
      if (res.error || !res.data) {
        setError(res.error ?? 'Failed to load workspace permissions.');
        return;
      }
      setError(null);
      setLiveBusinesses(res.data.businesses);
      setLiveBranches(res.data.branches);
      setLiveBizMemberships(res.data.businessMemberships);
      setLiveBranchMemberships(res.data.branchMemberships);
    };
    void syncAccess();
    return () => {
      cancelled = true;
    };
  }, [authMode, authStatus, user]);

  const loading =
    manualLoading ||
    (authMode === 'supabase' &&
      authStatus === 'authenticated' &&
      Boolean(user) &&
      loadedUserId !== user?.id &&
      !error);

  const demoAccess = useMemo(() => {
    const demoUserId = 'demo-user-owner';
    const businessMemberships: BusinessMembershipSummary[] = SEED_BUSINESSES.map(
      (b) => ({
        id: `demo-bm-${b.id}`,
        businessId: b.id,
        userId: demoUserId,
        roleCode: demoSimulatedRole,
        status: 'active',
      }),
    );

    const branchMemberships: BranchMembershipSummary[] = SEED_BRANCHES.filter(
      (br) =>
        isBusinessAdminRole(demoSimulatedRole) ||
        demoScopedBranchId === 'all' ||
        br.id === demoScopedBranchId,
    ).map((br) => ({
      id: `demo-brm-${br.id}`,
      businessId: br.businessId,
      branchId: br.id,
      userId: demoUserId,
      roleCode: demoSimulatedRole,
      isActive: true,
    }));

    return {
      businesses: SEED_BUSINESSES,
      branches: SEED_BRANCHES,
      businessMemberships,
      branchMemberships,
    };
  }, [demoScopedBranchId, demoSimulatedRole]);

  const businesses =
    authMode === 'supabase' ? liveBusinesses : demoAccess.businesses;
  const branches = authMode === 'supabase' ? liveBranches : demoAccess.branches;
  const businessMemberships =
    authMode === 'supabase'
      ? liveBizMemberships
      : demoAccess.businessMemberships;
  const branchMemberships =
    authMode === 'supabase'
      ? liveBranchMemberships
      : demoAccess.branchMemberships;

  const needsOnboarding =
    authMode === 'supabase' &&
    authStatus === 'authenticated' &&
    !loading &&
    !error &&
    businesses.length === 0;

  const getAuthorizedBranchesForBusiness = useCallback(
    (businessId: string): Branch[] => {
      return filterAuthorizedBranches({
        businessId,
        allBranches: branches,
        businessMemberships,
        branchMemberships,
      });
    },
    [branchMemberships, branches, businessMemberships],
  );

  const getRoleForScope = useCallback(
    (businessId: string, branchId: string | null): RoleCode | null => {
      const bm = businessMemberships.find(
        (m) => m.businessId === businessId && m.status === 'active',
      );
      if (!bm) return null;
      if (isBusinessAdminRole(bm.roleCode)) return bm.roleCode;
      if (branchId) {
        const brm = branchMemberships.find(
          (m) =>
            m.businessId === businessId && m.branchId === branchId && m.isActive,
        );
        return brm?.roleCode ?? null;
      }
      return bm.roleCode;
    },
    [branchMemberships, businessMemberships],
  );

  const getPermissionsForScope = useCallback(
    (businessId: string, branchId: string | null): Set<PermissionCode> => {
      return resolveEffectivePermissions({
        businessId,
        branchId,
        businessMemberships,
        branchMemberships,
      });
    },
    [branchMemberships, businessMemberships],
  );

  const hasPermission = useCallback(
    (
      businessId: string,
      branchId: string | null,
      permission: PermissionCode,
    ): boolean => {
      return getPermissionsForScope(businessId, branchId).has(permission);
    },
    [getPermissionsForScope],
  );

  const setDemoSimulation = useCallback(
    (role: RoleCode, branchId: string | 'all') => {
      setDemoSimulatedRole(role);
      setDemoScopedBranchId(branchId);
      if (typeof window !== 'undefined' && authMode === 'demo') {
        try {
          window.sessionStorage.setItem(
            'foodos_demo_sim_v1',
            JSON.stringify({ role, branchId }),
          );
        } catch {
          // ignore storage errors
        }
      }
    },
    [authMode],
  );

  const createBusiness = useCallback(
    async (payload: CreateBusinessPayload) => {
      if (authMode !== 'supabase') {
        return {
          error:
            'Business creation RPC runs against Supabase in live mode. Switch to Supabase mode with .env.local to provision persistent tenants.',
        };
      }
      const res = await authorizationService.createBusinessWithOwner(payload);
      if ('error' in res) {
        return { error: res.error };
      }
      await refreshAccess();
      return {
        businessId: res.businessId,
        branchId: res.branchId,
        error: null,
      };
    },
    [authMode, refreshAccess],
  );

  const addDemoInvitation = useCallback(
    (params: {
      businessId: string;
      email: string;
      roleCode: RoleCode;
      branchId?: string | null;
    }): BusinessInvitationRecord => {
      const branch = params.branchId
        ? SEED_BRANCHES.find((b) => b.id === params.branchId)
        : null;
      const randomToken = `DEMO-INV-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const record: BusinessInvitationRecord = {
        id: `inv-${Date.now()}`,
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        branchName: branch ? `${branch.name} (${branch.code})` : null,
        email: params.email.trim().toLowerCase(),
        roleCode: params.roleCode,
        status: 'pending',
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        createdAt: new Date().toISOString(),
        rawToken: randomToken,
      };
      setDemoInvitations((prev) => [record, ...prev]);
      return record;
    },
    [],
  );

  const revokeDemoInvitation = useCallback((invitationId: string) => {
    setDemoInvitations((prev) =>
      prev.map((inv) =>
        inv.id === invitationId ? { ...inv, status: 'revoked' } : inv,
      ),
    );
  }, []);

  const updateDemoMemberAccess = useCallback(
    (params: {
      targetUserId: string;
      roleCode: RoleCode;
      branchIds: string[];
      status: MembershipStatus;
    }) => {
      setDemoMembers((prev) =>
        prev.map((m) =>
          m.userId === params.targetUserId
            ? {
                ...m,
                roleCode: params.roleCode,
                branchIds: ROLE_DEFINITIONS[params.roleCode].isBusinessWide
                  ? SEED_BRANCHES.map((b) => b.id)
                  : params.branchIds,
                status: params.status,
                updatedAt: new Date().toISOString(),
              }
            : m,
        ),
      );
    },
    [],
  );

  return (
    <AuthorizationContext.Provider
      value={{
        loading,
        error,
        needsOnboarding,
        businesses,
        branches,
        businessMemberships,
        branchMemberships,
        demoSimulatedRole,
        demoScopedBranchId,
        setDemoSimulation,
        getAuthorizedBranchesForBusiness,
        getRoleForScope,
        getPermissionsForScope,
        hasPermission,
        refreshAccess,
        createBusiness,
        demoMembers,
        demoInvitations,
        addDemoInvitation,
        revokeDemoInvitation,
        updateDemoMemberAccess,
      }}
    >
      {children}
    </AuthorizationContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuthorization(): AuthorizationContextValue {
  const ctx = useContext(AuthorizationContext);
  if (!ctx) {
    throw new Error(
      'useAuthorization must be used within an AuthorizationProvider',
    );
  }
  return ctx;
}
