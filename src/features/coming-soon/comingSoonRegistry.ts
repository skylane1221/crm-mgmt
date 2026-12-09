import {
  Armchair,
  CalendarClock,
  FolderTree,
  Landmark,
  Receipt,
  Settings,
  SlidersHorizontal,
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
};
