import { z } from 'zod';
import { getSupabaseClient } from '../../lib/supabase';
import type { Branch, Business } from '../../types/domain';
import type {
  BranchMembershipSummary,
  BusinessInvitationRecord,
  BusinessMemberRecord,
  BusinessMembershipSummary,
  CreateBusinessPayload,
  MembershipStatus,
  PermissionCode,
  RoleCode,
  RoleDefinition,
  TenantAccessBundle,
} from '../../types/auth';

export const ALL_PERMISSIONS: { code: PermissionCode; label: string; group: string }[] = [
  { code: 'business.manage', label: 'Manage Business & Branches', group: 'Administration' },
  { code: 'members.manage', label: 'Manage Staff & Permissions', group: 'Administration' },
  { code: 'menu.read', label: 'View Menu Catalog', group: 'Catalog' },
  { code: 'menu.write', label: 'Edit Menu Items & Availability', group: 'Catalog' },
  { code: 'pos.operate', label: 'Operate POS Terminal', group: 'Operations' },
  { code: 'orders.read', label: 'View Orders & Receipts', group: 'Operations' },
  { code: 'orders.cancel', label: 'Cancel Orders', group: 'Operations' },
  { code: 'orders.refund', label: 'Issue Payment Refunds', group: 'Operations' },
  { code: 'kds.read', label: 'View Kitchen Display', group: 'Kitchen' },
  { code: 'kds.update', label: 'Update Kitchen Status', group: 'Kitchen' },
  { code: 'inventory.read', label: 'View Stock & Ingredients', group: 'Inventory' },
  { code: 'inventory.adjust', label: 'Adjust Stock & Log Waste', group: 'Inventory' },
  { code: 'procurement.manage', label: 'Suppliers & Purchase Orders', group: 'Inventory' },
  { code: 'analytics.read', label: 'Executive Sales Analytics', group: 'Insights' },
  { code: 'customers.manage', label: 'Customers & CRM', group: 'Management' },
];

export const ROLE_DEFINITIONS: Record<RoleCode, RoleDefinition> = {
  owner: {
    code: 'owner',
    name: 'Business Owner',
    description: 'Full tenant ownership, billing, RBAC, and all-branch operations.',
    isBusinessWide: true,
    permissions: ALL_PERMISSIONS.map((p) => p.code),
  },
  admin: {
    code: 'admin',
    name: 'Administrator',
    description: 'Full operational and configuration access across all branches.',
    isBusinessWide: true,
    permissions: ALL_PERMISSIONS.map((p) => p.code),
  },
  branch_manager: {
    code: 'branch_manager',
    name: 'Branch Manager',
    description: 'Assigned branch operations, menu availability, cancellations/refunds, stock & reports.',
    isBusinessWide: false,
    permissions: [
      'menu.read',
      'menu.write',
      'pos.operate',
      'orders.read',
      'orders.cancel',
      'orders.refund',
      'kds.read',
      'kds.update',
      'inventory.read',
      'inventory.adjust',
      'procurement.manage',
      'analytics.read',
      'customers.manage',
    ],
  },
  cashier: {
    code: 'cashier',
    name: 'Cashier / POS',
    description: 'Assigned branch POS checkout, order lookup, and guest capture.',
    isBusinessWide: false,
    permissions: ['menu.read', 'pos.operate', 'orders.read', 'customers.manage'],
  },
  kitchen_staff: {
    code: 'kitchen_staff',
    name: 'Kitchen Staff',
    description: 'Assigned branch KDS ticket viewing and preparation status transitions.',
    isBusinessWide: false,
    permissions: ['menu.read', 'kds.read', 'kds.update'],
  },
  inventory_manager: {
    code: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Assigned branch ingredient control, adjustments, and procurement.',
    isBusinessWide: false,
    permissions: [
      'menu.read',
      'inventory.read',
      'inventory.adjust',
      'procurement.manage',
    ],
  },
};

