import {
  SEED_ACTIVITIES,
  SEED_BRANCHES,
  SEED_BUSINESSES,
  SEED_CREDIT_WALLETS,
  SEED_CUSTOMERS,
  SEED_FEATURE_FLAGS,
  SEED_GRNS,
  SEED_INGREDIENTS,
  SEED_JOB_RUNS,
  SEED_ORDERS,
  SEED_PERSISTENT_NOTIFICATIONS,
  SEED_PRODUCTS,
  SEED_PURCHASE_ORDERS,
  SEED_RECIPES,
  SEED_SAAS_INVOICES,
  SEED_STOCK_ADJUSTMENTS,
  SEED_STOCK_MOVEMENTS,
  SEED_SUBSCRIPTIONS,
  SEED_SUPPLIERS,
  SEED_WALLET_TRANSACTIONS,
  SEED_WEBHOOK_EVENTS,
} from '../data/seedData';
import type {
  ActivityEvent,
  Branch,
  Business,
  Customer,
  DateFilterState,
  FeatureFlagRecord,
  GoodsReceivedNote,
  Ingredient,
  NotificationItem,
  Order,
  Product,
  PurchaseOrder,
  Recipe,
  ScheduledJobRun,
  StockAdjustment,
  StockMovement,
  Supplier,
  WebhookEventRecord,
} from '../types/domain';
import type { SavedDashboardLayout } from '../types/dashboard';
import type {
  BusinessSubscription,
  CreditWallet,
  CreditWalletTransaction,
  SaasInvoice,
} from '../types/billing';
import { shiftLocalDate, toLocalISODate } from '../utils/format';
import { broadcastDemoStateChange } from './realtime/kdsRealtimeService';

const STORAGE_KEY = 'foodos_phase1_demo_state_v1';
const SCHEMA_VERSION = 1;

export interface PersistedDemoSnapshot {
  version: number;
  selectedBusinessId: string;
  selectedBranchId: string;
  sidebarCollapsed: boolean;
  dateFilter: DateFilterState;
  businesses?: Business[];
  products: Product[];
  ingredients: Ingredient[];
  stockAdjustments: StockAdjustment[];
  stockMovements: StockMovement[];
  recipes: Recipe[];
  suppliers?: Supplier[];
  purchaseOrders?: PurchaseOrder[];
  grns?: GoodsReceivedNote[];
  customers?: Customer[];
  webhookEvents?: WebhookEventRecord[];
  jobRuns?: ScheduledJobRun[];
  featureFlags?: FeatureFlagRecord[];
  persistentNotifications?: Array<
    NotificationItem & { businessId: string; branchId?: string }
  >;
  dashboardLayouts?: SavedDashboardLayout[];
  subscriptions?: BusinessSubscription[];
  creditWallets?: CreditWallet[];
  walletTransactions?: CreditWalletTransaction[];
  saasInvoices?: SaasInvoice[];
  orders: Order[];
  activities: ActivityEvent[];
  readNotificationIds: string[];
}

export function createInitialSnapshot(): PersistedDemoSnapshot {
  const defaultBiz = SEED_BUSINESSES[0].id;
  const defaultBranch =
    SEED_BRANCHES.find((b) => b.businessId === defaultBiz && b.isPrimary)?.id ??
    SEED_BRANCHES[0].id;

  return {
    version: SCHEMA_VERSION,
    selectedBusinessId: defaultBiz,
    selectedBranchId: defaultBranch,
    sidebarCollapsed: false,
    dateFilter: {
      preset: 'today',
      customStart: shiftLocalDate(-6),
      customEnd: toLocalISODate(new Date()),
    },
    businesses: SEED_BUSINESSES,
    products: SEED_PRODUCTS,
    ingredients: SEED_INGREDIENTS,
    stockAdjustments: SEED_STOCK_ADJUSTMENTS,
    stockMovements: SEED_STOCK_MOVEMENTS,
    recipes: SEED_RECIPES,
    suppliers: SEED_SUPPLIERS,
    purchaseOrders: SEED_PURCHASE_ORDERS,
    grns: SEED_GRNS,
    customers: SEED_CUSTOMERS,
    webhookEvents: SEED_WEBHOOK_EVENTS,
    jobRuns: SEED_JOB_RUNS,
    featureFlags: SEED_FEATURE_FLAGS,
    persistentNotifications: SEED_PERSISTENT_NOTIFICATIONS,
    dashboardLayouts: [],
    subscriptions: SEED_SUBSCRIPTIONS,
    creditWallets: SEED_CREDIT_WALLETS,
    walletTransactions: SEED_WALLET_TRANSACTIONS,
    saasInvoices: SEED_SAAS_INVOICES,
    orders: SEED_ORDERS,
    activities: SEED_ACTIVITIES,
    readNotificationIds: [],
  };
}

