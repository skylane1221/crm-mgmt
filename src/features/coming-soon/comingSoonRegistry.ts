import {
  Armchair,
  BarChart3,
  BookOpen,
  CalendarClock,
  FileBarChart,
  FolderTree,
  Landmark,
  Plug,
  Receipt,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Truck,
  UserCog,
  Users,
} from 'lucide-react';
import type { ComingSoonModuleConfig } from './ComingSoonPage';

export const COMING_SOON_MODULES: Record<string, ComingSoonModuleConfig> = {
  tables: {
    title: 'Tables & Floor Plan',
    section: 'Operations',
    description:
      'Interactive multi-zone dining floor layout, table occupancy states, merge/split check workflows, and QR table ordering assignment.',
    icon: Armchair,
    plannedScope: [
      'Visual floor & section builder',
      'Live occupied / vacant / billed status',
      'Table transfer & split check support',
      'Dine-in turnaround duration tracking',
    ],
    relatedActiveRoute: { label: 'Go to POS Terminal', to: '/pos' },
  },
  reservations: {
    title: 'Reservations',
    section: 'Operations',
    description:
      'Guest waitlist and advance table booking calendar with party-size pacing, SMS confirmation hooks, and walk-in queue management.',
    icon: CalendarClock,
    plannedScope: [
      'Slot capacity & shift pacing rules',
      'Waitlist SMS & guest check-in log',
      'VIP & dietary note tagging',
      'No-show & cancellation tracking',
    ],
    relatedActiveRoute: { label: 'View Live Orders', to: '/orders' },
  },
  categories: {
    title: 'Categories',
    section: 'Catalog',
    description:
      'Centralized hierarchy for menu categories, kitchen routing rules, daypart visibility schedules, and POS display ordering.',
    icon: FolderTree,
    plannedScope: [
      'Nested category & sub-category trees',
      'Breakfast / lunch / evening daypart rules',
      'Default GST & HSN mapping per category',
      'Aggregator category mapping (Swiggy/Zomato)',
    ],
    relatedActiveRoute: { label: 'Open Menu Management', to: '/menu' },
  },
  recipes: {
    title: 'Recipes & Costing',
    section: 'Catalog',
    description:
      'Bill-of-Materials (BOM) linking menu items and variants to raw ingredients for automated food-cost %, yield variance, and theoretical depletion.',
    icon: BookOpen,
    plannedScope: [
      'Multi-level sub-recipe & prep batch BOM',
      'Real-time ingredient cost rollups',
      'Automated POS-to-inventory depletion',
      'Target vs actual food cost variance',
    ],
    relatedActiveRoute: { label: 'View Ingredients', to: '/ingredients' },
  },
  modifiers: {
    title: 'Modifiers Library',
    section: 'Catalog',
    description:
      'Reusable modifier groups, min/max selection rules, nested toppings, and cross-outlet pricing overrides shared across menu products.',
    icon: SlidersHorizontal,
    plannedScope: [
      'Shared modifier groups across items',
      'Mandatory vs optional selection rules',
      'Modifier-level inventory links',
      'Channel-specific modifier pricing',
    ],
    relatedActiveRoute: { label: 'Manage Menu Items', to: '/menu' },
  },
  suppliers: {
    title: 'Suppliers',
    section: 'Inventory',
    description:
      'Vendor directory with FSSAI & GSTIN compliance records, contracted rate cards, lead times, and branch-specific delivery schedules.',
    icon: Truck,
    plannedScope: [
      'Vendor master & GSTIN verification',
      'Contracted ingredient rate cards',
      'Lead time & fulfillment scoring',
      'Credit terms & payment cycles',
    ],
    relatedActiveRoute: { label: 'Open Stock Overview', to: '/inventory' },
  },
  'purchase-orders': {
    title: 'Purchase Orders',
    section: 'Inventory',
    description:
      'Procurement lifecycle from auto-suggested low-stock indents to vendor PO dispatch, Goods Received Notes (GRN), and invoice matching.',
    icon: Store,
    plannedScope: [
      'Auto-indent from reorder thresholds',
      'PO approval workflow & PDF export',
      'GRN partial delivery & variance check',
      'Direct stock update on GRN sign-off',
    ],
    relatedActiveRoute: { label: 'View Low-Stock Ingredients', to: '/ingredients' },
  },
  customers: {
    title: 'Customers & CRM',
    section: 'Management',
    description:
      'Unified guest profiles across dine-in, takeaway, and online channels with order history, loyalty wallet points, and feedback logs.',
    icon: Users,
    plannedScope: [
      'Unified phone-number guest directory',
      'Visit frequency & lifetime spend LTV',
      'Points & cashback loyalty programs',
      'Automated birthday & win-back campaigns',
    ],
    relatedActiveRoute: { label: 'View Orders', to: '/orders' },
  },
  employees: {
    title: 'Employees & Shifts',
    section: 'Management',
    description:
      'Outlet staff roster, shift scheduling, POS PIN assignment, attendance logs, and station-level performance summaries.',
    icon: UserCog,
    plannedScope: [
      'Multi-branch shift roster builder',
      'POS terminal PIN & cashier shifts',
      'Clock-in / clock-out attendance tracking',
      'Kitchen & FOH role assignments',
    ],
    relatedActiveRoute: { label: 'Open Kitchen Display', to: '/kds' },
  },
  expenses: {
    title: 'Expenses',
    section: 'Management',
    description:
      'Store-level petty cash ledger, utility bills, rent, maintenance payouts, and vendor expense approvals with receipt attachments.',
    icon: Receipt,
    plannedScope: [
      'Outlet petty cash & shift register',
      'Recurring rent & utility expense schedules',
      'Category tagging & GST input credit',
      'Approval limits by branch manager',
    ],
  },
  finance: {
    title: 'Finance & Payouts',
    section: 'Management',
    description:
      'Bank settlement reconciliation across UPI, cards, cash drawers, and Swiggy/Zomato aggregator payouts alongside outlet P&L statements.',
    icon: Landmark,
    plannedScope: [
      'Payment gateway & UPI reconciliation',
      'Aggregator commission & payout audit',
      'Outlet-wise contribution P&L',
      'GST GSTR-1 & tax summary exports',
    ],
    relatedActiveRoute: { label: 'View Orders Settlement', to: '/orders' },
  },
  analytics: {
    title: 'Advanced Analytics',
    section: 'Insights',
    description:
      'Deep cohort analysis, menu engineering matrix (Stars vs Dogs), hour-by-hour demand heatmaps, and multi-outlet benchmarking.',
    icon: BarChart3,
    plannedScope: [
      'Menu engineering profitability matrix',
      'Outlet-to-outlet KPI comparison',
      'Daypart & weather demand correlation',
      'Wastage & kitchen prep-time analytics',
    ],
  },
  reports: {
    title: 'Reports & Exports',
    section: 'Insights',
    description:
      'Scheduled executive CSV/PDF report packs for daily sales registers (DSR), item-wise tax splits, stock valuation, and void audits.',
    icon: FileBarChart,
    plannedScope: [
      'Daily Sales Register (DSR) exports',
      'GST tax slab summary reports',
      'Stock movement & wastage audit PDF',
      'Scheduled email digest delivery',
    ],
    relatedActiveRoute: { label: 'View Orders Log', to: '/orders' },
  },
  settings: {
    title: 'Settings',
    section: 'Administration',
    description:
      'Organization profile, FSSAI license & GSTIN tax rules, receipt header templates, thermal printer routing, and branch operating hours.',
    icon: Settings,
    plannedScope: [
      'Brand, legal entity & GSTIN setup',
      'Thermal KOT & customer bill templates',
      'Tax slab & service charge rules',
      'Outlet operating hours & holidays',
    ],
    relatedActiveRoute: { label: 'Open Menu Management', to: '/menu' },
  },
  'users-permissions': {
    title: 'Users & Permissions',
    section: 'Administration',
    description:
      'Role-Based Access Control (RBAC) governing backoffice, POS discount overrides, inventory adjustments, and multi-branch visibility.',
    icon: ShieldCheck,
    plannedScope: [
      'Granular role permission matrices',
      'Outlet-scoped access assignments',
      'Void, refund & discount PIN controls',
      'Audit trail of sensitive actions',
    ],
  },
  integrations: {
    title: 'Integrations',
    section: 'Administration',
    description:
      'Bi-directional connectors for food delivery aggregators, UPI/EDC payment terminals, accounting ERPs, and cloud fiscal printers.',
    icon: Plug,
    plannedScope: [
      'Swiggy & Zomato menu/order sync',
      'Razorpay / Pine Labs / Paytm EDC hooks',
      'TallyPrime & Zoho Books journal sync',
      'WhatsApp receipt & alert webhooks',
    ],
    relatedActiveRoute: { label: 'Open Orders Queue', to: '/orders' },
  },
};
