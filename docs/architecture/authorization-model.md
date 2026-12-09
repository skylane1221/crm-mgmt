# FOODOS — Multi-Tenant Authorization Model

## 1. Identity & Membership Hierarchy

1. **Supabase Auth (`auth.users`)** authenticates every user via JWT.
2. **`public.profiles`** stores user profile metadata provisioned automatically by `on_auth_user_created`.
3. **`public.business_memberships`** binds a user to a `business_id` with a role (`owner`, `admin`, `branch_manager`, `cashier`, `kitchen_staff`, `inventory_manager`) and membership status (`invited`, `active`, `suspended`).
4. **`public.branch_memberships`** scopes non-admin staff to explicit `(business_id, branch_id)` outlets with optional branch-specific role assignments.

## 2. Canonical Roles & Permissions

| Role Code | Scope | Primary Permissions |
| :--- | :--- | :--- |
| `owner` | All branches in business | Full control (`business.manage`, `members.manage`, `menu.*`, `pos.operate`, `orders.*`, `kds.*`, `inventory.*`, `procurement.manage`, `analytics.read`, `customers.manage`) |
| `admin` | All branches in business | Full operational & configuration permissions |
| `branch_manager` | Assigned branch(es) | `menu.read/write`, `pos.operate`, `orders.read/cancel/refund`, `kds.read/update`, `inventory.read/adjust`, `procurement.manage`, `analytics.read`, `customers.manage` |
| `cashier` | Assigned branch(es) | `menu.read`, `pos.operate`, `orders.read`, `customers.manage` |
| `kitchen_staff` | Assigned branch(es) | `menu.read`, `kds.read`, `kds.update` |
| `inventory_manager` | Assigned branch(es) | `menu.read`, `inventory.read`, `inventory.adjust`, `procurement.manage` |

## 3. Database Enforcement Helpers

Defined in `20261205000100_init_organizations_rbac.sql` as `STABLE SECURITY DEFINER SET search_path = public`:

- `public.is_business_member(target_business_id uuid)`
- `public.has_business_admin_role(target_business_id uuid)`
- `public.is_branch_member(target_business_id uuid, target_branch_id uuid)`
- `public.user_has_permission(target_business_id uuid, target_branch_id uuid, required_permission text)`

## 4. Security Boundaries

- Frontend route guards and UI button visibility improve UX only and are **never** treated as security controls.
- Changing `selectedBusinessId` or `selectedBranchId` in the UI cannot retrieve another tenant's data because every query is evaluated by PostgreSQL RLS against `auth.uid()`.
- Feature flags (`feature_flags`) and subscription entitlements (`entitlements`) control product capabilities independently from RBAC permissions.
