import type { LucideIcon } from 'lucide-react';
import type { PermissionCode } from '../types/auth';
import {
  BarChart3,
  BookOpen,
  Boxes,
  CalendarClock,
  ChefHat,
  ClipboardList,
  CreditCard,
  FileBarChart,
  FolderTree,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  PackageCheck,
  Plug,
  Receipt,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  Truck,
  Users,
  UserCog,
  UtensilsCrossed,
  Wallet,
  Armchair,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  implemented: boolean;
  requiredPermission?: PermissionCode;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const SIDEBAR_SECTIONS: NavSection[] = [
  {
    title: 'OVERVIEW',
    items: [
      {
        label: 'Dashboard',
        path: '/',
        icon: LayoutDashboard,
        implemented: true,
      },
      {
        label: 'Custom Dashboards',
        path: '/custom-dashboard',
        icon: LayoutGrid,
        implemented: true,
        requiredPermission: 'analytics.read',
      },
    ],
  },
  {
    title: 'OPERATIONS',
    items: [
      {
        label: 'POS',
        path: '/pos',
        icon: CreditCard,
        implemented: true,
        requiredPermission: 'pos.operate',
      },
      {
        label: 'Orders',
        path: '/orders',
        icon: ClipboardList,
        implemented: true,
        requiredPermission: 'orders.read',
      },
      {
        label: 'Kitchen Display',
        path: '/kds',
        icon: ChefHat,
        implemented: true,
        requiredPermission: 'kds.read',
      },
      {
        label: 'Tables',
        path: '/tables',
        icon: Armchair,
        implemented: false,
        requiredPermission: 'pos.operate',
      },
      {
        label: 'Reservations',
        path: '/reservations',
        icon: CalendarClock,
        implemented: false,
        requiredPermission: 'pos.operate',
      },
    ],
  },
  {
    title: 'CATALOG',
    items: [
      {
        label: 'Menu Management',
        path: '/menu',
        icon: UtensilsCrossed,
        implemented: true,
        requiredPermission: 'menu.read',
      },
      {
        label: 'Categories',
        path: '/categories',
        icon: FolderTree,
        implemented: false,
        requiredPermission: 'menu.read',
      },
      {
        label: 'Recipes & Costing',
        path: '/recipes',
        icon: BookOpen,
        implemented: true,
        requiredPermission: 'inventory.read',
      },
      {
        label: 'Modifiers',
        path: '/modifiers',
        icon: SlidersHorizontal,
        implemented: false,
        requiredPermission: 'menu.read',
      },
    ],
  },
  {
    title: 'INVENTORY',
    items: [
      {
        label: 'Stock Overview',
        path: '/inventory',
        icon: Boxes,
        implemented: true,
        requiredPermission: 'inventory.read',
      },
      {
        label: 'Ingredients',
        path: '/ingredients',
        icon: PackageCheck,
        implemented: true,
        requiredPermission: 'inventory.read',
      },
      {
        label: 'Suppliers',
        path: '/suppliers',
        icon: Truck,
        implemented: true,
        requiredPermission: 'procurement.manage',
      },
      {
        label: 'Purchase Orders',
        path: '/purchase-orders',
        icon: Store,
        implemented: true,
        requiredPermission: 'procurement.manage',
      },
    ],
  },
  {
    title: 'MANAGEMENT',
    items: [
      {
        label: 'Customers',
        path: '/customers',
        icon: Users,
        implemented: true,
        requiredPermission: 'customers.manage',
      },
      {
        label: 'Employees',
        path: '/employees',
        icon: UserCog,
        implemented: true,
        requiredPermission: 'members.manage',
      },
      {
        label: 'Expenses',
        path: '/expenses',
        icon: Receipt,
        implemented: false,
        requiredPermission: 'analytics.read',
      },
      {
        label: 'Finance',
        path: '/finance',
        icon: Landmark,
        implemented: false,
        requiredPermission: 'analytics.read',
      },
    ],
  },
  {
    title: 'INSIGHTS',
    items: [
      {
        label: 'Analytics',
        path: '/analytics',
        icon: BarChart3,
        implemented: true,
        requiredPermission: 'analytics.read',
      },
      {
        label: 'Reports',
        path: '/reports',
        icon: FileBarChart,
        implemented: true,
        requiredPermission: 'analytics.read',
      },
      {
        label: 'AI Assistant',
        path: '/assistant',
        icon: Sparkles,
        implemented: true,
        requiredPermission: 'analytics.read',
      },
    ],
  },
  {
    title: 'ADMINISTRATION',
    items: [
      {
        label: 'Settings',
        path: '/settings',
        icon: Settings,
        implemented: false,
        requiredPermission: 'business.manage',
      },
      {
        label: 'Users & Permissions',
        path: '/users-permissions',
        icon: ShieldCheck,
        implemented: true,
        requiredPermission: 'members.manage',
      },
      {
        label: 'Integrations',
        path: '/integrations',
        icon: Plug,
        implemented: true,
        requiredPermission: 'business.manage',
      },
      {
        label: 'Billing & Plans',
        path: '/billing',
        icon: Wallet,
        implemented: true,
        requiredPermission: 'business.manage',
      },
    ],
  },
];
