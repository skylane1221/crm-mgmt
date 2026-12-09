import { describe, expect, it } from 'vitest';
import {
  createBusinessSchema,
  filterAuthorizedBranches,
  inviteMemberSchema,
  isBusinessAdminRole,
  resolveEffectivePermissions,
  ROLE_DEFINITIONS,
} from '../authorizationService';
import type {
  BranchMembershipSummary,
  BusinessMembershipSummary,
} from '../../../types/auth';
import type { Branch } from '../../../types/domain';

const TEST_BRANCHES: Branch[] = [
  {
    id: 'br-a1',
    businessId: 'biz-a',
    name: 'A Indiranagar',
    code: 'A-01',
    city: 'Bengaluru',
    state: 'KA',
    isPrimary: true,
  },
  {
    id: 'br-a2',
    businessId: 'biz-a',
    name: 'A Koramangala',
    code: 'A-02',
    city: 'Bengaluru',
    state: 'KA',
  },
  {
    id: 'br-b1',
    businessId: 'biz-b',
    name: 'B Connaught Place',
    code: 'B-01',
    city: 'New Delhi',
    state: 'DL',
    isPrimary: true,
  },
];

describe('multi-tenant authorization & RBAC boundaries', () => {
  it('isolates branches across businesses and restricts branch-pinned staff to assigned branches', () => {
    const bizMemberships: BusinessMembershipSummary[] = [
      {
        id: 'bm-1',
        businessId: 'biz-a',
        userId: 'user-cashier',
        roleCode: 'cashier',
        status: 'active',
      },
    ];
    const branchMemberships: BranchMembershipSummary[] = [
      {
        id: 'brm-1',
        businessId: 'biz-a',
        branchId: 'br-a1',
        userId: 'user-cashier',
        roleCode: 'cashier',
        isActive: true,
      },
    ];

    const bizABranches = filterAuthorizedBranches({
      businessId: 'biz-a',
      allBranches: TEST_BRANCHES,
      businessMemberships: bizMemberships,
      branchMemberships,
    });
    expect(bizABranches.map((b) => b.id)).toEqual(['br-a1']);

    // Cross-business access must return zero branches
    const bizBBranches = filterAuthorizedBranches({
      businessId: 'biz-b',
      allBranches: TEST_BRANCHES,
      businessMemberships: bizMemberships,
      branchMemberships,
    });
    expect(bizBBranches).toEqual([]);
  });

  it('grants business owners and admins access to all branches within their business only', () => {
    const bizMemberships: BusinessMembershipSummary[] = [
      {
        id: 'bm-owner',
        businessId: 'biz-a',
        userId: 'user-owner',
        roleCode: 'owner',
        status: 'active',
      },
    ];

    expect(isBusinessAdminRole('owner')).toBe(true);
    expect(isBusinessAdminRole('cashier')).toBe(false);

    const allowed = filterAuthorizedBranches({
      businessId: 'biz-a',
      allBranches: TEST_BRANCHES,
      businessMemberships: bizMemberships,
      branchMemberships: [],
    });
    expect(allowed.map((b) => b.id)).toEqual(['br-a1', 'br-a2']);

    const otherBiz = filterAuthorizedBranches({
      businessId: 'biz-b',
      allBranches: TEST_BRANCHES,
      businessMemberships: bizMemberships,
      branchMemberships: [],
    });
    expect(otherBiz).toEqual([]);
  });

  it('enforces strict role permissions and denies unassigned branch permissions', () => {
    const bizMemberships: BusinessMembershipSummary[] = [
      {
        id: 'bm-cashier',
        businessId: 'biz-a',
        userId: 'user-cashier',
        roleCode: 'cashier',
        status: 'active',
      },
    ];
    const branchMemberships: BranchMembershipSummary[] = [
      {
        id: 'brm-a1',
        businessId: 'biz-a',
        branchId: 'br-a1',
        userId: 'user-cashier',
        roleCode: 'cashier',
        isActive: true,
      },
    ];

    const assignedPerms = resolveEffectivePermissions({
      businessId: 'biz-a',
      branchId: 'br-a1',
      businessMemberships: bizMemberships,
      branchMemberships,
    });
    expect(assignedPerms.has('pos.operate')).toBe(true);
    expect(assignedPerms.has('orders.read')).toBe(true);
    expect(assignedPerms.has('orders.cancel')).toBe(false);
    expect(assignedPerms.has('orders.refund')).toBe(false);
    expect(assignedPerms.has('menu.write')).toBe(false);
    expect(assignedPerms.has('inventory.adjust')).toBe(false);

    // Unassigned branch br-a2 returns empty permission set
    const unassignedPerms = resolveEffectivePermissions({
      businessId: 'biz-a',
      branchId: 'br-a2',
      businessMemberships: bizMemberships,
      branchMemberships,
    });
    expect(unassignedPerms.size).toBe(0);

    // Kitchen staff cannot operate POS or manage members
    expect(ROLE_DEFINITIONS.kitchen_staff.permissions).toEqual([
      'menu.read',
      'kds.read',
      'kds.update',
    ]);
  });

  it('validates business onboarding and member invitation schemas', () => {
    expect(
      createBusinessSchema.safeParse({
        name: 'Roast & Hearth',
        legalName: 'Roast & Hearth Pvt Ltd',
        businessType: 'Cafe & Bakery',
        branchName: 'Indiranagar',
        branchCode: 'BLR-01',
        city: 'Bengaluru',
        state: 'KA',
      }).success,
    ).toBe(true);

    expect(
      inviteMemberSchema.safeParse({
        email: 'not-an-email',
        roleCode: 'cashier',
      }).success,
    ).toBe(false);
  });
});