export const createBusinessSchema = z.object({
  name: z.string().trim().min(2, 'Business name is required.'),
  legalName: z.string().trim().min(2, 'Legal entity name is required.'),
  businessType: z.enum([
    'Cafe & Bakery',
    'Multi-Outlet Restaurant',
    'QSR & Cloud Kitchen',
  ]),
  gstin: z.string().trim().max(20, 'GSTIN must be 20 characters or less.').optional(),
  branchName: z.string().trim().min(2, 'Primary branch name is required.'),
  branchCode: z
    .string()
    .trim()
    .min(2, 'Branch code is required.')
    .max(12, 'Branch code max 12 characters.'),
  city: z.string().trim().min(2, 'City is required.'),
  state: z.string().trim().min(2, 'State code is required.'),
});

export const inviteMemberSchema = z.object({
  email: z.string().trim().email('Valid email address is required.'),
  roleCode: z.enum([
    'owner',
    'admin',
    'branch_manager',
    'cashier',
    'kitchen_staff',
    'inventory_manager',
  ]),
  branchId: z.string().trim().optional(),
});

export function isBusinessAdminRole(roleCode: RoleCode | null | undefined): boolean {
  return roleCode === 'owner' || roleCode === 'admin';
}

/**
 * Pure multi-tenant branch filter mirroring PostgreSQL `is_branch_member` semantics.
 */
export function filterAuthorizedBranches(params: {
  businessId: string;
  allBranches: Branch[];
  businessMemberships: BusinessMembershipSummary[];
  branchMemberships: BranchMembershipSummary[];
}): Branch[] {
  const { businessId, allBranches, businessMemberships, branchMemberships } = params;
  const bizMem = businessMemberships.find(
    (m) => m.businessId === businessId && m.status === 'active',
  );
  if (!bizMem) return [];

  const businessBranches = allBranches.filter((b) => b.businessId === businessId);
  if (isBusinessAdminRole(bizMem.roleCode)) {
    return businessBranches;
  }

  const allowedBranchIds = new Set(
    branchMemberships
      .filter((bm) => bm.businessId === businessId && bm.isActive)
      .map((bm) => bm.branchId),
  );
  return businessBranches.filter((b) => allowedBranchIds.has(b.id));
}

/**
 * Resolves effective permissions for a business + optional branch scope.
 * In Supabase mode, authoritative server permissions from `get_user_permissions` override defaults.
 */
export function resolveEffectivePermissions(params: {
  businessId: string;
  branchId: string | null;
  businessMemberships: BusinessMembershipSummary[];
  branchMemberships: BranchMembershipSummary[];
  serverPermissions?: PermissionCode[] | null;
}): Set<PermissionCode> {
  if (params.serverPermissions) {
    return new Set(params.serverPermissions);
  }

  const bizMem = params.businessMemberships.find(
    (m) => m.businessId === params.businessId && m.status === 'active',
  );
  if (!bizMem) return new Set();

  if (isBusinessAdminRole(bizMem.roleCode)) {
    return new Set(ROLE_DEFINITIONS[bizMem.roleCode].permissions);
  }

  if (params.branchId) {
    const branchMem = params.branchMemberships.find(
      (bm) =>
        bm.businessId === params.businessId &&
        bm.branchId === params.branchId &&
        bm.isActive,
    );
    if (!branchMem) return new Set();
    return new Set(ROLE_DEFINITIONS[branchMem.roleCode].permissions);
  }

  // If viewing all assigned branches for a non-admin role, union active branch permissions
  const union = new Set<PermissionCode>();
  for (const bm of params.branchMemberships) {
    if (bm.businessId === params.businessId && bm.isActive) {
      for (const perm of ROLE_DEFINITIONS[bm.roleCode].permissions) {
        union.add(perm);
      }
    }
  }
  return union;
}

