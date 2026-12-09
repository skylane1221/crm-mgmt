import type { Branch, Business, BusinessType } from './domain';

export type RoleCode =
  | 'owner'
  | 'admin'
  | 'branch_manager'
  | 'cashier'
  | 'kitchen_staff'
  | 'inventory_manager';

export type PermissionCode =
  | 'business.manage'
  | 'members.manage'
  | 'menu.read'
  | 'menu.write'
  | 'pos.operate'
  | 'orders.read'
  | 'orders.cancel'
  | 'orders.refund'
  | 'kds.read'
  | 'kds.update'
  | 'inventory.read'
  | 'inventory.adjust'
  | 'procurement.manage'
  | 'analytics.read'
  | 'customers.manage';

export type MembershipStatus = 'invited' | 'active' | 'suspended';

export interface RoleDefinition {
  code: RoleCode;
  name: string;
  description: string;
  isBusinessWide: boolean;
  permissions: PermissionCode[];
}

export interface BusinessMembershipSummary {
  id: string;
  businessId: string;
  userId: string;
  roleCode: RoleCode;
  status: MembershipStatus;
}

export interface BranchMembershipSummary {
  id: string;
  businessId: string;
  branchId: string;
  userId: string;
  roleCode: RoleCode;
  isActive: boolean;
}

export interface TenantAccessBundle {
  businesses: Business[];
  branches: Branch[];
  businessMemberships: BusinessMembershipSummary[];
  branchMemberships: BranchMembershipSummary[];
}

export interface BusinessMemberRecord {
  userId: string;
  fullName: string;
  email: string;
  roleCode: RoleCode;
  status: MembershipStatus;
  branchIds: string[];
  updatedAt: string;
}

export interface BusinessInvitationRecord {
  id: string;
  businessId: string;
  branchId: string | null;
  branchName: string | null;
  email: string;
  roleCode: RoleCode;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
  rawToken?: string; // populated only at creation time for one-time invite copy
}

export interface CreateBusinessPayload {
  name: string;
  legalName: string;
  businessType: BusinessType;
  gstin?: string;
  branchName: string;
  branchCode: string;
  city: string;
  state: string;
}
