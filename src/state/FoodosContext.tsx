import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { demoRepository } from '../services/demoRepository';
import { getWorkspaceRepositories } from '../services/repositories/repositoryFactory';
import {
  mergeRealtimeOrderUpdate,
  subscribeToKdsUpdates,
  type RealtimeConnectionState,
  type RealtimeSubscriptionHandle,
} from '../services/realtime/kdsRealtimeService';
import type {
  IngredientCreateInput,
  OrderCreateInput,
  ProductUpsertInput,
  RecipeUpsertInput,
} from '../services/repositories/interfaces/IWorkspaceRepositories';
import type { ServiceResult } from '../services/repositories/interfaces/types';
import type {
  ActivityEvent,
  Branch,
  Business,
  DateFilterState,
  Ingredient,
  KitchenStatus,
  NotificationItem,
  Order,
  PaymentMethod,
  PaymentStatus,
  Product,
  Recipe,
  StockAdjustment,
  StockAdjustmentType,
  StockMovement,
  StockMovementType,
} from '../types/domain';
import { formatQuantity, getIngredientStatus } from '../utils/format';
import { useAuth } from './AuthContext';
import { useAuthorization } from './AuthorizationContext';

export type CreateProductInput = ProductUpsertInput;
export type AddIngredientInput = IngredientCreateInput;
export type PlaceOrderInput = OrderCreateInput;

export type WorkspaceDataStatus = 'loading' | 'ready' | 'error';

interface UiPreferences {
  selectedBusinessId: string;
  selectedBranchId: string;
  sidebarCollapsed: boolean;
  dateFilter: DateFilterState;
  readNotificationIds: string[];
}

interface FoodosContextValue {
  dataMode: 'demo' | 'supabase';
  dataStatus: WorkspaceDataStatus;
  dataError: string | null;
  mutationError: string | null;
  clearMutationError: () => void;
  refreshWorkspace: () => Promise<void>;
  kdsConnectionState: RealtimeConnectionState;
  lastRealtimeSyncAt: string | null;
  reconnectKdsRealtime: () => void;
  businesses: Business[];
  allBranches: Branch[];
  businessBranches: Branch[];
  selectedBusiness: Business;
  selectedBranchId: string;
  selectedBranch: Branch | null;
  activeBranchIds: string[];
  operationalBranch: Branch;
  dateFilter: DateFilterState;
  sidebarCollapsed: boolean;
  products: Product[];
  businessProducts: Product[];
  ingredients: Ingredient[];
  scopedIngredients: Ingredient[];
  stockAdjustments: StockAdjustment[];
  scopedStockAdjustments: StockAdjustment[];
  stockMovements: StockMovement[];
  scopedStockMovements: StockMovement[];
  recipes: Recipe[];
  businessRecipes: Recipe[];
  orders: Order[];
  scopedOrders: Order[];
  activities: ActivityEvent[];
  scopedActivities: ActivityEvent[];
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  readNotificationIds: string[];
  setSelectedBusinessId: (businessId: string) => void;
  setSelectedBranchId: (branchId: string) => void;
  setDateFilter: (filter: DateFilterState) => void;
  toggleSidebarCollapsed: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  createProduct: (input: CreateProductInput) => Promise<ServiceResult<Product>>;
  updateProduct: (
    productId: string,
    input: CreateProductInput,
  ) => Promise<ServiceResult<Product>>;
  toggleProductAvailability: (productId: string) => Promise<ServiceResult<Product>>;
  addIngredient: (input: AddIngredientInput) => Promise<ServiceResult<Ingredient>>;
  adjustIngredientStock: (params: {
    ingredientId: string;
    type: StockAdjustmentType;
    movementType?: StockMovementType;
    amount: number;
    reason: string;
  }) => Promise<
    ServiceResult<{ ingredient: Ingredient; adjustment: StockAdjustment }>
  >;
  upsertRecipe: (input: RecipeUpsertInput) => Promise<ServiceResult<Recipe>>;
  deleteRecipe: (recipeId: string) => Promise<ServiceResult<{ id: string }>>;
  setNegativeStockPolicy: (allowNegativeStock: boolean) => Promise<ServiceResult<Business>>;
  placeDemoOrder: (input: PlaceOrderInput) => Promise<ServiceResult<Order>>;
  updateOrderKitchenStatus: (
    orderId: string,
    status: KitchenStatus,
    reason?: string,
  ) => Promise<ServiceResult<Order>>;
  updateOrderItemKitchenStatus: (
    orderId: string,
    orderItemId: string,
    status: KitchenStatus,
  ) => Promise<ServiceResult<Order>>;
  cancelOrder: (orderId: string, reason: string) => Promise<ServiceResult<Order>>;
  refundOrder: (
    orderId: string,
    amount: number,
    reason: string,
  ) => Promise<ServiceResult<Order>>;
  settleOrderPayment: (
    orderId: string,
    paymentMethod: PaymentMethod,
    providerRef?: string,
  ) => Promise<ServiceResult<Order>>;
  updateOrderPaymentStatus: (
    orderId: string,
    status: PaymentStatus,
  ) => Promise<ServiceResult<Order>>;
  markAllNotificationsRead: () => void;
  resetDemoData: () => void;
}

