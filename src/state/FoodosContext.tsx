import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  demoRepository,
  type PersistedDemoSnapshot,
} from '../services/demoRepository';
import { useAuthorization } from './AuthorizationContext';
import type {
  ActivityEvent,
  Branch,
  Business,
  DateFilterState,
  Ingredient,
  IngredientCategory,
  KitchenStatus,
  NotificationItem,
  Order,
  OrderType,
  PaymentStatus,
  PosCartItem,
  Product,
  StockAdjustment,
  StockAdjustmentType,
  StockUnit,
} from '../types/domain';
import {
  computeCartTotals,
  formatQuantity,
  getIngredientStatus,
  getTaxRate,
} from '../utils/format';

export interface CreateProductInput {
  name: string;
  description: string;
  category: string;
  sku: string;
  price: number;
  costPrice: number;
  taxCategory: Product['taxCategory'];
  available: boolean;
  station: Product['station'];
  imageUrl?: string;
  imagePreset: Product['imagePreset'];
  variants: Product['variants'];
  addons: Product['addons'];
}

export interface AddIngredientInput {
  name: string;
  sku: string;
  category: IngredientCategory;
  quantity: number;
  unit: StockUnit;
  reorderThreshold: number;
  unitCost: number;
  branchId?: string;
}

export interface PlaceOrderInput {
  orderType: OrderType;
  channelLabel: string;
  tableOrRef?: string;
  customerName?: string;
  items: PosCartItem[];
}

interface FoodosContextValue {
  businesses: Business[];
  allBranches: Branch[];
  businessBranches: Branch[];
  selectedBusiness: Business;
  selectedBranchId: string; // concrete branchId or 'all'
  selectedBranch: Branch | null; // null when 'all'
  activeBranchIds: string[]; // scoped branch IDs for current business + branch filter
  operationalBranch: Branch; // concrete branch for POS / Adding Ingredient
  dateFilter: DateFilterState;
  sidebarCollapsed: boolean;
  products: Product[];
  businessProducts: Product[];
  ingredients: Ingredient[];
  scopedIngredients: Ingredient[];
  stockAdjustments: StockAdjustment[];
  scopedStockAdjustments: StockAdjustment[];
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
  createProduct: (input: CreateProductInput) => Product;
  updateProduct: (productId: string, input: CreateProductInput) => void;
  toggleProductAvailability: (productId: string) => void;
  addIngredient: (input: AddIngredientInput) => Ingredient;
  adjustIngredientStock: (params: {
    ingredientId: string;
    type: StockAdjustmentType;
    amount: number;
    reason: string;
  }) => void;
  placeDemoOrder: (input: PlaceOrderInput) => Order;
  updateOrderKitchenStatus: (orderId: string, status: KitchenStatus) => void;
  updateOrderPaymentStatus: (orderId: string, status: PaymentStatus) => void;
  markAllNotificationsRead: () => void;
  resetDemoData: () => void;
}

const FoodosContext = createContext<FoodosContextValue | null>(null);

