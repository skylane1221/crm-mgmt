import type { LucideIcon } from 'lucide-react';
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
  PackageCheck,
  Plug,
  Receipt,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Truck,
  Users,
  UserCog,
  UtensilsCrossed,
  Armchair,
} from 'lucide-react';

export interface NavItem {
  label: string;
  path: string;
  icon: LucideIcon;
  implemented: boolean;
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
      },
      {
        label: 'Orders',
        path: '/orders',
        icon: ClipboardList,
        implemented: true,
      },
      {
        label: 'Kitchen Display',
        path: '/kds',
        icon: ChefHat,
        implemented: true,
      },
      {
        label: 'Tables',
        path: '/tables',
        icon: Armchair,
        implemented: false,
      },
      {
        label: 'Reservations',
        path: '/reservations',
        icon: CalendarClock,
        implemented: false,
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
      },
      {
        label: 'Categories',
        path: '/categories',
        icon: FolderTree,
        implemented: false,
      },
      {
        label: 'Recipes & Costing',
        path: '/recipes',
        icon: BookOpen,
        implemented: false,
      },
      {
        label: 'Modifiers',
        path: '/modifiers',
        icon: SlidersHorizontal,
        implemented: false,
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
      },
      {
        label: 'Ingredients',
        path: '/ingredients',
        icon: PackageCheck,
        implemented: true,
      },
      {
        label: 'Suppliers',
        path: '/suppliers',
        icon: Truck,
        implemented: false,
      },
      {
        label: 'Purchase Orders',
        path: '/purchase-orders',
        icon: Store,
        implemented: false,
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
        implemented: false,
      },
      {
        label: 'Employees',
        path: '/employees',
        icon: UserCog,
        implemented: false,
      },
      {
        label: 'Expenses',
        path: '/expenses',
        icon: Receipt,
        implemented: false,
      },
      {
        label: 'Finance',
        path: '/finance',
        icon: Landmark,
        implemented: false,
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
        implemented: false,
      },
      {
        label: 'Reports',
        path: '/reports',
        icon: FileBarChart,
        implemented: false,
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
      },
      {
        label: 'Users & Permissions',
        path: '/users-permissions',
        icon: ShieldCheck,
        implemented: false,
      },
      {
        label: 'Integrations',
        path: '/integrations',
        icon: Plug,
        implemented: false,
      },
    ],
  },
];
