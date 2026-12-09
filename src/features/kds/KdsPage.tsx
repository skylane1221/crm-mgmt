import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  Flame,
  History,
  Menu,
  Radio,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { useFoodos } from '../../state/FoodosContext';
import { useAuthorization } from '../../state/AuthorizationContext';
import type { KitchenStation, KitchenStatus, Order } from '../../types/domain';
import type { RealtimeConnectionState } from '../../services/realtime/kdsRealtimeService';
import { formatElapsedTimer, formatTimeShort } from '../../utils/format';
import { StandaloneNavDrawer } from '../../layouts/StandaloneNavDrawer';

const STATIONS: ('All Stations' | KitchenStation)[] = [
  'All Stations',
  'Hot Bar',
  'Cold Bar',
  'Grill & Bakery',
  'Pizza Oven',
];

const ACTIVE_COLUMNS: {
  status: Extract<KitchenStatus, 'New' | 'Preparing' | 'Ready'>;
  title: string;
  accentColor: string;
}[] = [
  { status: 'New', title: 'New Orders', accentColor: '#6CA8D6' },
  { status: 'Preparing', title: 'Preparing', accentColor: '#E5B34E' },
  { status: 'Ready', title: 'Ready for Pickup', accentColor: '#4FA374' },
];

function getNextItemStatus(current: KitchenStatus): {
  next: KitchenStatus;
  label: string;
  bg: string;
  fg: string;
} {
  switch (current) {
    case 'New':
      return {
        next: 'Preparing',
        label: 'New',
        bg: 'rgba(108, 168, 214, 0.2)',
        fg: '#96CCF4',
      };
    case 'Preparing':
      return {
        next: 'Ready',
        label: 'Preparing',
        bg: 'rgba(229, 179, 78, 0.2)',
        fg: '#F7CD72',
      };
    case 'Ready':
      return {
        next: 'Completed',
        label: 'Ready',
        bg: 'rgba(79, 163, 116, 0.22)',
        fg: '#8AD9AC',
      };
    case 'Completed':
      return {
        next: 'Preparing',
        label: 'Plated',
        bg: 'rgba(49, 91, 69, 0.45)',
        fg: '#C7EBD6',
      };
    case 'Cancelled':
      return {
        next: 'Cancelled',
        label: 'Cancelled',
        bg: 'rgba(224, 99, 88, 0.2)',
        fg: '#FF968E',
      };
  }
}

function orderMatchesStation(
  ord: Order,
  stationFilter: 'All Stations' | KitchenStation,
): boolean {
  if (stationFilter === 'All Stations') return true;
  return ord.items.some((i) => i.station === stationFilter);
}

function getRealtimeBadgeMeta(state: RealtimeConnectionState): {
  label: string;
  bg: string;
  fg: string;
} {
  switch (state) {
    case 'live':
      return {
        label: 'Live Realtime',
        bg: 'rgba(79, 163, 116, 0.2)',
        fg: '#8AD9AC',
      };
    case 'demo_sync':
      return {
        label: 'Multi-Tab Sync (Demo)',
        bg: 'rgba(79, 163, 116, 0.16)',
        fg: '#8AD9AC',
      };
    case 'connecting':
    case 'reconnecting':
      return {
        label: state === 'reconnecting' ? 'Reconnecting...' : 'Connecting...',
        bg: 'rgba(229, 179, 78, 0.2)',
        fg: '#F7CD72',
      };
    case 'offline':
    case 'error':
      return {
        label: state === 'offline' ? 'Offline' : 'Sync Error',
        bg: 'rgba(224, 99, 88, 0.22)',
        fg: '#FF968E',
      };
  }
}