const FoodosContext = createContext<FoodosContextValue | null>(null);

const FALLBACK_BUSINESS: Business = {
  id: 'unprovisioned',
  name: 'FOODOS Workspace',
  legalName: 'FOODOS Workspace',
  gstin: '',
  type: 'Cafe & Bakery',
};

const FALLBACK_BRANCH: Branch = {
  id: 'unprovisioned-branch',
  businessId: 'unprovisioned',
  name: 'Primary Outlet',
  code: 'MAIN',
  city: '',
  state: '',
  isPrimary: true,
};

export function FoodosProvider({ children }: { children: ReactNode }) {
  const { authMode, status: authStatus, profile } = useAuth();
  const {
    businesses: authorizedBusinesses,
    branches: authorizedAllBranches,
    getAuthorizedBranchesForBusiness,
  } = useAuthorization();

  const repos = useMemo(() => getWorkspaceRepositories(authMode), [authMode]);

  const initialDemoSnap = useMemo(
    () => (authMode === 'demo' ? demoRepository.loadSnapshot() : null),
    [authMode],
  );

  const [prefs, setPrefs] = useState<UiPreferences>(() => {
    const base = demoRepository.loadSnapshot();
    return {
      selectedBusinessId: base.selectedBusinessId,
      selectedBranchId: base.selectedBranchId,
      sidebarCollapsed: base.sidebarCollapsed,
      dateFilter: base.dateFilter,
      readNotificationIds: base.readNotificationIds,
    };
  });

  const [demoBusinesses, setDemoBusinesses] = useState<Business[]>(
    () => initialDemoSnap?.businesses ?? demoRepository.getBusinesses(),
  );
  const [products, setProducts] = useState<Product[]>(
    () => initialDemoSnap?.products ?? [],
  );
  const [ingredients, setIngredients] = useState<Ingredient[]>(
    () => initialDemoSnap?.ingredients ?? [],
  );
  const [stockAdjustments, setStockAdjustments] = useState<StockAdjustment[]>(
    () => initialDemoSnap?.stockAdjustments ?? [],
  );
  const [stockMovements, setStockMovements] = useState<StockMovement[]>(
    () => initialDemoSnap?.stockMovements ?? [],
  );
  const [recipes, setRecipes] = useState<Recipe[]>(
    () => initialDemoSnap?.recipes ?? [],
  );
  const [orders, setOrders] = useState<Order[]>(
    () => initialDemoSnap?.orders ?? [],
  );
  const [activities, setActivities] = useState<ActivityEvent[]>(
    () => initialDemoSnap?.activities ?? [],
  );

  const [manualLoading, setManualLoading] = useState(false);
  const [loadedScopeKey, setLoadedScopeKey] = useState<string | null>(() =>
    authMode === 'demo' ? 'demo-initial' : null,
  );
  const [dataError, setDataError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [kdsConnectionState, setKdsConnectionState] =
    useState<RealtimeConnectionState>(() =>
      authMode === 'demo' ? 'demo_sync' : 'connecting',
    );
  const [lastRealtimeSyncAt, setLastRealtimeSyncAt] = useState<string | null>(
    null,
  );
  const realtimeHandleRef = useRef<RealtimeSubscriptionHandle | null>(null);

  const actorName =
    authStatus === 'authenticated' && profile
      ? profile.fullName
      : 'Aarav Sharma';

  // Persist UI preferences in demo snapshot when in demo mode
  useEffect(() => {
    if (authMode !== 'demo') return;
    const current = demoRepository.loadSnapshot();
    demoRepository.saveSnapshot({
      ...current,
      selectedBusinessId: prefs.selectedBusinessId,
      selectedBranchId: prefs.selectedBranchId,
      sidebarCollapsed: prefs.sidebarCollapsed,
      dateFilter: prefs.dateFilter,
      readNotificationIds: prefs.readNotificationIds,
    });
  }, [authMode, prefs]);

  const businesses = useMemo(() => {
    if (authorizedBusinesses.length > 0) return authorizedBusinesses;
    return authMode === 'demo' ? demoBusinesses : [FALLBACK_BUSINESS];
  }, [authMode, authorizedBusinesses, demoBusinesses]);

  const allBranches = useMemo(() => {
    if (authorizedAllBranches.length > 0) return authorizedAllBranches;
    return authMode === 'demo' ? demoRepository.getBranches() : [FALLBACK_BRANCH];
  }, [authMode, authorizedAllBranches]);

  const selectedBusiness = useMemo(
    () =>
      businesses.find((b) => b.id === prefs.selectedBusinessId) ??
      businesses[0] ??
      FALLBACK_BUSINESS,
    [businesses, prefs.selectedBusinessId],
  );

  const businessBranches = useMemo(() => {
    const scoped = getAuthorizedBranchesForBusiness(selectedBusiness.id);
    if (scoped.length > 0) return scoped;
    const matched = allBranches.filter(
      (b) => b.businessId === selectedBusiness.id,
    );
    return matched.length > 0 ? matched : [FALLBACK_BRANCH];
  }, [allBranches, getAuthorizedBranchesForBusiness, selectedBusiness.id]);

  const selectedBranch = useMemo(() => {
    if (prefs.selectedBranchId === 'all' && businessBranches.length > 1) {
      return null;
    }
    return (
      businessBranches.find((b) => b.id === prefs.selectedBranchId) ??
      businessBranches[0] ??
      null
    );
  }, [businessBranches, prefs.selectedBranchId]);

  const activeBranchIds = useMemo(() => {
    if (prefs.selectedBranchId === 'all' && businessBranches.length > 1) {
      return businessBranches.map((b) => b.id);
    }
    return selectedBranch
      ? [selectedBranch.id]
      : businessBranches.map((b) => b.id);
  }, [businessBranches, prefs.selectedBranchId, selectedBranch]);

  const operationalBranch = useMemo(
    () =>
      selectedBranch ??
      businessBranches.find((b) => b.isPrimary) ??
      businessBranches[0] ??
      FALLBACK_BRANCH,
    [businessBranches, selectedBranch],
  );

  const scopeKey = `${authMode}:${selectedBusiness.id}:${activeBranchIds.join(',')}`;

  const fetchScopeData = useCallback(
    async (bizId: string, branchIds: string[]) => {
      const [prodRes, ingRes, adjRes, movRes, recRes, ordRes, actRes] =
        await Promise.all([
          repos.menu.listProducts(bizId, { pageSize: 200 }),
          repos.inventory.listIngredients(bizId, branchIds, { pageSize: 200 }),
          repos.inventory.listAdjustments(bizId, branchIds, 50),
          repos.inventory.listMovements(bizId, branchIds, { pageSize: 100 }),
          repos.inventory.listRecipes(bizId),
          repos.orders.listOrders(bizId, branchIds, { pageSize: 100 }),
          repos.activities.listActivities(bizId, branchIds, 30),
        ]);

      const firstErr =
        prodRes.error ||
        ingRes.error ||
        adjRes.error ||
        movRes.error ||
        recRes.error ||
        ordRes.error ||
        actRes.error;

      if (firstErr) {
        return { error: firstErr.message };
      }

      if (authMode === 'demo') {
        setDemoBusinesses(demoRepository.getBusinesses());
      }
      setProducts(prodRes.data?.items ?? []);
      setIngredients(ingRes.data?.items ?? []);
      setStockAdjustments(adjRes.data ?? []);
      setStockMovements(movRes.data?.items ?? []);
      setRecipes(recRes.data ?? []);
      setOrders(ordRes.data?.items ?? []);
      setActivities(actRes.data ?? []);
      setLastRealtimeSyncAt(new Date().toISOString());
      return { error: null };
    },
    [authMode, repos],
  );

  // Synchronize repository state when business, branch scope, or auth status changes
  useEffect(() => {
    if (
      authMode === 'supabase' &&
      (authStatus !== 'authenticated' ||
        selectedBusiness.id === FALLBACK_BUSINESS.id)
    ) {
      return;
    }

    let cancelled = false;
    const sync = async () => {
      const res = await fetchScopeData(selectedBusiness.id, activeBranchIds);
      if (cancelled) return;
      setLoadedScopeKey(scopeKey);
      setDataError(res.error);
    };
    void sync();

    return () => {
      cancelled = true;
    };
  }, [
    activeBranchIds,
    authMode,
    authStatus,
    fetchScopeData,
    scopeKey,
    selectedBusiness.id,
  ]);

  // Subscribe to authorized Realtime order/item/availability updates & cross-tab Demo sync
  useEffect(() => {
    if (
      authMode === 'supabase' &&
      (authStatus !== 'authenticated' ||
        selectedBusiness.id === FALLBACK_BUSINESS.id)
    ) {
      return;
    }

    let cancelled = false;
    const branchSnapshot = [...activeBranchIds];
    const targetBizId = selectedBusiness.id;

    const handle = subscribeToKdsUpdates({
      mode: authMode,
      businessId: targetBizId,
      branchIds: branchSnapshot,
      onStatusChange: (nextState) => {
        void Promise.resolve().then(() => {
          if (!cancelled) {
            setKdsConnectionState(nextState);
          }
        });
      },
      onOrderEvent: (orderId) => {
        void repos.orders.getOrderById(orderId).then((res) => {
          if (cancelled || res.error || !res.data) return;
          const hydratedOrder = res.data;
          setOrders((prev) =>
            mergeRealtimeOrderUpdate(
              prev,
              hydratedOrder,
              targetBizId,
              branchSnapshot,
            ),
          );
          setLastRealtimeSyncAt(new Date().toISOString());
        });
      },
      onSyncRequested: () => {
        void fetchScopeData(targetBizId, branchSnapshot).then((res) => {
          if (cancelled) return;
          if (!res.error) {
            setDataError(null);
            setLastRealtimeSyncAt(new Date().toISOString());
          }
        });
      },
    });

    realtimeHandleRef.current = handle;

    return () => {
      cancelled = true;
      handle.unsubscribe();
      if (realtimeHandleRef.current === handle) {
        realtimeHandleRef.current = null;
      }
    };
  }, [
    activeBranchIds,
    authMode,
    authStatus,
    fetchScopeData,
    repos,
    scopeKey,
    selectedBusiness.id,
  ]);

  const reconnectKdsRealtime = useCallback(() => {
    realtimeHandleRef.current?.reconnect();
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (
      authMode === 'supabase' &&
      (authStatus !== 'authenticated' ||
        selectedBusiness.id === FALLBACK_BUSINESS.id)
    ) {
      return;
    }
    setManualLoading(true);
    setDataError(null);
    const res = await fetchScopeData(selectedBusiness.id, activeBranchIds);
    setManualLoading(false);
    setLoadedScopeKey(scopeKey);
    if (res.error) {
      setDataError(res.error);
    }
  }, [
    activeBranchIds,
    authMode,
    authStatus,
    fetchScopeData,
    scopeKey,
    selectedBusiness.id,
  ]);

  const isLoadingScope =
    manualLoading ||
    (authMode === 'supabase' &&
      authStatus === 'authenticated' &&
      selectedBusiness.id !== FALLBACK_BUSINESS.id &&
      loadedScopeKey !== scopeKey &&
      !dataError);

  const dataStatus: WorkspaceDataStatus = dataError
    ? 'error'
    : isLoadingScope
      ? 'loading'
      : 'ready';

  const businessProducts = useMemo(
    () => products.filter((p) => p.businessId === selectedBusiness.id),
    [products, selectedBusiness.id],
  );

  const scopedIngredients = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return ingredients.filter((i) => branchSet.has(i.branchId));
  }, [activeBranchIds, ingredients]);

  const scopedStockAdjustments = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return stockAdjustments.filter((a) => branchSet.has(a.branchId));
  }, [activeBranchIds, stockAdjustments]);

  const scopedStockMovements = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return stockMovements
      .filter((m) => branchSet.has(m.branchId))
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
  }, [activeBranchIds, stockMovements]);

  const businessRecipes = useMemo(
    () => recipes.filter((r) => r.businessId === selectedBusiness.id),
    [recipes, selectedBusiness.id],
  );

  const scopedOrders = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return orders
      .filter((o) => branchSet.has(o.branchId))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }, [activeBranchIds, orders]);

  const scopedActivities = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return activities
      .filter((a) => branchSet.has(a.branchId))
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
  }, [activeBranchIds, activities]);

  const notifications = useMemo<NotificationItem[]>(() => {
    const list: NotificationItem[] = [];

    for (const ing of scopedIngredients) {
      const status = getIngredientStatus(ing);
      if (status === 'out_of_stock') {
        list.push({
          id: `notif-oos-${ing.id}`,
          title: `Out of stock: ${ing.name}`,
          description: `0 ${ing.unit} remaining (threshold ${formatQuantity(ing.reorderThreshold, ing.unit)})`,
          severity: 'danger',
          timestamp: ing.lastRestockedAt,
          linkTo: '/ingredients',
        });
      } else if (status === 'low_stock') {
        list.push({
          id: `notif-low-${ing.id}`,
          title: `Low stock: ${ing.name}`,
          description: `${formatQuantity(ing.quantity, ing.unit)} left (reorder at ${formatQuantity(ing.reorderThreshold, ing.unit)})`,
          severity: 'warning',
          timestamp: ing.lastRestockedAt,
          linkTo: '/ingredients',
        });
      }
    }

    for (const ord of scopedOrders) {
      if (ord.kitchenStatus === 'New' || ord.kitchenStatus === 'Ready') {
        list.push({
          id: `notif-ord-${ord.id}-${ord.kitchenStatus}`,
          title:
            ord.kitchenStatus === 'New'
              ? `New kitchen ticket ${ord.orderNumber}`
              : `Order ${ord.orderNumber} ready for pickup`,
          description: `${ord.channelLabel} · ${ord.items.length} item line${ord.items.length > 1 ? 's' : ''}`,
          severity: 'info',
          timestamp: ord.createdAt,
          linkTo: ord.kitchenStatus === 'New' ? '/kds' : '/orders',
        });
      }
    }

    return list.slice(0, 10);
  }, [scopedIngredients, scopedOrders]);

  const unreadNotificationCount = useMemo(() => {
    const readSet = new Set(prefs.readNotificationIds);
    return notifications.filter((n) => !readSet.has(n.id)).length;
  }, [notifications, prefs.readNotificationIds]);

  const setSelectedBusinessId = useCallback(
    (businessId: string) => {
      const targetBranches = allBranches.filter(
        (b) => b.businessId === businessId,
      );
      const primary =
        targetBranches.find((b) => b.isPrimary)?.id ??
        targetBranches[0]?.id ??
        'all';
      setPrefs((prev) => ({
        ...prev,
        selectedBusinessId: businessId,
        selectedBranchId: primary,
      }));
    },
    [allBranches],
  );

  const setSelectedBranchId = useCallback((branchId: string) => {
    setPrefs((prev) => ({ ...prev, selectedBranchId: branchId }));
  }, []);

  const setDateFilter = useCallback((dateFilter: DateFilterState) => {
    setPrefs((prev) => ({ ...prev, dateFilter }));
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setPrefs((prev) => ({ ...prev, sidebarCollapsed: !prev.sidebarCollapsed }));
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setPrefs((prev) => ({ ...prev, sidebarCollapsed: collapsed }));
  }, []);

  const clearMutationError = useCallback(() => {
    setMutationError(null);
  }, []);

  const createProduct = useCallback(
    async (input: CreateProductInput) => {
      setMutationError(null);
      const res = await repos.menu.createProduct(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        input,
      );
      if (res.error || !res.data) {
        setMutationError(res.error?.message ?? 'Failed to create product.');
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const updateProduct = useCallback(
    async (productId: string, input: CreateProductInput) => {
      setMutationError(null);
      const res = await repos.menu.updateProduct(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        productId,
        input,
      );
      if (res.error || !res.data) {
        setMutationError(res.error?.message ?? 'Failed to update product.');
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const toggleProductAvailability = useCallback(
    async (productId: string) => {
      setMutationError(null);
      const res = await repos.menu.toggleAvailability(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        productId,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const addIngredient = useCallback(
    async (input: AddIngredientInput) => {
      setMutationError(null);
      const res = await repos.inventory.addIngredient(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        input,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const adjustIngredientStock = useCallback(
    async (params: {
      ingredientId: string;
      type: StockAdjustmentType;
      movementType?: StockMovementType;
      amount: number;
      reason: string;
    }) => {
      setMutationError(null);
      const res = await repos.inventory.adjustStock(
        selectedBusiness.id,
        actorName,
        params,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const upsertRecipe = useCallback(
    async (input: RecipeUpsertInput) => {
      setMutationError(null);
      const res = await repos.inventory.upsertRecipe(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        input,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const deleteRecipe = useCallback(
    async (recipeId: string) => {
      setMutationError(null);
      const res = await repos.inventory.deleteRecipe(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        recipeId,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const setNegativeStockPolicy = useCallback(
    async (allowNegativeStock: boolean) => {
      setMutationError(null);
      const res = await repos.inventory.updateBusinessStockPolicy(
        selectedBusiness.id,
        allowNegativeStock,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [refreshWorkspace, repos, selectedBusiness.id],
  );

  const placeDemoOrder = useCallback(
    async (input: PlaceOrderInput) => {
      setMutationError(null);
      const res = await repos.orders.placeOrder(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        input,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, operationalBranch.id, refreshWorkspace, repos, selectedBusiness.id],
  );

  const updateOrderKitchenStatus = useCallback(
    async (orderId: string, status: KitchenStatus, reason?: string) => {
      setMutationError(null);
      const res = await repos.orders.updateKitchenStatus(
        orderId,
        status,
        actorName,
        reason,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos],
  );

  const updateOrderItemKitchenStatus = useCallback(
    async (orderId: string, orderItemId: string, status: KitchenStatus) => {
      setMutationError(null);
      const res = await repos.orders.updateOrderItemKitchenStatus(
        orderId,
        orderItemId,
        status,
        actorName,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos],
  );

  const cancelOrder = useCallback(
    async (orderId: string, reason: string) => {
      setMutationError(null);
      const res = await repos.orders.cancelOrder(orderId, actorName, reason);
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos],
  );

  const refundOrder = useCallback(
    async (orderId: string, amount: number, reason: string) => {
      setMutationError(null);
      const res = await repos.orders.refundOrder(actorName, {
        orderId,
        amount,
        reason,
      });
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos],
  );

  const settleOrderPayment = useCallback(
    async (
      orderId: string,
      paymentMethod: PaymentMethod,
      providerRef?: string,
    ) => {
      setMutationError(null);
      const res = await repos.orders.settlePayment(
        orderId,
        paymentMethod,
        actorName,
        providerRef,
      );
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos],
  );

  const updateOrderPaymentStatus = useCallback(
    async (orderId: string, status: PaymentStatus) => {
      setMutationError(null);
      const res = await repos.orders.updatePaymentStatus(orderId, status);
      if (res.error) {
        setMutationError(res.error.message);
        return res;
      }
      await refreshWorkspace();
      return res;
    },
    [refreshWorkspace, repos],
  );

  const markAllNotificationsRead = useCallback(() => {
    setPrefs((prev) => ({
      ...prev,
      readNotificationIds: Array.from(
        new Set([
          ...prev.readNotificationIds,
          ...notifications.map((n) => n.id),
        ]),
      ),
    }));
  }, [notifications]);

  const resetDemoData = useCallback(() => {
    if (authMode !== 'demo') return;
    const fresh = demoRepository.resetSnapshot();
    setPrefs({
      selectedBusinessId: fresh.selectedBusinessId,
      selectedBranchId: fresh.selectedBranchId,
      sidebarCollapsed: fresh.sidebarCollapsed,
      dateFilter: fresh.dateFilter,
      readNotificationIds: fresh.readNotificationIds,
    });
    setProducts(fresh.products);
    setIngredients(fresh.ingredients);
    setStockAdjustments(fresh.stockAdjustments);
    setStockMovements(fresh.stockMovements);
    setRecipes(fresh.recipes);
    setDemoBusinesses(fresh.businesses ?? demoRepository.getBusinesses());
    setOrders(fresh.orders);
    setActivities(fresh.activities);
    setDataError(null);
    setMutationError(null);
  }, [authMode]);

  const value: FoodosContextValue = {
    dataMode: authMode,
    dataStatus,
    dataError,
    mutationError,
    clearMutationError,
    refreshWorkspace,
    kdsConnectionState,
    lastRealtimeSyncAt,
    reconnectKdsRealtime,
    businesses,
    allBranches,
    businessBranches,
    selectedBusiness,
    selectedBranchId: prefs.selectedBranchId,
    selectedBranch,
    activeBranchIds,
    operationalBranch,
    dateFilter: prefs.dateFilter,
    sidebarCollapsed: prefs.sidebarCollapsed,
    products,
    businessProducts,
    ingredients,
    scopedIngredients,
    stockAdjustments,
    scopedStockAdjustments,
    stockMovements,
    scopedStockMovements,
    recipes,
    businessRecipes,
    orders,
    scopedOrders,
    activities,
    scopedActivities,
    notifications,
    unreadNotificationCount,
    readNotificationIds: prefs.readNotificationIds,
    setSelectedBusinessId,
    setSelectedBranchId,
    setDateFilter,
    toggleSidebarCollapsed,
    setSidebarCollapsed,
    createProduct,
    updateProduct,
    toggleProductAvailability,
    addIngredient,
    adjustIngredientStock,
    upsertRecipe,
    deleteRecipe,
    setNegativeStockPolicy,
    placeDemoOrder,
    updateOrderKitchenStatus,
    updateOrderItemKitchenStatus,
    cancelOrder,
    refundOrder,
    settleOrderPayment,
    updateOrderPaymentStatus,
    markAllNotificationsRead,
    resetDemoData,
  };

  return (
    <FoodosContext.Provider value={value}>{children}</FoodosContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFoodos(): FoodosContextValue {
  const ctx = useContext(FoodosContext);
  if (!ctx) {
    throw new Error('useFoodos must be used within a FoodosProvider');
  }
  return ctx;
}