export const authorizationService = {
  async fetchUserTenantAccess(userId: string): Promise<{
    data: TenantAccessBundle | null;
    error: string | null;
  }> {
    const client = getSupabaseClient();
    if (!client) {
      return { data: null, error: 'Supabase client is not configured.' };
    }

    try {
      const [bizRes, branchRes, bizMemRes, brMemRes] = await Promise.all([
        client
          .from('businesses')
          .select('id, name, legal_name, gstin, business_type')
          .is('deleted_at', null)
          .order('created_at', { ascending: true }),
        client
          .from('branches')
          .select('id, business_id, name, code, city, state, is_primary')
          .is('deleted_at', null)
          .eq('is_active', true)
          .order('created_at', { ascending: true }),
        client
          .from('business_memberships')
          .select('id, business_id, user_id, status, roles!inner(code)')
          .eq('user_id', userId)
          .eq('status', 'active'),
        client
          .from('branch_memberships')
          .select('id, business_id, branch_id, user_id, is_active, roles!inner(code)')
          .eq('user_id', userId)
          .eq('is_active', true),
      ]);

      const firstErr =
        bizRes.error || branchRes.error || bizMemRes.error || brMemRes.error;
      if (firstErr) {
        return { data: null, error: firstErr.message };
      }

      const businesses: Business[] = (bizRes.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        legalName: row.legal_name,
        gstin: row.gstin ?? '',
        type: row.business_type,
      }));

      const branches: Branch[] = (branchRes.data ?? []).map((row) => ({
        id: row.id,
        businessId: row.business_id,
        name: row.name,
        code: row.code,
        city: row.city ?? '',
        state: row.state ?? '',
        isPrimary: Boolean(row.is_primary),
      }));

      const businessMemberships: BusinessMembershipSummary[] = (
        bizMemRes.data ?? []
      ).map((row) => {
        const roleRel = Array.isArray(row.roles) ? row.roles[0] : row.roles;
        return {
          id: row.id,
          businessId: row.business_id,
          userId: row.user_id,
          roleCode: (roleRel?.code ?? 'cashier') as RoleCode,
          status: row.status as MembershipStatus,
        };
      });

      const branchMemberships: BranchMembershipSummary[] = (
        brMemRes.data ?? []
      ).map((row) => {
        const roleRel = Array.isArray(row.roles) ? row.roles[0] : row.roles;
        return {
          id: row.id,
          businessId: row.business_id,
          branchId: row.branch_id,
          userId: row.user_id,
          roleCode: (roleRel?.code ?? 'cashier') as RoleCode,
          isActive: Boolean(row.is_active),
        };
      });

      return {
        data: {
          businesses,
          branches,
          businessMemberships,
          branchMemberships,
        },
        error: null,
      };
    } catch (err) {
      return {
        data: null,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to load workspace memberships.',
      };
    }
  },

  async fetchServerPermissions(
    businessId: string,
    branchId: string | null,
  ): Promise<PermissionCode[] | null> {
    const client = getSupabaseClient();
    if (!client) return null;

    const { data, error } = await client.rpc('get_user_permissions', {
      p_business_id: businessId,
      p_branch_id: branchId,
    });
    if (error || !Array.isArray(data)) return null;
    return data as PermissionCode[];
  },

  async createBusinessWithOwner(
    payload: CreateBusinessPayload,
  ): Promise<{ businessId: string; branchId: string } | { error: string }> {
    const client = getSupabaseClient();
    if (!client) return { error: 'Supabase client is not configured.' };

    const { data, error } = await client.rpc('create_business_with_owner', {
      p_name: payload.name,
      p_legal_name: payload.legalName,
      p_business_type: payload.businessType,
      p_gstin: payload.gstin ?? null,
      p_branch_name: payload.branchName,
      p_branch_code: payload.branchCode,
      p_city: payload.city,
      p_state: payload.state,
    });

    if (error) return { error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.business_id) {
      return { error: 'Business provisioning returned an empty response.' };
    }
    return { businessId: row.business_id, branchId: row.branch_id };
  },

  async listBusinessMembers(
    businessId: string,
  ): Promise<{ data: BusinessMemberRecord[]; error: string | null }> {
    const client = getSupabaseClient();
    if (!client) return { data: [], error: 'Supabase client not configured.' };

    const [bmRes, brRes] = await Promise.all([
      client
        .from('business_memberships')
        .select(
          'user_id, status, updated_at, roles!inner(code), profiles!inner(full_name, email)',
        )
        .eq('business_id', businessId),
      client
        .from('branch_memberships')
        .select('user_id, branch_id, is_active')
        .eq('business_id', businessId)
        .eq('is_active', true),
    ]);

    if (bmRes.error) return { data: [], error: bmRes.error.message };
    if (brRes.error) return { data: [], error: brRes.error.message };

    const branchMap = new Map<string, string[]>();
    for (const row of brRes.data ?? []) {
      const list = branchMap.get(row.user_id) ?? [];
      list.push(row.branch_id);
      branchMap.set(row.user_id, list);
    }

    const members: BusinessMemberRecord[] = (bmRes.data ?? []).map((row) => {
      const roleRel = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      const profRel = Array.isArray(row.profiles)
        ? row.profiles[0]
        : row.profiles;
      return {
        userId: row.user_id,
        fullName: profRel?.full_name || 'Team Member',
        email: profRel?.email || '',
        roleCode: (roleRel?.code ?? 'cashier') as RoleCode,
        status: row.status as MembershipStatus,
        branchIds: branchMap.get(row.user_id) ?? [],
        updatedAt: row.updated_at,
      };
    });

    return { data: members, error: null };
  },

  async listBusinessInvitations(
    businessId: string,
  ): Promise<{ data: BusinessInvitationRecord[]; error: string | null }> {
    const client = getSupabaseClient();
    if (!client) return { data: [], error: 'Supabase client not configured.' };

    const { data, error } = await client
      .from('business_invitations')
      .select(
        'id, business_id, branch_id, email, status, expires_at, created_at, roles!inner(code), branches(name)',
      )
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });

    if (error) return { data: [], error: error.message };

    const list: BusinessInvitationRecord[] = (data ?? []).map((row) => {
      const roleRel = Array.isArray(row.roles) ? row.roles[0] : row.roles;
      const branchRel = Array.isArray(row.branches)
        ? row.branches[0]
        : row.branches;
      return {
        id: row.id,
        businessId: row.business_id,
        branchId: row.branch_id,
        branchName: branchRel?.name ?? null,
        email: row.email,
        roleCode: (roleRel?.code ?? 'cashier') as RoleCode,
        status: row.status,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
      };
    });

    return { data: list, error: null };
  },

  async createInvitation(params: {
    businessId: string;
    email: string;
    roleCode: RoleCode;
    branchId?: string | null;
  }): Promise<{
    invitationId?: string;
    rawToken?: string;
    expiresAt?: string;
    error: string | null;
  }> {
    const client = getSupabaseClient();
    if (!client) return { error: 'Supabase client not configured.' };

    const { data, error } = await client.rpc('create_business_invitation', {
      p_business_id: params.businessId,
      p_email: params.email,
      p_role_code: params.roleCode,
      p_branch_id: params.branchId || null,
    });

    if (error) return { error: error.message };
    const row = Array.isArray(data) ? data[0] : data;
    return {
      invitationId: row?.invitation_id,
      rawToken: row?.raw_token,
      expiresAt: row?.expires_at,
      error: null,
    };
  },

  async revokeInvitation(invitationId: string): Promise<{ error: string | null }> {
    const client = getSupabaseClient();
    if (!client) return { error: 'Supabase client not configured.' };

    const { error } = await client
      .from('business_invitations')
      .update({ status: 'revoked' })
      .eq('id', invitationId);

    return { error: error ? error.message : null };
  },

  async updateMemberAccess(params: {
    businessId: string;
    targetUserId: string;
    roleCode: RoleCode;
    branchIds: string[];
    status: MembershipStatus;
  }): Promise<{ error: string | null }> {
    const client = getSupabaseClient();
    if (!client) return { error: 'Supabase client not configured.' };

    const { error } = await client.rpc('update_member_access', {
      p_business_id: params.businessId,
      p_target_user_id: params.targetUserId,
      p_role_code: params.roleCode,
      p_branch_ids: params.branchIds,
      p_status: params.status,
    });

    return { error: error ? error.message : null };
  },
};