export function KdsPage() {
  const {
    dataMode,
    kdsConnectionState,
    lastRealtimeSyncAt,
    reconnectKdsRealtime,
    selectedBusiness,
    businessBranches,
    selectedBranch,
    selectedBranchId,
    setSelectedBranchId,
    scopedOrders,
    updateOrderKitchenStatus,
    updateOrderItemKitchenStatus,
  } = useFoodos();
  const { hasPermission } = useAuthorization();

  const branchScope = selectedBranch ? selectedBranch.id : null;
  const canUpdateKitchen = hasPermission(
    selectedBusiness.id,
    branchScope,
    'kds.update',
  );
  const canOpenPos = hasPermission(
    selectedBusiness.id,
    branchScope,
    'pos.operate',
  );
  const effectiveKdsBranchSelect =
    selectedBranchId === 'all' && businessBranches.length > 1
      ? 'all'
      : selectedBranch?.id ?? businessBranches[0]?.id ?? '';

  const [navOpen, setNavOpen] = useState(false);
  const [stationFilter, setStationFilter] = useState<
    'All Stations' | KitchenStation
  >('All Stations');
  const [statusView, setStatusView] = useState<
    'all' | 'New' | 'Preparing' | 'Ready' | 'history'
  >('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const activeOrders = useMemo(() => {
    return scopedOrders
      .filter(
        (ord) =>
          (ord.kitchenStatus === 'New' ||
            ord.kitchenStatus === 'Preparing' ||
            ord.kitchenStatus === 'Ready') &&
          orderMatchesStation(ord, stationFilter),
      )
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
  }, [scopedOrders, stationFilter]);

  const historyOrders = useMemo(() => {
    return scopedOrders
      .filter(
        (ord) =>
          (ord.kitchenStatus === 'Completed' ||
            ord.kitchenStatus === 'Cancelled') &&
          orderMatchesStation(ord, stationFilter),
      )
      .sort((a, b) => {
        const aTime = new Date(a.updatedAt ?? a.createdAt).getTime();
        const bTime = new Date(b.updatedAt ?? b.createdAt).getTime();
        return bTime - aTime;
      });
  }, [scopedOrders, stationFilter]);

  const counts = useMemo(
    () => {
      let urgent = 0;
      let warning = 0;
      for (const ord of activeOrders) {
        const { minutes } = formatElapsedTimer(ord.createdAt, nowMs);
        if (minutes >= 18) urgent += 1;
        else if (minutes >= 10) warning += 1;
      }
      return {
        New: activeOrders.filter((o) => o.kitchenStatus === 'New').length,
        Preparing: activeOrders.filter((o) => o.kitchenStatus === 'Preparing')
          .length,
        Ready: activeOrders.filter((o) => o.kitchenStatus === 'Ready').length,
        History: historyOrders.length,
        urgent,
        warning,
      };
    },
    [activeOrders, historyOrders.length, nowMs],
  );

  const visibleColumns =
    statusView === 'all' || statusView === 'history'
      ? ACTIVE_COLUMNS
      : ACTIVE_COLUMNS.filter((c) => c.status === statusView);

  const realtimeBadge = getRealtimeBadgeMeta(kdsConnectionState);

  const renderTicketCard = (order: Order) => {
    const isTerminal =
      order.kitchenStatus === 'Completed' ||
      order.kitchenStatus === 'Cancelled';
    const timer = formatElapsedTimer(order.createdAt, nowMs);
    const isJustIn =
      !isTerminal &&
      nowMs - new Date(order.createdAt).getTime() >= 0 &&
      nowMs - new Date(order.createdAt).getTime() < 90_000;
    const isUrgent = !isTerminal && timer.minutes >= 18;
    const isWarning = !isTerminal && timer.minutes >= 10 && timer.minutes < 18;

    const visibleItems =
      stationFilter === 'All Stations'
        ? order.items
        : order.items.filter((i) => i.station === stationFilter);

    const uniqueStations = Array.from(
      new Set(visibleItems.map((i) => i.station)),
    );

    const allVisibleItemsReady =
      !isTerminal &&
      visibleItems.length > 0 &&
      visibleItems.every((i) => {
        const st = i.itemKitchenStatus ?? order.kitchenStatus;
        return st === 'Ready' || st === 'Completed';
      });

    return (
      <article
        key={order.id}
        className="rounded-[8px] border flex flex-col justify-between overflow-hidden"
        style={{
          backgroundColor: 'var(--kds-surface)',
          borderColor:
            order.kitchenStatus === 'Cancelled'
              ? 'var(--kds-danger)'
              : isUrgent
                ? 'var(--kds-danger)'
                : isWarning
                  ? 'var(--kds-warning)'
                  : 'var(--kds-border)',
        }}
      >
        {/* Ticket Header */}
        <div
          className="px-4 py-3 border-b flex items-start justify-between gap-2"
          style={{
            backgroundColor: 'var(--kds-surface-elevated)',
            borderColor: 'var(--kds-border)',
          }}
        >
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-base font-bold tracking-tight tabular-nums text-[var(--kds-text)]">
                {order.orderNumber}
              </span>
              <span
                className="text-[11px] font-semibold px-2 py-0.5 rounded-[4px]"
                style={{
                  backgroundColor: '#27352C',
                  color: 'var(--kds-text)',
                }}
              >
                {order.orderType}
              </span>
              {isJustIn && (
                <span
                  className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-[4px]"
                  style={{
                    backgroundColor: 'rgba(108, 168, 214, 0.25)',
                    color: '#A5D6FB',
                  }}
                >
                  NEW
                </span>
              )}
              {order.kitchenStatus === 'Cancelled' && (
                <span
                  className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-[4px]"
                  style={{
                    backgroundColor: 'rgba(224, 99, 88, 0.22)',
                    color: '#FF968E',
                  }}
                >
                  CANCELLED
                </span>
              )}
              {order.kitchenStatus === 'Completed' && (
                <span
                  className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-[4px]"
                  style={{
                    backgroundColor: 'rgba(79, 163, 116, 0.22)',
                    color: '#8AD9AC',
                  }}
                >
                  COMPLETED
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--kds-text-muted)] mt-0.5">
              {order.channelLabel} · {formatTimeShort(order.createdAt)}
            </div>
          </div>

          {/* Live Order Timer */}
          <div
            className="px-2.5 py-1 rounded-[5px] text-sm font-bold tabular-nums inline-flex items-center gap-1.5 shrink-0"
            style={{
              backgroundColor: isUrgent
                ? 'rgba(224, 99, 88, 0.2)'
                : isWarning
                  ? 'rgba(229, 179, 78, 0.18)'
                  : 'rgba(79, 163, 116, 0.18)',
              color: isUrgent
                ? '#FF968E'
                : isWarning
                  ? '#F7CD72'
                  : '#8AD9AC',
            }}
          >
            <Clock className="h-3.5 w-3.5" />
            {isTerminal ? formatTimeShort(order.updatedAt ?? order.createdAt) : timer.formatted}
          </div>
        </div>

        {/* Station Badges */}
        <div
          className="px-4 py-2 border-b flex flex-wrap items-center justify-between gap-1.5"
          style={{ borderColor: 'var(--kds-border)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {uniqueStations.map((st) => (
              <span
                key={st}
                className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-[4px]"
                style={{
                  backgroundColor: '#233028',
                  color: '#A7D8BC',
                }}
              >
                <Flame className="h-3 w-3" />
                {st}
              </span>
            ))}
          </div>
          {allVisibleItemsReady && order.kitchenStatus !== 'Ready' && (
            <span className="text-[11px] font-semibold text-[#8AD9AC]">
              All items ready
            </span>
          )}
        </div>

        {/* Items, Per-Item Status Toggles & Special Instructions */}
        <div className="p-4 space-y-3 flex-1">
          {visibleItems.map((item) => {
            const effectiveItemStatus =
              item.itemKitchenStatus ?? order.kitchenStatus;
            const itemMeta = getNextItemStatus(effectiveItemStatus);
            const canToggleItem =
              canUpdateKitchen &&
              !isTerminal &&
              effectiveItemStatus !== 'Cancelled';

            return (
              <div key={item.id} className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span
                      className="min-w-[28px] h-7 px-1.5 rounded-[5px] text-sm font-bold tabular-nums inline-flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: '#2A3830',
                        color: '#FFFFFF',
                      }}
                    >
                      {item.quantity}×
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-semibold text-[var(--kds-text)] leading-snug">
                        {item.productName}
                      </div>
                      {item.variantName && (
                        <div className="text-xs text-[var(--kds-text-muted)]">
                          {item.variantName}
                        </div>
                      )}
                      {item.addons.length > 0 && (
                        <div className="text-xs text-[#9CD3B4] mt-0.5">
                          + {item.addons.map((a) => a.name).join(', ')}
                        </div>
                      )}
                    </div>
                  </div>

                  {canToggleItem ? (
                    <button
                      type="button"
                      title={`Advance ${item.productName} from ${effectiveItemStatus} to ${itemMeta.next}`}
                      aria-label={`${item.productName} item status: ${effectiveItemStatus}. Advance to ${itemMeta.next}`}
                      onClick={() =>
                        void updateOrderItemKitchenStatus(
                          order.id,
                          item.id,
                          itemMeta.next,
                        )
                      }
                      className="px-2 py-1 rounded-[4px] text-[11px] font-semibold cursor-pointer shrink-0 transition-opacity hover:opacity-85"
                      style={{
                        backgroundColor: itemMeta.bg,
                        color: itemMeta.fg,
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      {itemMeta.label}
                    </button>
                  ) : (
                    <span
                      className="px-2 py-1 rounded-[4px] text-[11px] font-semibold shrink-0"
                      style={{
                        backgroundColor: itemMeta.bg,
                        color: itemMeta.fg,
                      }}
                    >
                      {itemMeta.label}
                    </span>
                  )}
                </div>

                {item.specialInstructions && (
                  <div
                    className="ml-9 rounded-[5px] px-2.5 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: 'rgba(229, 179, 78, 0.16)',
                      border: '1px solid rgba(229, 179, 78, 0.45)',
                      color: '#FAD789',
                    }}
                  >
                    INSTR: {item.specialInstructions}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Status Transition Actions */}
        {canUpdateKitchen && order.kitchenStatus !== 'Cancelled' && (
          <div
            className="px-4 py-3 border-t flex items-center gap-2"
            style={{
              borderColor: 'var(--kds-border)',
              backgroundColor: 'var(--kds-surface-elevated)',
            }}
          >
            {order.kitchenStatus === 'New' && (
              <button
                type="button"
                onClick={() => updateOrderKitchenStatus(order.id, 'Preparing')}
                className="flex-1 h-10 rounded-[6px] text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: '#D9A441',
                  color: '#18201B',
                }}
              >
                Start Preparing
              </button>
            )}

            {order.kitchenStatus === 'Preparing' && (
              <>
                <button
                  type="button"
                  title="Move back to New"
                  aria-label={`Move ${order.orderNumber} back to New`}
                  onClick={() => updateOrderKitchenStatus(order.id, 'New')}
                  className="h-10 px-3 rounded-[6px] border text-xs font-medium cursor-pointer"
                  style={{
                    borderColor: 'var(--kds-border)',
                    color: 'var(--kds-text-muted)',
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateOrderKitchenStatus(order.id, 'Ready')}
                  className="flex-1 h-10 rounded-[6px] text-xs font-semibold cursor-pointer transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: '#4FA374',
                    color: '#0E1511',
                  }}
                >
                  Mark Ready
                </button>
              </>
            )}

            {order.kitchenStatus === 'Ready' && (
              <>
                <button
                  type="button"
                  title="Move back to Preparing"
                  aria-label={`Move ${order.orderNumber} back to Preparing`}
                  onClick={() => updateOrderKitchenStatus(order.id, 'Preparing')}
                  className="h-10 px-3 rounded-[6px] border text-xs font-medium cursor-pointer"
                  style={{
                    borderColor: 'var(--kds-border)',
                    color: 'var(--kds-text-muted)',
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateOrderKitchenStatus(order.id, 'Completed')}
                  className="flex-1 h-10 rounded-[6px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: '#315B45',
                    color: '#FFFFFF',
                  }}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Bump / Complete
                </button>
              </>
            )}

            {order.kitchenStatus === 'Completed' && (
              <button
                type="button"
                onClick={() =>
                  updateOrderKitchenStatus(
                    order.id,
                    'Preparing',
                    'Recalled on KDS',
                  )
                }
                className="flex-1 h-9 rounded-[6px] border text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90"
                style={{
                  borderColor: 'var(--kds-border)',
                  color: 'var(--kds-text)',
                  backgroundColor: 'var(--kds-surface)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Recall to Preparing
              </button>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div
      data-theme="kds"
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: 'var(--kds-bg)',
        color: 'var(--kds-text)',
      }}
    >
      <StandaloneNavDrawer
        open={navOpen}
        onClose={() => setNavOpen(false)}
        backdropClassName="bg-black/50"
      />

      {/* KDS Top Control Bar */}
      <header
        className="border-b px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--kds-surface)',
          borderColor: 'var(--kds-border)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setNavOpen(true)}
            aria-label="Open navigation menu"
            className="h-9 w-9 rounded-[6px] border inline-flex items-center justify-center cursor-pointer"
            style={{
              borderColor: 'var(--kds-border)',
              backgroundColor: 'var(--kds-surface-elevated)',
            }}
          >
            <Menu className="h-4 w-4" />
          </button>

          <Link
            to="/"
            className="h-9 px-3 rounded-[6px] border inline-flex items-center gap-1.5 text-xs font-medium"
            style={{
              borderColor: 'var(--kds-border)',
              backgroundColor: 'var(--kds-surface-elevated)',
              color: 'var(--kds-text)',
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Backoffice
          </Link>

          <div className="flex items-center gap-2 pl-1">
            <ChefHat className="h-5 w-5 text-[#4FA374]" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold leading-tight">
                  Kitchen Display System
                </span>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] text-[10px] font-semibold"
                  style={{
                    backgroundColor: realtimeBadge.bg,
                    color: realtimeBadge.fg,
                  }}
                >
                  <Radio className="h-2.5 w-2.5" />
                  {realtimeBadge.label}
                </span>
              </div>
              <div className="text-[11px] text-[var(--kds-text-muted)]">
                {selectedBusiness.name} ·{' '}
                {dataMode === 'supabase' ? 'Realtime Branch Queue' : 'Demo Cross-Tab Queue'}
              </div>
            </div>
          </div>
        </div>

        {/* Station & Branch Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {STATIONS.map((st) => {
              const active = stationFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStationFilter(st)}
                  className="px-2.5 py-1.5 rounded-[5px] text-xs font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active
                      ? '#315B45'
                      : 'var(--kds-surface-elevated)',
                    color: active ? '#FFFFFF' : 'var(--kds-text-muted)',
                    border: '1px solid var(--kds-border)',
                  }}
                >
                  {st}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Filter KDS by branch"
            value={effectiveKdsBranchSelect}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="h-8.5 px-2.5 rounded-[6px] border text-xs font-medium"
            style={{
              backgroundColor: 'var(--kds-surface-elevated)',
              borderColor: 'var(--kds-border)',
              color: 'var(--kds-text)',
            }}
          >
            {businessBranches.length > 1 && (
              <option value="all">All Outlets</option>
            )}
            {businessBranches.map((br) => (
              <option key={br.id} value={br.id}>
                {br.name} ({br.code})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={reconnectKdsRealtime}
            title="Resynchronize kitchen tickets now"
            aria-label="Sync KDS queue"
            className="h-8.5 px-2.5 rounded-[6px] border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            style={{
              backgroundColor: 'var(--kds-surface-elevated)',
              borderColor: 'var(--kds-border)',
              color: 'var(--kds-text)',
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync
          </button>

          {canOpenPos && (
            <Link
              to="/pos"
              className="h-8.5 px-3 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1.5"
              style={{
                backgroundColor: '#315B45',
                color: '#FFFFFF',
              }}
            >
              <CreditCard className="h-3.5 w-3.5" />
              POS
            </Link>
          )}
        </div>
      </header>

      {/* Status Filter Bar */}
      <div
        className="px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2"
        style={{
          backgroundColor: '#141B17',
          borderColor: 'var(--kds-border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                key: 'all',
                label: `All Active (${counts.New + counts.Preparing + counts.Ready})`,
              },
              { key: 'New', label: `New (${counts.New})` },
              { key: 'Preparing', label: `Preparing (${counts.Preparing})` },
              { key: 'Ready', label: `Ready (${counts.Ready})` },
              {
                key: 'history',
                label: `Completed / Cancelled (${counts.History})`,
              },
            ] as const
          ).map((tab) => {
            const active = statusView === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusView(tab.key)}
                className="px-3 py-1.5 rounded-[5px] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                style={{
                  backgroundColor: active
                    ? '#4FA374'
                    : 'var(--kds-surface-elevated)',
                  color: active ? '#0E1511' : 'var(--kds-text)',
                }}
              >
                {tab.key === 'history' && <History className="h-3.5 w-3.5" />}
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--kds-text-muted)] tabular-nums">
          {counts.urgent > 0 && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] font-semibold"
              style={{
                backgroundColor: 'rgba(224, 99, 88, 0.2)',
                color: '#FF968E',
              }}
            >
              <AlertTriangle className="h-3 w-3" />
              {counts.urgent} Urgent (&ge;18m)
            </span>
          )}
          {counts.warning > 0 && (
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] font-semibold"
              style={{
                backgroundColor: 'rgba(229, 179, 78, 0.18)',
                color: '#F7CD72',
              }}
            >
              {counts.warning} Warning (&ge;10m)
            </span>
          )}
          {lastRealtimeSyncAt && (
            <span>Synced {formatTimeShort(lastRealtimeSyncAt)}</span>
          )}
          <span>
            Clock:{' '}
            {new Date(nowMs).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
      </div>

      {/* Kitchen Ticket Columns / History View */}
      <main className="flex-1 p-4">
        <div
          className={`grid gap-4 ${
            statusView === 'history' || visibleColumns.length === 1
              ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
              : 'grid-cols-1 lg:grid-cols-3'
          }`}
        >
          {statusView === 'history' ? (
            historyOrders.length === 0 ? (
              <div
                className="col-span-full rounded-[8px] border p-12 text-center text-sm text-[var(--kds-text-muted)]"
                style={{
                  backgroundColor: 'var(--kds-surface)',
                  borderColor: 'var(--kds-border)',
                }}
              >
                No completed or cancelled orders in this branch view.
              </div>
            ) : (
              historyOrders.map(renderTicketCard)
            )
          ) : visibleColumns.length === 1 ? (
            activeOrders.filter((o) => o.kitchenStatus === visibleColumns[0].status)
              .length === 0 ? (
              <div
                className="col-span-full rounded-[8px] border p-12 text-center text-sm text-[var(--kds-text-muted)]"
                style={{
                  backgroundColor: 'var(--kds-surface)',
                  borderColor: 'var(--kds-border)',
                }}
              >
                No orders currently in {visibleColumns[0].title}.
              </div>
            ) : (
              activeOrders
                .filter((o) => o.kitchenStatus === visibleColumns[0].status)
                .map(renderTicketCard)
            )
          ) : (
            visibleColumns.map((col) => {
              const colOrders = activeOrders.filter(
                (o) => o.kitchenStatus === col.status,
              );
              return (
                <section key={col.status} className="space-y-3">
                  <div
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-[6px] border"
                    style={{
                      backgroundColor: 'var(--kds-surface)',
                      borderColor: 'var(--kds-border)',
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: col.accentColor }}
                      />
                      <h2 className="text-sm font-bold tracking-tight">
                        {col.title}
                      </h2>
                    </div>
                    <span
                      className="text-xs font-bold tabular-nums px-2 py-0.5 rounded-[4px]"
                      style={{
                        backgroundColor: 'var(--kds-surface-elevated)',
                      }}
                    >
                      {colOrders.length}
                    </span>
                  </div>

                  {colOrders.length === 0 ? (
                    <div
                      className="rounded-[8px] border border-dashed p-8 text-center text-xs text-[var(--kds-text-muted)]"
                      style={{ borderColor: 'var(--kds-border)' }}
                    >
                      No tickets in {col.title}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {colOrders.map(renderTicketCard)}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      </main>
    </div>
  );
}
