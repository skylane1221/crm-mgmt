import {
  SEED_ACTIVITIES,
  SEED_BRANCHES,
  SEED_BUSINESSES,
  SEED_INGREDIENTS,
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_RECIPES,
  SEED_STOCK_ADJUSTMENTS,
  SEED_STOCK_MOVEMENTS,
} from '../data/seedData';
import type {
  ActivityEvent,
  Branch,
  Business,
  DateFilterState,
  Ingredient,
  Order,
  Product,
  Recipe,
  StockAdjustment,
  StockMovement,
} from '../types/domain';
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