export const demoRepository = {
  getBusinesses(): Business[] {
    return this.loadSnapshot().businesses ?? SEED_BUSINESSES;
  },

  getBranches(): Branch[] {
    return SEED_BRANCHES;
  },

  loadSnapshot(): PersistedDemoSnapshot {
    const fallback = createInitialSnapshot();
    if (typeof window === 'undefined') return fallback;

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;

      const parsed = JSON.parse(raw) as Partial<PersistedDemoSnapshot>;
      if (parsed.version !== SCHEMA_VERSION) {
        return fallback;
      }

      if (
        !Array.isArray(parsed.products) ||
        !Array.isArray(parsed.ingredients) ||
        !Array.isArray(parsed.orders)
      ) {
        return fallback;
      }

      return {
        ...fallback,
        ...parsed,
        dateFilter: parsed.dateFilter?.preset ? parsed.dateFilter : fallback.dateFilter,
        stockAdjustments: Array.isArray(parsed.stockAdjustments)
          ? parsed.stockAdjustments
          : fallback.stockAdjustments,
        stockMovements: Array.isArray(parsed.stockMovements)
          ? parsed.stockMovements
          : fallback.stockMovements,
        recipes: Array.isArray(parsed.recipes)
          ? parsed.recipes
          : fallback.recipes,
        businesses: Array.isArray(parsed.businesses)
          ? parsed.businesses
          : fallback.businesses,
        suppliers: Array.isArray(parsed.suppliers)
          ? parsed.suppliers
          : fallback.suppliers,
        purchaseOrders: Array.isArray(parsed.purchaseOrders)
          ? parsed.purchaseOrders
          : fallback.purchaseOrders,
        grns: Array.isArray(parsed.grns) ? parsed.grns : fallback.grns,
        customers: Array.isArray(parsed.customers)
          ? parsed.customers
          : fallback.customers,
        webhookEvents: Array.isArray(parsed.webhookEvents)
          ? parsed.webhookEvents
          : fallback.webhookEvents,
        jobRuns: Array.isArray(parsed.jobRuns)
          ? parsed.jobRuns
          : fallback.jobRuns,
        featureFlags: Array.isArray(parsed.featureFlags)
          ? parsed.featureFlags
          : fallback.featureFlags,
        persistentNotifications: Array.isArray(parsed.persistentNotifications)
          ? parsed.persistentNotifications
          : fallback.persistentNotifications,
        dashboardLayouts: Array.isArray(parsed.dashboardLayouts)
          ? parsed.dashboardLayouts
          : fallback.dashboardLayouts,
        subscriptions: Array.isArray(parsed.subscriptions)
          ? parsed.subscriptions
          : fallback.subscriptions,
        creditWallets: Array.isArray(parsed.creditWallets)
          ? parsed.creditWallets
          : fallback.creditWallets,
        walletTransactions: Array.isArray(parsed.walletTransactions)
          ? parsed.walletTransactions
          : fallback.walletTransactions,
        saasInvoices: Array.isArray(parsed.saasInvoices)
          ? parsed.saasInvoices
          : fallback.saasInvoices,
        activities: Array.isArray(parsed.activities)
          ? parsed.activities
          : fallback.activities,
        readNotificationIds: Array.isArray(parsed.readNotificationIds)
          ? parsed.readNotificationIds
          : [],
      };
    } catch {
      return fallback;
    }
  },

  saveSnapshot(snapshot: PersistedDemoSnapshot): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      broadcastDemoStateChange('demoRepository');
    } catch {
      // Ignore storage quota errors in demo mode
    }
  },

  resetSnapshot(): PersistedDemoSnapshot {
    const fresh = createInitialSnapshot();
    this.saveSnapshot(fresh);
    return fresh;
  },
};