export function FoodosProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<PersistedDemoSnapshot>(() =>
    demoRepository.loadSnapshot(),
  );
  const {
    businesses: authorizedBusinesses,
    branches: authorizedAllBranches,
    getAuthorizedBranchesForBusiness,
  } = useAuthorization();

  const businesses = useMemo(
    () =>
      authorizedBusinesses.length > 0
        ? authorizedBusinesses
        : demoRepository.getBusinesses(),
    [authorizedBusinesses],
  );
  const allBranches = useMemo(
    () =>
      authorizedAllBranches.length > 0
        ? authorizedAllBranches
        : demoRepository.getBranches(),
    [authorizedAllBranches],
  );

  useEffect(() => {
    demoRepository.saveSnapshot(snapshot);
  }, [snapshot]);

  const selectedBusiness = useMemo(
    () =>
      businesses.find((b) => b.id === snapshot.selectedBusinessId) ??
      businesses[0],
    [businesses, snapshot.selectedBusinessId],
  );

  const businessBranches = useMemo(() => {
    const scoped = getAuthorizedBranchesForBusiness(selectedBusiness.id);
    if (scoped.length > 0) return scoped;
    return allBranches.filter((b) => b.businessId === selectedBusiness.id);
  }, [allBranches, getAuthorizedBranchesForBusiness, selectedBusiness.id]);

  const selectedBranch = useMemo(() => {
    if (snapshot.selectedBranchId === 'all' && businessBranches.length > 1) {
      return null;
    }
    return (
      businessBranches.find((b) => b.id === snapshot.selectedBranchId) ??
      businessBranches[0] ??
      null
    );
  }, [businessBranches, snapshot.selectedBranchId]);

  const activeBranchIds = useMemo(() => {
    if (snapshot.selectedBranchId === 'all' && businessBranches.length > 1) {
      return businessBranches.map((b) => b.id);
    }
    return selectedBranch ? [selectedBranch.id] : businessBranches.map((b) => b.id);
  }, [businessBranches, selectedBranch, snapshot.selectedBranchId]);

  const operationalBranch = useMemo(
    () =>
      selectedBranch ??
      businessBranches.find((b) => b.isPrimary) ??
      businessBranches[0],
    [businessBranches, selectedBranch],
  );

  const businessProducts = useMemo(
    () => snapshot.products.filter((p) => p.businessId === selectedBusiness.id),
    [snapshot.products, selectedBusiness.id],
  );

  const scopedIngredients = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return snapshot.ingredients.filter((i) => branchSet.has(i.branchId));
  }, [snapshot.ingredients, activeBranchIds]);

  const scopedStockAdjustments = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return snapshot.stockAdjustments.filter((a) => branchSet.has(a.branchId));
  }, [snapshot.stockAdjustments, activeBranchIds]);

  const scopedOrders = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return snapshot.orders
      .filter((o) => branchSet.has(o.branchId))
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }, [snapshot.orders, activeBranchIds]);

  const scopedActivities = useMemo(() => {
    const branchSet = new Set(activeBranchIds);
    return snapshot.activities
      .filter((a) => branchSet.has(a.branchId))
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
  }, [snapshot.activities, activeBranchIds]);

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
    const readSet = new Set(snapshot.readNotificationIds);
    return notifications.filter((n) => !readSet.has(n.id)).length;
  }, [notifications, snapshot.readNotificationIds]);

  const setSelectedBusinessId = useCallback(
    (businessId: string) => {
      const targetBranches = allBranches.filter((b) => b.businessId === businessId);
      const primary =
        targetBranches.find((b) => b.isPrimary)?.id ?? targetBranches[0]?.id ?? 'all';
      setSnapshot((prev) => ({
        ...prev,
        selectedBusinessId: businessId,
        selectedBranchId: primary,
      }));
    },
    [allBranches],
  );

  const setSelectedBranchId = useCallback((branchId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      selectedBranchId: branchId,
    }));
  }, []);

  const setDateFilter = useCallback((dateFilter: DateFilterState) => {
    setSnapshot((prev) => ({
      ...prev,
      dateFilter,
    }));
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSnapshot((prev) => ({
      ...prev,
      sidebarCollapsed: !prev.sidebarCollapsed,
    }));
  }, []);

  const setSidebarCollapsed = useCallback((collapsed: boolean) => {
    setSnapshot((prev) => ({
      ...prev,
      sidebarCollapsed: collapsed,
    }));
  }, []);

  const createProduct = useCallback(
    (input: CreateProductInput): Product => {
      const now = new Date().toISOString();
      const newProduct: Product = {
        ...input,
        id: `prod-${Date.now()}`,
        businessId: selectedBusiness.id,
        updatedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: selectedBusiness.id,
        branchId: operationalBranch.id,
        timestamp: now,
        category: 'menu',
        title: `Menu item added: ${newProduct.name}`,
        detail: `${newProduct.category} · SKU ${newProduct.sku} · ₹${newProduct.price}`,
        actor: 'Aarav Sharma',
      };

      setSnapshot((prev) => ({
        ...prev,
        products: [newProduct, ...prev.products],
        activities: [activity, ...prev.activities],
      }));

      return newProduct;
    },
    [operationalBranch.id, selectedBusiness.id],
  );

  const updateProduct = useCallback(
    (productId: string, input: CreateProductInput) => {
      const now = new Date().toISOString();
      setSnapshot((prev) => {
        const existing = prev.products.find((p) => p.id === productId);
        if (!existing) return prev;

        const updated: Product = {
          ...existing,
          ...input,
          updatedAt: now,
        };

        const activity: ActivityEvent = {
          id: `act-${Date.now()}`,
          businessId: existing.businessId,
          branchId: operationalBranch.id,
          timestamp: now,
          category: 'menu',
          title: `Menu item updated: ${updated.name}`,
          detail: `₹${updated.price} · ${updated.available ? 'Available' : 'Unavailable'}`,
          actor: 'Aarav Sharma',
        };

        return {
          ...prev,
          products: prev.products.map((p) => (p.id === productId ? updated : p)),
          activities: [activity, ...prev.activities],
        };
      });
    },
    [operationalBranch.id],
  );

  const toggleProductAvailability = useCallback(
    (productId: string) => {
      const now = new Date().toISOString();
      setSnapshot((prev) => {
        const existing = prev.products.find((p) => p.id === productId);
        if (!existing) return prev;
        const nextAvailable = !existing.available;

        const activity: ActivityEvent = {
          id: `act-${Date.now()}`,
          businessId: existing.businessId,
          branchId: operationalBranch.id,
          timestamp: now,
          category: 'menu',
          title: `${existing.name} marked ${nextAvailable ? 'Available' : 'Unavailable'}`,
          detail: `Catalog SKU ${existing.sku}`,
          actor: 'Aarav Sharma',
        };

        return {
          ...prev,
          products: prev.products.map((p) =>
            p.id === productId
              ? { ...p, available: nextAvailable, updatedAt: now }
              : p,
          ),
          activities: [activity, ...prev.activities],
        };
      });
    },
    [operationalBranch.id],
  );

  const addIngredient = useCallback(
    (input: AddIngredientInput): Ingredient => {
      const now = new Date().toISOString();
      const targetBranchId = input.branchId ?? operationalBranch.id;
      const newIngredient: Ingredient = {
        id: `ing-${Date.now()}`,
        branchId: targetBranchId,
        name: input.name,
        sku: input.sku,
        category: input.category,
        quantity: Math.max(0, input.quantity),
        unit: input.unit,
        reorderThreshold: Math.max(0, input.reorderThreshold),
        unitCost: Math.max(0, input.unitCost),
        lastRestockedAt: now,
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: selectedBusiness.id,
        branchId: targetBranchId,
        timestamp: now,
        category: 'inventory',
        title: `Ingredient added: ${newIngredient.name}`,
        detail: `Initial stock ${formatQuantity(newIngredient.quantity, newIngredient.unit)}`,
        actor: 'Aarav Sharma',
      };

      setSnapshot((prev) => ({
        ...prev,
        ingredients: [newIngredient, ...prev.ingredients],
        activities: [activity, ...prev.activities],
      }));

      return newIngredient;
    },
    [operationalBranch.id, selectedBusiness.id],
  );

  const adjustIngredientStock = useCallback(
    (params: {
      ingredientId: string;
      type: StockAdjustmentType;
      amount: number;
      reason: string;
    }) => {
      const now = new Date().toISOString();
      setSnapshot((prev) => {
        const target = prev.ingredients.find((i) => i.id === params.ingredientId);
        if (!target) return prev;

        const cleanAmount = Math.max(0, params.amount);
        let newQty = target.quantity;
        if (params.type === 'add') newQty = target.quantity + cleanAmount;
        if (params.type === 'deduct') newQty = Math.max(0, target.quantity - cleanAmount);
        if (params.type === 'set') newQty = cleanAmount;

        newQty = Math.round(newQty * 100) / 100;
        const deltaQty = Math.round((newQty - target.quantity) * 100) / 100;

        const adj: StockAdjustment = {
          id: `adj-${Date.now()}`,
          branchId: target.branchId,
          ingredientId: target.id,
          ingredientName: target.name,
          type: params.type,
          previousQty: target.quantity,
          deltaQty,
          newQty,
          unit: target.unit,
          reason: params.reason.trim() || 'Manual stock adjustment',
          actor: 'Aarav Sharma',
          timestamp: now,
        };

        const activity: ActivityEvent = {
          id: `act-${Date.now()}`,
          businessId: selectedBusiness.id,
          branchId: target.branchId,
          timestamp: now,
          category: 'inventory',
          title: `Stock adjusted: ${target.name}`,
          detail: `${formatQuantity(target.quantity, target.unit)} → ${formatQuantity(newQty, target.unit)} (${adj.reason})`,
          actor: 'Aarav Sharma',
        };

        return {
          ...prev,
          ingredients: prev.ingredients.map((i) =>
            i.id === target.id
              ? {
                  ...i,
                  quantity: newQty,
                  lastRestockedAt:
                    newQty > target.quantity ? now : i.lastRestockedAt,
                }
              : i,
          ),
          stockAdjustments: [adj, ...prev.stockAdjustments],
          activities: [activity, ...prev.activities],
        };
      });
    },
    [selectedBusiness.id],
  );

  const placeDemoOrder = useCallback(
    (input: PlaceOrderInput): Order => {
      const now = new Date().toISOString();
      const totals = computeCartTotals(input.items);

      const numericIds = snapshot.orders
        .map((o) => Number(o.orderNumber.replace(/\D/g, '')))
        .filter((n) => Number.isFinite(n));
      const nextNum = (numericIds.length ? Math.max(...numericIds) : 2048) + 1;
      const orderNumber = `ORD-${nextNum}`;

      const createdOrder: Order = {
        id: `ord-${Date.now()}`,
        orderNumber,
        businessId: selectedBusiness.id,
        branchId: operationalBranch.id,
        createdAt: now,
        orderType: input.orderType,
        channelLabel: input.channelLabel,
        tableOrRef: input.tableOrRef,
        customerName: input.customerName || 'Walk-in Guest',
        items: input.items.map((item, index) => ({
          id: `oi-${Date.now()}-${index}`,
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          station: item.station,
          quantity: item.quantity,
          unitPrice: item.basePrice,
          taxRate: item.taxRate ?? getTaxRate('GST_5'),
          variantName: item.variantName,
          variantDelta: item.variantDelta,
          addons: item.addons.map((a) => ({ name: a.name, price: a.price })),
          specialInstructions: item.specialInstructions,
        })),
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        discountAmount: 0,
        totalAmount: totals.totalAmount,
        paymentStatus: 'Paid',
        kitchenStatus: 'New',
      };

      const activity: ActivityEvent = {
        id: `act-${Date.now()}`,
        businessId: selectedBusiness.id,
        branchId: operationalBranch.id,
        timestamp: now,
        category: 'order',
        title: `Demo POS order ${orderNumber} placed`,
        detail: `${input.channelLabel} · ${totals.itemCount} item${totals.itemCount === 1 ? '' : 's'} · ₹${Math.round(totals.totalAmount)}`,
        actor: 'POS Demo Terminal',
      };

      setSnapshot((prev) => ({
        ...prev,
        orders: [createdOrder, ...prev.orders],
        activities: [activity, ...prev.activities],
      }));

      return createdOrder;
    },
    [operationalBranch.id, selectedBusiness.id, snapshot.orders],
  );

  const updateOrderKitchenStatus = useCallback(
    (orderId: string, status: KitchenStatus) => {
      const now = new Date().toISOString();
      setSnapshot((prev) => {
        const existing = prev.orders.find((o) => o.id === orderId);
        if (!existing || existing.kitchenStatus === status) return prev;

        const nextPayment: PaymentStatus =
          status === 'Cancelled' && existing.paymentStatus === 'Paid'
            ? 'Refunded'
            : existing.paymentStatus;

        const activity: ActivityEvent = {
          id: `act-${Date.now()}`,
          businessId: existing.businessId,
          branchId: existing.branchId,
          timestamp: now,
          category: 'kitchen',
          title: `Order ${existing.orderNumber} moved to ${status}`,
          detail: `${existing.channelLabel} · Previous status: ${existing.kitchenStatus}`,
          actor: 'Kitchen / Ops Console',
        };

        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === orderId
              ? { ...o, kitchenStatus: status, paymentStatus: nextPayment }
              : o,
          ),
          activities: [activity, ...prev.activities],
        };
      });
    },
    [],
  );

  const updateOrderPaymentStatus = useCallback(
    (orderId: string, status: PaymentStatus) => {
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId ? { ...o, paymentStatus: status } : o,
        ),
      }));
    },
    [],
  );

  const markAllNotificationsRead = useCallback(() => {
    setSnapshot((prev) => ({
      ...prev,
      readNotificationIds: Array.from(
        new Set([...prev.readNotificationIds, ...notifications.map((n) => n.id)]),
      ),
    }));
  }, [notifications]);

  const resetDemoData = useCallback(() => {
    const fresh = demoRepository.resetSnapshot();
    setSnapshot(fresh);
  }, []);

  const value: FoodosContextValue = {
    businesses,
    allBranches,
    businessBranches,
    selectedBusiness,
    selectedBranchId: snapshot.selectedBranchId,
    selectedBranch,
    activeBranchIds,
    operationalBranch,
    dateFilter: snapshot.dateFilter,
    sidebarCollapsed: snapshot.sidebarCollapsed,
    products: snapshot.products,
    businessProducts,
    ingredients: snapshot.ingredients,
    scopedIngredients,
    stockAdjustments: snapshot.stockAdjustments,
    scopedStockAdjustments,
    orders: snapshot.orders,
    scopedOrders,
    activities: snapshot.activities,
    scopedActivities,
    notifications,
    unreadNotificationCount,
    readNotificationIds: snapshot.readNotificationIds,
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
    placeDemoOrder,
    updateOrderKitchenStatus,
    updateOrderPaymentStatus,
    markAllNotificationsRead,
    resetDemoData,
  };

  return <FoodosContext.Provider value={value}>{children}</FoodosContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFoodos(): FoodosContextValue {
  const ctx = useContext(FoodosContext);
  if (!ctx) {
    throw new Error('useFoodos must be used within a FoodosProvider');
  }
  return ctx;
}
