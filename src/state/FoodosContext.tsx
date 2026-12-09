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
import { DEFAULT_DASHBOARD_LAYOUT_AST } from '../services/dashboards/dashboardLayoutService';
import {
  evaluateBusinessEntitlement,
  SAAS_ENTITLEMENT_MATRIX,
  SAAS_PLAN_CATALOG,
} from '../services/billing/entitlementService';
import type {
  CustomerUpsertInput,
  DashboardLayoutSaveInput,
  DemoWebhookVerifyInput,
  GrnReceiveInput,
  IngredientCreateInput,
  LoyaltyAdjustInput,
  OrderCreateInput,
  ProductUpsertInput,
  PurchaseOrderCreateInput,
  RecipeUpsertInput,
  SubscriptionPlanChangeInput,
  SupplierUpsertInput,
  WalletTopUpInput,
} from '../services/repositories/interfaces/IWorkspaceRepositories';
import type { ServiceResult } from '../services/repositories/interfaces/types';
import type {
  ActivityEvent,
  Branch,
  Business,
  BusinessAnalyticsReport,
  Customer,
  DateFilterState,
  FeatureFlagKey,
  FeatureFlagRecord,
  GoodsReceivedNote,
  Ingredient,
  KitchenStatus,
  NotificationItem,
  Order,
  PaymentMethod,
  PaymentStatus,
  Product,
  PurchaseOrder,
  Recipe,
  ScheduledJobRun,
  StockAdjustment,
  StockAdjustmentType,
  StockMovement,
  StockMovementType,
  Supplier,
  WebhookEventRecord,
  WebhookProvider,
} from '../types/domain';
import type {
  DashboardLayoutScope,
  SavedDashboardLayout,
} from '../types/dashboard';
import type {
  BusinessBillingSummary,
  BusinessSubscription,
  CreditWallet,
  CreditWalletTransaction,
  EntitlementEvaluation,
  EntitlementKey,
  SaasInvoice,
} from '../types/billing';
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
  suppliers: Supplier[];
  businessSuppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  scopedPurchaseOrders: PurchaseOrder[];
  grns: GoodsReceivedNote[];
  scopedGrns: GoodsReceivedNote[];
  customers: Customer[];
  businessCustomers: Customer[];
  businessFeatureFlags: FeatureFlagRecord[];
  isFeatureEnabled: (flagKey: FeatureFlagKey) => boolean;
  billingSummary: BusinessBillingSummary | null;
  evaluateEntitlement: (featureKey: EntitlementKey) => EntitlementEvaluation;
  checkEntitlementServer: (
    featureKey: EntitlementKey,
  ) => Promise<ServiceResult<EntitlementEvaluation>>;
  dashboardLayouts: SavedDashboardLayout[];
  activeDashboardLayout: SavedDashboardLayout;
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
  upsertSupplier: (input: SupplierUpsertInput) => Promise<ServiceResult<Supplier>>;
  createPurchaseOrder: (
    input: PurchaseOrderCreateInput,
  ) => Promise<ServiceResult<PurchaseOrder>>;
  receivePurchaseOrderGrn: (
    input: GrnReceiveInput,
  ) => Promise<ServiceResult<GoodsReceivedNote>>;
  cancelPurchaseOrder: (
    purchaseOrderId: string,
  ) => Promise<ServiceResult<PurchaseOrder>>;
  upsertCustomer: (input: CustomerUpsertInput) => Promise<ServiceResult<Customer>>;
  adjustCustomerLoyalty: (
    input: LoyaltyAdjustInput,
  ) => Promise<ServiceResult<Customer>>;
  anonymizeCustomer: (
    customerId: string,
    reason?: string,
  ) => Promise<ServiceResult<{ id: string }>>;
  fetchAnalyticsReport: () => Promise<ServiceResult<BusinessAnalyticsReport>>;
  listWebhookEvents: (
    provider?: WebhookProvider | 'all',
  ) => Promise<ServiceResult<WebhookEventRecord[]>>;
  simulateWebhookDelivery: (
    input: DemoWebhookVerifyInput,
  ) => Promise<ServiceResult<WebhookEventRecord>>;
  retryWebhookEvent: (
    eventId: string,
  ) => Promise<ServiceResult<WebhookEventRecord>>;
  listJobRuns: () => Promise<ServiceResult<ScheduledJobRun[]>>;
  runOperationalDigest: (
    triggerType?: 'manual' | 'scheduled',
  ) => Promise<ServiceResult<ScheduledJobRun>>;
  setFeatureFlag: (
    flagKey: FeatureFlagKey,
    enabled: boolean,
  ) => Promise<ServiceResult<FeatureFlagRecord>>;
  getBackendHealthSummary: () => Promise<
    ServiceResult<{
      databaseHealthy: boolean;
      latencyMs: number;
      unreadNotifications: number;
    }>
  >;
  saveDashboardLayout: (
    input: DashboardLayoutSaveInput,
  ) => Promise<ServiceResult<SavedDashboardLayout>>;
  resetDashboardLayout: (
    scope: DashboardLayoutScope,
  ) => Promise<ServiceResult<{ reset: boolean }>>;
  changeSubscriptionPlan: (input: SubscriptionPlanChangeInput) => Promise<
    ServiceResult<{
      subscription: BusinessSubscription;
      invoice: SaasInvoice;
      wallet: CreditWallet | null;
    }>
  >;
  topUpBillingWallet: (input: WalletTopUpInput) => Promise<
    ServiceResult<{
      wallet: CreditWallet;
      transaction: CreditWalletTransaction;
    }>
  >;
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
    demoMembers,
    businessMemberships,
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
  const [suppliers, setSuppliers] = useState<Supplier[]>(
    () => initialDemoSnap?.suppliers ?? [],
  );
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(
    () => initialDemoSnap?.purchaseOrders ?? [],
  );
  const [grns, setGrns] = useState<GoodsReceivedNote[]>(
    () => initialDemoSnap?.grns ?? [],
  );
  const [customers, setCustomers] = useState<Customer[]>(
    () => initialDemoSnap?.customers ?? [],
  );
  const [featureFlags, setFeatureFlags] = useState<FeatureFlagRecord[]>(
    () => initialDemoSnap?.featureFlags ?? [],
  );
  const [persistentNotifications, setPersistentNotifications] = useState<
    NotificationItem[]
  >(() => initialDemoSnap?.persistentNotifications ?? []);
  const [dashboardLayouts, setDashboardLayouts] = useState<
    SavedDashboardLayout[]
  >(() => initialDemoSnap?.dashboardLayouts ?? []);
  const [billingSummary, setBillingSummary] =
    useState<BusinessBillingSummary | null>(() => {
      if (!initialDemoSnap) return null;
      const bizId = initialDemoSnap.selectedBusinessId;
      const sub =
        initialDemoSnap.subscriptions?.find((s) => s.businessId === bizId) ??
        null;
      if (!sub) return null;
      const wallet =
        initialDemoSnap.creditWallets?.find((w) => w.businessId === bizId) ??
        null;
      const walletTransactions = (
        initialDemoSnap.walletTransactions ?? []
      ).filter((tx) => tx.businessId === bizId);
      const invoices = (initialDemoSnap.saasInvoices ?? []).filter(
        (inv) => inv.businessId === bizId,
      );
      return {
        plans: SAAS_PLAN_CATALOG,
        entitlements: SAAS_ENTITLEMENT_MATRIX,
        subscription: sub,
        usage: {
          activeBranches: sub.billableBranches,
          allocatedSeats: sub.billableSeats,
        },
        wallet,
        walletTransactions,
        invoices,
        canManageBilling: true,
      };
    });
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

  const totalBusinessBranchCount = useMemo(
    () =>
      Math.max(
        1,
        allBranches.filter((b) => b.businessId === selectedBusiness.id).length,
      ),
    [allBranches, selectedBusiness.id],
  );

  const totalBusinessSeatCount = useMemo(() => {
    if (authMode === 'demo') {
      return Math.max(
        1,
        demoMembers.filter((m) => m.status !== 'suspended').length,
      );
    }
    const count = businessMemberships.filter(
      (m) => m.businessId === selectedBusiness.id && m.status !== 'suspended',
    ).length;
    return Math.max(1, count);
  }, [authMode, businessMemberships, demoMembers, selectedBusiness.id]);

  const scopeKey = `${authMode}:${selectedBusiness.id}:${activeBranchIds.join(',')}`;

  const fetchScopeData = useCallback(
    async (bizId: string, branchIds: string[]) => {
      const currentUid = profile?.id ?? 'demo-user-owner';
      const bizBranchCount = Math.max(
        1,
        allBranches.filter((b) => b.businessId === bizId).length,
      );
      const bizSeatCount =
        authMode === 'demo'
          ? Math.max(1, demoMembers.filter((m) => m.status !== 'suspended').length)
          : Math.max(
              1,
              businessMemberships.filter(
                (m) => m.businessId === bizId && m.status !== 'suspended',
              ).length,
            );
      const [
        prodRes,
        ingRes,
        adjRes,
        movRes,
        recRes,
        supRes,
        poRes,
        grnRes,
        custRes,
        flagRes,
        notifRes,
        dashRes,
        billRes,
        ordRes,
        actRes,
      ] = await Promise.all([
        repos.menu.listProducts(bizId, { pageSize: 200 }),
        repos.inventory.listIngredients(bizId, branchIds, { pageSize: 200 }),
        repos.inventory.listAdjustments(bizId, branchIds, 50),
        repos.inventory.listMovements(bizId, branchIds, { pageSize: 100 }),
        repos.inventory.listRecipes(bizId),
        repos.procurement.listSuppliers(bizId),
        repos.procurement.listPurchaseOrders(bizId, branchIds),
        repos.procurement.listGrns(bizId, branchIds),
        repos.crm.listCustomers(bizId),
        repos.ops.listFeatureFlags(bizId),
        repos.ops.listPersistentNotifications(bizId, branchIds),
        repos.dashboards.listLayouts(bizId, currentUid),
        repos.billing.getBillingSummary(bizId, bizBranchCount, bizSeatCount),
        repos.orders.listOrders(bizId, branchIds, { pageSize: 100 }),
        repos.activities.listActivities(bizId, branchIds, 30),
      ]);

      const firstErr =
        prodRes.error ||
        ingRes.error ||
        adjRes.error ||
        movRes.error ||
        recRes.error ||
        supRes.error ||
        poRes.error ||
        grnRes.error ||
        custRes.error ||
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
      setSuppliers(supRes.data ?? []);
      setPurchaseOrders(poRes.data ?? []);
      setGrns(grnRes.data ?? []);
      setCustomers(custRes.data ?? []);
      setFeatureFlags(flagRes.data ?? []);
      setPersistentNotifications(notifRes.data ?? []);
      setDashboardLayouts(dashRes.data ?? []);
      if (billRes.data) {
        setBillingSummary(billRes.data);
      }
      setOrders(ordRes.data?.items ?? []);
      setActivities(actRes.data ?? []);
      setLastRealtimeSyncAt(new Date().toISOString());
      return { error: null };
    },
    [allBranches, authMode, businessMemberships, demoMembers, profile?.id, repos],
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

  const businessSuppliers = useMemo(
    () => suppliers.filter((s) => s.businessId === selectedBusiness.id),
    [selectedBusiness.id, suppliers],
  );

  const scopedPurchaseOrders = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return purchaseOrders.filter(
      (po) => po.businessId === selectedBusiness.id && branchSet.has(po.branchId),
    );
  }, [activeBranchIds, purchaseOrders, selectedBusiness.id]);

  const scopedGrns = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return grns.filter(
      (g) => g.businessId === selectedBusiness.id && branchSet.has(g.branchId),
    );
  }, [activeBranchIds, grns, selectedBusiness.id]);

  const businessCustomers = useMemo(
    () => customers.filter((c) => c.businessId === selectedBusiness.id),
    [customers, selectedBusiness.id],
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

  const mergedNotifications = useMemo<NotificationItem[]>(() => {
    const merged = [...persistentNotifications, ...notifications];
    return merged.slice(0, 15);
  }, [notifications, persistentNotifications]);

  const unreadNotificationCount = useMemo(() => {
    const readSet = new Set(prefs.readNotificationIds);
    return mergedNotifications.filter((n) => !n.isRead && !readSet.has(n.id))
      .length;
  }, [mergedNotifications, prefs.readNotificationIds]);

  const businessFeatureFlags = useMemo(
    () => featureFlags.filter((f) => f.businessId === selectedBusiness.id),
    [featureFlags, selectedBusiness.id],
  );

  const isFeatureEnabled = useCallback(
    (flagKey: FeatureFlagKey) =>
      businessFeatureFlags.some((f) => f.key === flagKey && f.enabled),
    [businessFeatureFlags],
  );

  const evaluateEntitlement = useCallback(
    (featureKey: EntitlementKey): EntitlementEvaluation => {
      const sub: BusinessSubscription = billingSummary?.subscription ?? {
        id: 'fallback-sub',
        businessId: selectedBusiness.id,
        planCode: 'starter',
        planName: 'Starter',
        status: 'trialing',
        billingCycle: 'monthly',
        billableBranches: totalBusinessBranchCount,
        billableSeats: totalBusinessSeatCount,
        externalProvider: 'manual_sandbox',
        currentPeriodStart: '2026-12-01T00:00:00.000Z',
        currentPeriodEnd: '2026-12-15T00:00:00.000Z',
        cancelAtPeriodEnd: false,
        updatedAt: '2026-12-01T00:00:00.000Z',
      };
      return evaluateBusinessEntitlement({
        subscription: sub,
        plans: billingSummary?.plans ?? SAAS_PLAN_CATALOG,
        entitlements: billingSummary?.entitlements ?? SAAS_ENTITLEMENT_MATRIX,
        featureKey,
        activeBranches:
          billingSummary?.usage.activeBranches ?? totalBusinessBranchCount,
        allocatedSeats:
          billingSummary?.usage.allocatedSeats ?? totalBusinessSeatCount,
      });
    },
    [
      billingSummary,
      selectedBusiness.id,
      totalBusinessBranchCount,
      totalBusinessSeatCount,
    ],
  );

  const checkEntitlementServer = useCallback(
    (featureKey: EntitlementKey) =>
      repos.billing.checkEntitlement(
        selectedBusiness.id,
        featureKey,
        totalBusinessBranchCount,
        totalBusinessSeatCount,
      ),
    [
      repos,
      selectedBusiness.id,
      totalBusinessBranchCount,
      totalBusinessSeatCount,
    ],
  );

  const activeUserId = profile?.id ?? 'demo-user-owner';

  const scopedDashboardLayouts = useMemo(
    () =>
      dashboardLayouts.filter(
        (l) =>
          l.businessId === selectedBusiness.id &&
          (l.scope === 'business' || l.userId === activeUserId),
      ),
    [activeUserId, dashboardLayouts, selectedBusiness.id],
  );

  const activeDashboardLayout = useMemo<SavedDashboardLayout>(() => {
    const personal = scopedDashboardLayouts.find((l) => l.scope === 'user');
    if (personal) return personal;
    const shared = scopedDashboardLayouts.find((l) => l.scope === 'business');
    if (shared) return shared;
    return {
      id: 'default',
      businessId: selectedBusiness.id,
      scope: 'business',
      name: 'Executive Custom Workspace',
      schemaVersion: 1,
      layout: DEFAULT_DASHBOARD_LAYOUT_AST,
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
  }, [scopedDashboardLayouts, selectedBusiness.id]);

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

  const upsertSupplier = useCallback(
    async (input: SupplierUpsertInput) => {
      setMutationError(null);
      const res = await repos.procurement.upsertSupplier(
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

  const createPurchaseOrder = useCallback(
    async (input: PurchaseOrderCreateInput) => {
      setMutationError(null);
      const res = await repos.procurement.createPurchaseOrder(
        selectedBusiness.id,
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
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const receivePurchaseOrderGrn = useCallback(
    async (input: GrnReceiveInput) => {
      setMutationError(null);
      const res = await repos.procurement.receiveGrn(
        selectedBusiness.id,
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
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const cancelPurchaseOrder = useCallback(
    async (purchaseOrderId: string) => {
      setMutationError(null);
      const res = await repos.procurement.cancelPurchaseOrder(
        selectedBusiness.id,
        actorName,
        purchaseOrderId,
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

  const upsertCustomer = useCallback(
    async (input: CustomerUpsertInput) => {
      setMutationError(null);
      const res = await repos.crm.upsertCustomer(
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

  const adjustCustomerLoyalty = useCallback(
    async (input: LoyaltyAdjustInput) => {
      setMutationError(null);
      const res = await repos.crm.adjustLoyaltyPoints(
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

  const anonymizeCustomer = useCallback(
    async (customerId: string, reason?: string) => {
      setMutationError(null);
      const res = await repos.crm.anonymizeCustomer(
        selectedBusiness.id,
        operationalBranch.id,
        actorName,
        customerId,
        reason,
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

  const fetchAnalyticsReport = useCallback(() => {
    return repos.analytics.getAnalyticsReport({
      businessId: selectedBusiness.id,
      branchIds: activeBranchIds,
      branches: businessBranches,
      dateFilter: prefs.dateFilter,
    });
  }, [
    activeBranchIds,
    businessBranches,
    prefs.dateFilter,
    repos,
    selectedBusiness.id,
  ]);

  const listWebhookEvents = useCallback(
    (provider: WebhookProvider | 'all' = 'all') =>
      repos.ops.listWebhookEvents(selectedBusiness.id, provider),
    [repos, selectedBusiness.id],
  );

  const simulateWebhookDelivery = useCallback(
    async (input: DemoWebhookVerifyInput) => {
      const res = await repos.ops.verifyAndRecordWebhook(
        selectedBusiness.id,
        actorName,
        input,
      );
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const retryWebhookEvent = useCallback(
    async (eventId: string) => {
      const res = await repos.ops.retryWebhookEvent(
        selectedBusiness.id,
        actorName,
        eventId,
      );
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const listJobRuns = useCallback(
    () => repos.ops.listJobRuns(selectedBusiness.id),
    [repos, selectedBusiness.id],
  );

  const runOperationalDigest = useCallback(
    async (triggerType: 'manual' | 'scheduled' = 'manual') => {
      const res = await repos.ops.runOperationalDigest(
        selectedBusiness.id,
        actorName,
        triggerType,
      );
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const setFeatureFlag = useCallback(
    async (flagKey: FeatureFlagKey, enabled: boolean) => {
      const res = await repos.ops.setFeatureFlag(
        selectedBusiness.id,
        actorName,
        flagKey,
        enabled,
      );
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const getBackendHealthSummary = useCallback(
    () => repos.ops.getBackendHealthStatus(selectedBusiness.id),
    [repos, selectedBusiness.id],
  );

  const saveDashboardLayout = useCallback(
    async (input: DashboardLayoutSaveInput) => {
      const res = await repos.dashboards.saveLayout(
        selectedBusiness.id,
        activeUserId,
        actorName,
        input,
      );
      await refreshWorkspace();
      return res;
    },
    [activeUserId, actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const resetDashboardLayout = useCallback(
    async (scope: DashboardLayoutScope) => {
      const res = await repos.dashboards.resetLayout(
        selectedBusiness.id,
        activeUserId,
        scope,
      );
      await refreshWorkspace();
      return res;
    },
    [activeUserId, refreshWorkspace, repos, selectedBusiness.id],
  );

  const changeSubscriptionPlan = useCallback(
    async (input: SubscriptionPlanChangeInput) => {
      const res = await repos.billing.changePlan(
        selectedBusiness.id,
        actorName,
        totalBusinessBranchCount,
        totalBusinessSeatCount,
        input,
      );
      await refreshWorkspace();
      return res;
    },
    [
      actorName,
      refreshWorkspace,
      repos,
      selectedBusiness.id,
      totalBusinessBranchCount,
      totalBusinessSeatCount,
    ],
  );

  const topUpBillingWallet = useCallback(
    async (input: WalletTopUpInput) => {
      const res = await repos.billing.topUpWallet(
        selectedBusiness.id,
        actorName,
        input,
      );
      await refreshWorkspace();
      return res;
    },
    [actorName, refreshWorkspace, repos, selectedBusiness.id],
  );

  const markAllNotificationsRead = useCallback(() => {
    const persistentIds = persistentNotifications
      .filter((n) => !n.isRead)
      .map((n) => n.id);
    if (persistentIds.length > 0) {
      void repos.ops
        .markPersistentNotificationsRead(selectedBusiness.id, persistentIds)
        .then(() => {
          setPersistentNotifications((prev) =>
            prev.map((n) => ({ ...n, isRead: true })),
          );
        });
    }
    setPrefs((prev) => ({
      ...prev,
      readNotificationIds: Array.from(
        new Set([
          ...prev.readNotificationIds,
          ...mergedNotifications.map((n) => n.id),
        ]),
      ),
    }));
  }, [mergedNotifications, persistentNotifications, repos, selectedBusiness.id]);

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
    setSuppliers(fresh.suppliers ?? []);
    setPurchaseOrders(fresh.purchaseOrders ?? []);
    setGrns(fresh.grns ?? []);
    setCustomers(fresh.customers ?? []);
    setFeatureFlags(fresh.featureFlags ?? []);
    setPersistentNotifications(fresh.persistentNotifications ?? []);
    setDashboardLayouts(fresh.dashboardLayouts ?? []);
    const resetBiz = fresh.selectedBusinessId;
    const resetSub =
      fresh.subscriptions?.find((s) => s.businessId === resetBiz) ?? null;
    setBillingSummary(
      resetSub
        ? {
            plans: SAAS_PLAN_CATALOG,
            entitlements: SAAS_ENTITLEMENT_MATRIX,
            subscription: resetSub,
            usage: {
              activeBranches: resetSub.billableBranches,
              allocatedSeats: resetSub.billableSeats,
            },
            wallet:
              fresh.creditWallets?.find((w) => w.businessId === resetBiz) ?? null,
            walletTransactions: (fresh.walletTransactions ?? []).filter(
              (tx) => tx.businessId === resetBiz,
            ),
            invoices: (fresh.saasInvoices ?? []).filter(
              (inv) => inv.businessId === resetBiz,
            ),
            canManageBilling: true,
          }
        : null,
    );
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
    suppliers,
    businessSuppliers,
    purchaseOrders,
    scopedPurchaseOrders,
    grns,
    scopedGrns,
    customers,
    businessCustomers,
    businessFeatureFlags,
    isFeatureEnabled,
    billingSummary,
    evaluateEntitlement,
    checkEntitlementServer,
    dashboardLayouts: scopedDashboardLayouts,
    activeDashboardLayout,
    orders,
    scopedOrders,
    activities,
    scopedActivities,
    notifications: mergedNotifications,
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
    upsertSupplier,
    createPurchaseOrder,
    receivePurchaseOrderGrn,
    cancelPurchaseOrder,
    upsertCustomer,
    adjustCustomerLoyalty,
    anonymizeCustomer,
    fetchAnalyticsReport,
    listWebhookEvents,
    simulateWebhookDelivery,
    retryWebhookEvent,
    listJobRuns,
    runOperationalDigest,
    setFeatureFlag,
    getBackendHealthSummary,
    saveDashboardLayout,
    resetDashboardLayout,
    changeSubscriptionPlan,
    topUpBillingWallet,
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
