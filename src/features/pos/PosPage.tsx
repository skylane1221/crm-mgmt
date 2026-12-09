import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  CreditCard,
  Menu,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type {
  DiscountType,
  Order,
  OrderType,
  PaymentMethod,
  PosCartItem,
  Product,
} from '../../types/domain';
import {
  computeCartItemUnitTotal,
  computeCartTotals,
  formatINR,
  getTaxRate,
  TAX_CATEGORY_META,
} from '../../utils/format';
import { StandaloneNavDrawer } from '../../layouts/StandaloneNavDrawer';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ProductThumbnail } from '../../components/ui/ProductThumbnail';
import { ReceiptModal } from '../orders/ReceiptModal';
import { PosItemModal } from './PosItemModal';

const PAYMENT_OPTIONS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'demo', label: 'Demo' },
];

export function PosPage() {
  const {
    dataMode,
    selectedBusiness,
    businessBranches,
    operationalBranch,
    setSelectedBranchId,
    businessProducts,
    placeDemoOrder,
  } = useFoodos();
  const { hasPermission } = useAuthorization();
  const canViewKds = hasPermission(
    selectedBusiness.id,
    operationalBranch.id,
    'kds.read',
  );

  const [navOpen, setNavOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('All Items');
  const [search, setSearch] = useState('');
  const [orderType, setOrderType] = useState<OrderType>('Dine-In');
  const [tableOrRef, setTableOrRef] = useState('Table T-05');
  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    dataMode === 'supabase' ? 'upi' : 'demo',
  );
  const [paymentCollected, setPaymentCollected] = useState(true);
  const [discountType, setDiscountType] = useState<DiscountType>('none');
  const [discountInput, setDiscountInput] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    crypto.randomUUID(),
  );
  const [cart, setCart] = useState<PosCartItem[]>([]);
  const [modalProduct, setModalProduct] = useState<Product | null>(null);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of businessProducts) {
      counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    }
    return [
      { name: 'All Items', count: businessProducts.length },
      ...Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
    ];
  }, [businessProducts]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessProducts.filter((p) => {
      if (selectedCategory !== 'All Items' && p.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [businessProducts, search, selectedCategory]);

  const parsedDiscountValue = useMemo(() => {
    const num = Number(discountInput);
    if (!Number.isFinite(num) || num < 0) return 0;
    if (discountType === 'percent') return Math.min(100, num);
    return num;
  }, [discountInput, discountType]);

  const totals = useMemo(
    () =>
      computeCartTotals(cart, {
        type: discountType,
        value: parsedDiscountValue,
      }),
    [cart, discountType, parsedDiscountValue],
  );

  const rotateIdempotencyKey = () => {
    setIdempotencyKey(crypto.randomUUID());
  };

  const addItemToCart = (newItem: PosCartItem) => {
    setLastPlacedOrder(null);
    setCheckoutError(null);
    rotateIdempotencyKey();
    setCart((prev) => {
      const existingIdx = prev.findIndex((c) => c.cartKey === newItem.cartKey);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + newItem.quantity,
        };
        return next;
      }
      return [...prev, newItem];
    });
  };

  const handleProductCardClick = (product: Product) => {
    if (!product.available) return;
    if (product.variants.length > 0 || product.addons.length > 0) {
      setModalProduct(product);
      return;
    }

    addItemToCart({
      cartKey: `${product.id}::base::::`,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      station: product.station,
      basePrice: product.price,
      taxRate: getTaxRate(product.taxCategory),
      quantity: 1,
      variantDelta: 0,
      addons: [],
    });
  };

  const handleQuickAddDefault = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    if (!product.available) return;
    const defaultVariant = product.variants[0];
    addItemToCart({
      cartKey: `${product.id}::${defaultVariant?.id ?? 'base'}::::`,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      station: product.station,
      basePrice: product.price,
      taxRate: getTaxRate(product.taxCategory),
      quantity: 1,
      variantId: defaultVariant?.id,
      variantName: defaultVariant?.name,
      variantDelta: defaultVariant?.priceDelta ?? 0,
      addons: [],
    });
  };

  const updateCartQuantity = (cartKey: string, delta: number) => {
    setCheckoutError(null);
    rotateIdempotencyKey();
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartKey === cartKey
            ? { ...item, quantity: item.quantity + delta }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const removeCartItem = (cartKey: string) => {
    setCheckoutError(null);
    rotateIdempotencyKey();
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey));
  };

  const clearCart = () => {
    setCheckoutError(null);
    setCart([]);
    setDiscountType('none');
    setDiscountInput('');
    rotateIdempotencyKey();
  };

  const handleOrderTypeChange = (nextType: OrderType) => {
    setOrderType(nextType);
    rotateIdempotencyKey();
    if (nextType === 'Dine-In') setTableOrRef('Table T-05');
    else if (nextType === 'Takeaway') setTableOrRef('Counter Takeaway');
    else setTableOrRef('Direct Delivery');
  };

  const handlePlaceDemoOrder = async () => {
    if (cart.length === 0 || placingOrder) return;
    setCheckoutError(null);
    setPlacingOrder(true);
    const res = await placeDemoOrder({
      orderType,
      channelLabel: tableOrRef.trim() || orderType,
      tableOrRef: tableOrRef.trim() || undefined,
      customerName: customerName.trim() || 'Walk-in Guest',
      idempotencyKey,
      paymentMethod,
      paymentCollected,
      discountType,
      discountValue: parsedDiscountValue,
      items: cart,
    });
    setPlacingOrder(false);

    if (res.error || !res.data) {
      setCheckoutError(res.error?.message ?? 'Failed to place order.');
      return;
    }

    setLastPlacedOrder(res.data);
    setCart([]);
    setCustomerName('');
    setDiscountType('none');
    setDiscountInput('');
    rotateIdempotencyKey();
  };

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden flex flex-col bg-[var(--color-bg)] text-[var(--color-text)]">
      <StandaloneNavDrawer open={navOpen} onClose={() => setNavOpen(false)} />

      {/* POS Header Bar */}
      <header className="h-14 shrink-0 bg-[var(--color-surface)] border-b border-[var(--color-border)] px-3 sm:px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open navigation menu"
            className="h-8.5 w-8.5 rounded-[6px] border border-[var(--color-border)] inline-flex items-center justify-center hover:bg-[var(--color-surface-subtle)] cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link to="/">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Backoffice</span>
            </Button>
          </Link>

          <div className="hidden md:block pl-2 border-l border-[var(--color-border)]">
            <div className="text-xs font-semibold text-[var(--color-text)] leading-tight">
              FOODOS Point of Sale
            </div>
            <div className="text-[11px] text-[var(--color-text-muted)]">
              {selectedBusiness.name}
            </div>
          </div>
        </div>

        {/* Demo Disclaimer Badge */}
        <div className="hidden xl:flex items-center gap-1.5 rounded-[5px] border border-[var(--color-warning-border)] bg-[var(--color-warning-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-warning-text)]">
          Demo Checkout Flow · Simulated order capture only (no real payment processing)
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Active POS branch"
            value={operationalBranch.id}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="h-8.5 px-2.5 rounded-[6px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-xs font-medium"
          >
            {businessBranches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name} ({br.code})
              </option>
            ))}
          </select>

          {canViewKds && (
            <Link to="/kds">
              <Button variant="secondary" size="sm">
                <ChefHat className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">KDS</span>
              </Button>
            </Link>
          )}
        </div>
      </header>

      {/* Mobile/Tablet Demo Strip */}
      <div className="xl:hidden bg-[var(--color-warning-soft)] border-b border-[var(--color-warning-border)] px-3 py-1 text-[11px] text-center font-medium text-[var(--color-warning-text)]">
        Demonstration POS Flow — Orders sync locally to Orders &amp; KDS; no real payments processed.
      </div>

      {/* Main 3-Column Tablet-Friendly POS Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12">
        {/* LEFT COLUMN: Product Categories */}
        <aside className="md:col-span-2 lg:col-span-2 bg-[var(--color-surface)] border-b md:border-b-0 md:border-r border-[var(--color-border)] p-2 md:overflow-y-auto">
          <div className="hidden md:block px-2 mb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Categories
          </div>
          <div className="flex md:flex-col gap-1.5 overflow-x-auto pb-1 md:pb-0">
            {categories.map((cat) => {
              const active = selectedCategory === cat.name;
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => setSelectedCategory(cat.name)}
                  className={`shrink-0 md:w-full flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-[6px] text-xs font-medium text-left cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--color-primary)] text-white'
                      : 'bg-[var(--color-surface-subtle)] text-[var(--color-text)] border border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]'
                  }`}
                >
                  <span className="truncate">{cat.name}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-[4px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--color-surface)] text-[var(--color-text-muted)]'
                    }`}
                  >
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* MIDDLE COLUMN: Search + Product Grid */}
        <section className="md:col-span-6 lg:col-span-6 flex flex-col min-h-0 bg-[var(--color-bg)]">
          {/* Search & Order Channel Bar */}
          <div className="p-3 bg-[var(--color-surface)] border-b border-[var(--color-border)] space-y-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-[var(--color-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name or SKU..."
                aria-label="Search POS products"
                className="w-full h-9.5 pl-9 pr-3 rounded-[6px] border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[6px] border border-[var(--color-border)] p-0.5 bg-[var(--color-surface-subtle)]">
                {(['Dine-In', 'Takeaway', 'Delivery'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handleOrderTypeChange(type)}
                    className={`px-2.5 py-1 rounded-[4px] text-xs font-medium cursor-pointer transition-colors ${
                      orderType === type
                        ? 'bg-[var(--color-primary)] text-white'
                        : 'text-[var(--color-text-subtle)] hover:text-[var(--color-text)]'
                    }`}
                  >
                    {type}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={tableOrRef}
                onChange={(e) => setTableOrRef(e.target.value)}
                aria-label="Table or channel reference"
                placeholder="Table # or reference"
                className="flex-1 min-w-[120px] h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
              />
            </div>
          </div>

          {/* Product Tiles Grid */}
          <div className="flex-1 overflow-y-auto p-3">
            {filteredProducts.length === 0 ? (
              <div className="h-48 flex items-center justify-center text-xs text-[var(--color-text-muted)]">
                No products match your search in {selectedCategory}.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {filteredProducts.map((product) => {
                  const hasOptions =
                    product.variants.length > 0 || product.addons.length > 0;
                  return (
                    <div
                      key={product.id}
                      className={`rounded-[8px] border bg-[var(--color-surface)] p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                        product.available
                          ? 'border-[var(--color-border)] hover:border-[var(--color-primary)] shadow-[var(--shadow-xs)]'
                          : 'border-[var(--color-border)] opacity-55'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!product.available}
                        onClick={() => handleProductCardClick(product)}
                        className="flex items-start gap-2.5 text-left w-full cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ProductThumbnail
                          name={product.name}
                          imageUrl={product.imageUrl}
                          preset={product.imagePreset}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold text-[var(--color-text)] leading-snug line-clamp-2">
                            {product.name}
                          </div>
                          <div className="text-[11px] text-[var(--color-text-muted)] mt-0.5">
                            {product.sku} ·{' '}
                            {TAX_CATEGORY_META[product.taxCategory].shortLabel}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--color-border)]">
                        <div className="text-sm font-semibold text-[var(--color-text)] tabular-nums">
                          {formatINR(product.price)}
                        </div>

                        {!product.available ? (
                          <Badge tone="warning">Unavailable</Badge>
                        ) : hasOptions ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setModalProduct(product)}
                              className="h-7 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] hover:bg-[var(--color-surface-hover)] text-[11px] font-medium text-[var(--color-text)] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              Options
                            </button>
                            <button
                              type="button"
                              aria-label={`Quick add ${product.name}`}
                              onClick={(e) => handleQuickAddDefault(e, product)}
                              className="h-7 w-7 rounded-[5px] bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleProductCardClick(product)}
                            className="h-7 px-2.5 rounded-[5px] bg-[var(--color-primary-soft)] text-[var(--color-primary)] hover:bg-[var(--color-primary)] hover:text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Plus className="h-3 w-3" />
                            Add
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Order Cart */}
        <aside className="md:col-span-4 lg:col-span-4 bg-[var(--color-surface)] border-t md:border-t-0 md:border-l border-[var(--color-border)] flex flex-col min-h-0">
          {/* Cart Header */}
          <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-[var(--color-primary)]" />
              <div>
                <div className="text-xs font-semibold text-[var(--color-text)]">
                  Current Order ({totals.itemCount} item
                  {totals.itemCount === 1 ? '' : 's'})
                </div>
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  {orderType} · {tableOrRef || 'Walk-in'}
                </div>
              </div>
            </div>

            {cart.length > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={clearCart}
                className="text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Cart
              </Button>
            )}
          </div>

          {/* Guest input */}
          <div className="px-4 py-2 border-b border-[var(--color-border)] bg-[var(--color-surface-subtle)]">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Guest name (optional) · e.g. Rohan Verma"
              aria-label="Guest name"
              className="w-full h-8 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs"
            />
          </div>

          {checkoutError && (
            <div className="m-3 rounded-[6px] border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] p-3 text-xs text-[var(--color-danger)]">
              {checkoutError}
            </div>
          )}

          {/* Demo Confirmation Banner */}
          {lastPlacedOrder && (
            <div className="m-3 rounded-[6px] border border-[var(--color-success-border)] bg-[var(--color-success-soft)] p-3 text-xs space-y-2">
              <div className="flex items-start gap-2 text-[var(--color-success)] font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  Demo Order {lastPlacedOrder.orderNumber} sent to Kitchen!
                  <div className="text-[11px] font-normal text-[var(--color-text-subtle)] mt-0.5">
                    Demo flow only — no real payment was processed. Total:{' '}
                    {formatINR(lastPlacedOrder.totalAmount, true)}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pl-6">
                <button
                  type="button"
                  onClick={() => setReceiptOrder(lastPlacedOrder)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-primary)] hover:underline cursor-pointer"
                >
                  <Receipt className="h-3 w-3" />
                  View / Print Receipt
                </button>
                <Link
                  to="/kds"
                  className="text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                >
                  View in Kitchen Display →
                </Link>
                <Link
                  to="/orders"
                  className="text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                >
                  View in Orders →
                </Link>
              </div>
            </div>
          )}

          {/* Cart Items List */}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--color-border)] px-4">
            {cart.length === 0 ? (
              <div className="py-12 text-center space-y-1">
                <div className="text-xs font-medium text-[var(--color-text)]">
                  Order cart is empty
                </div>
                <div className="text-[11px] text-[var(--color-text-muted)]">
                  Tap any product card in the grid to add items and configure
                  variants.
                </div>
              </div>
            ) : (
              cart.map((item) => {
                const unitTotal = computeCartItemUnitTotal(item);
                const lineTotal = unitTotal * item.quantity;
                return (
                  <div key={item.cartKey} className="py-3 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--color-text)]">
                          {item.productName}
                        </div>
                        {item.variantName && (
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            Variant: {item.variantName}
                            {item.variantDelta > 0
                              ? ` (+${formatINR(item.variantDelta)})`
                              : ''}
                          </div>
                        )}
                        {item.addons.length > 0 && (
                          <div className="text-[11px] text-[var(--color-text-muted)]">
                            Add-ons:{' '}
                            {item.addons
                              .map((a) => `${a.name} (+${formatINR(a.price)})`)
                              .join(', ')}
                          </div>
                        )}
                        {item.specialInstructions && (
                          <div className="text-[11px] text-[var(--color-warning-text)] mt-0.5">
                            Note: {item.specialInstructions}
                          </div>
                        )}
                      </div>

                      <div className="font-semibold text-[var(--color-text)] tabular-nums shrink-0">
                        {formatINR(lineTotal, true)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.productName}`}
                          onClick={() => updateCartQuantity(item.cartKey, -1)}
                          className="h-7 w-7 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] hover:bg-[var(--color-surface-hover)] flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-7 text-center font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.productName}`}
                          onClick={() => updateCartQuantity(item.cartKey, 1)}
                          className="h-7 w-7 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface-subtle)] hover:bg-[var(--color-surface-hover)] flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeCartItem(item.cartKey)}
                        className="text-[11px] text-[var(--color-danger)] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Totals & Checkout Footer */}
          <div className="border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 space-y-3">
            {/* Payment Method & Settlement Timing */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[var(--color-text-muted)]">
                <span className="inline-flex items-center gap-1 font-medium">
                  <CreditCard className="h-3 w-3" />
                  Payment Method
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={paymentCollected}
                    onChange={(e) => {
                      setPaymentCollected(e.target.checked);
                      rotateIdempotencyKey();
                    }}
                    className="rounded border-[var(--color-border-strong)]"
                  />
                  <span>Collect now</span>
                </label>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {PAYMENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(opt.value);
                      rotateIdempotencyKey();
                    }}
                    className={`h-7 rounded-[5px] text-[11px] font-medium border cursor-pointer transition-colors ${
                      paymentMethod === opt.value
                        ? 'bg-[var(--color-primary-soft)] border-[var(--color-primary)] text-[var(--color-primary)]'
                        : 'bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-subtle)] hover:bg-[var(--color-surface-hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Discount Control */}
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Discount type"
                value={discountType}
                onChange={(e) => {
                  setDiscountType(e.target.value as DiscountType);
                  rotateIdempotencyKey();
                }}
                className="h-7.5 px-2 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-[11px]"
              >
                <option value="none">No Discount</option>
                <option value="flat">Discount ₹ Flat</option>
                <option value="percent">Discount %</option>
              </select>
              {discountType !== 'none' && (
                <input
                  type="number"
                  min={0}
                  max={discountType === 'percent' ? 100 : undefined}
                  step="0.5"
                  value={discountInput}
                  onChange={(e) => {
                    setDiscountInput(e.target.value);
                    rotateIdempotencyKey();
                  }}
                  placeholder={discountType === 'percent' ? 'e.g. 10%' : 'e.g. 50'}
                  aria-label="Discount value"
                  className="flex-1 h-7.5 px-2.5 rounded-[5px] border border-[var(--color-border-strong)] bg-[var(--color-surface)] text-xs tabular-nums"
                />
              )}
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-[var(--color-text-subtle)]">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium">
                  {formatINR(totals.subtotal, true)}
                </span>
              </div>
              {totals.discountAmount > 0 && (
                <div className="flex justify-between text-[var(--color-success)]">
                  <span>Discount</span>
                  <span className="tabular-nums font-medium">
                    −{formatINR(totals.discountAmount, true)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[var(--color-text-subtle)]">
                <span>Tax (GST by item slab)</span>
                <span className="tabular-nums font-medium">
                  {formatINR(totals.taxAmount, true)}
                </span>
              </div>
              <div className="pt-2 border-t border-[var(--color-border)] flex justify-between text-base font-semibold text-[var(--color-text)]">
                <span>Total</span>
                <span className="tabular-nums">
                  {formatINR(totals.totalAmount, true)}
                </span>
              </div>
            </div>

            <Button
              variant="primary"
              size="lg"
              disabled={cart.length === 0 || placingOrder}
              onClick={() => void handlePlaceDemoOrder()}
              className="w-full"
            >
              {placingOrder
                ? 'Submitting Order...'
                : dataMode === 'supabase'
                  ? `Place Order (${paymentMethod.toUpperCase()}) · ${formatINR(totals.totalAmount, true)}`
                  : `Place Demo Order · ${formatINR(totals.totalAmount, true)}`}
            </Button>
          </div>
        </aside>
      </div>

      {modalProduct && (
        <PosItemModal
          key={modalProduct.id}
          product={modalProduct}
          onClose={() => setModalProduct(null)}
          onAddToCart={addItemToCart}
        />
      )}

      <ReceiptModal
        order={receiptOrder}
        businessName={selectedBusiness.name}
        businessLegalName={selectedBusiness.legalName}
        gstin={selectedBusiness.gstin}
        branchLabel={`${operationalBranch.name} (${operationalBranch.code})`}
        isDemoMode={dataMode === 'demo'}
        onClose={() => setReceiptOrder(null)}
      />
    </div>
  );
}
