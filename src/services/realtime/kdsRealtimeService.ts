import type { RealtimeChannel } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabase';
import type { Order } from '../../types/domain';

export type RealtimeConnectionState =
  | 'connecting'
  | 'live'
  | 'demo_sync'
  | 'reconnecting'
  | 'error'
  | 'offline';

export type RealtimeSyncReason =
  | 'initial'
  | 'reconnect'
  | 'online'
  | 'demo_storage'
  | 'manual';

export const DEMO_STORAGE_KEY = 'foodos_phase1_demo_state_v1';
export const DEMO_BROADCAST_CHANNEL = 'foodos_demo_realtime';

const TAB_INSTANCE_ID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;

/**
 * Bounded LRU-like event key set to prevent duplicate Realtime event processing
 * without unbounded heap growth during long kitchen shifts.
 */
export class BoundedEventDeduplicator {
  private readonly maxSize: number;
  private readonly seen = new Set<string>();

  constructor(maxSize = 500) {
    this.maxSize = Math.max(10, maxSize);
  }

  markIfNew(eventKey: string): boolean {
    if (!eventKey) return true;
    if (this.seen.has(eventKey)) {
      return false;
    }
    if (this.seen.size >= this.maxSize) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) {
        this.seen.delete(oldest);
      }
    }
    this.seen.add(eventKey);
    return true;
  }

  has(eventKey: string): boolean {
    return this.seen.has(eventKey);
  }

  get size(): number {
    return this.seen.size;
  }

  clear(): void {
    this.seen.clear();
  }
}

export function isOrderInAuthorizedScope(
  order: Pick<Order, 'businessId' | 'branchId'>,
  businessId: string,
  branchIds: string[],
): boolean {
  if (!order.businessId || !order.branchId) return false;
  if (order.businessId !== businessId) return false;
  return branchIds.includes(order.branchId);
}

function getOrderVersionMs(order: Pick<Order, 'updatedAt' | 'createdAt'>): number {
  const ts = order.updatedAt ?? order.createdAt;
  const ms = new Date(ts).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Pure merge helper for deduplicated, scope-verified Realtime order payloads.
 * Rejects cross-tenant/cross-branch records and prevents stale out-of-order overwrites.
 */
export function mergeRealtimeOrderUpdate(
  currentOrders: Order[],
  incomingOrder: Order,
  businessId: string,
  branchIds: string[],
): Order[] {
  if (!isOrderInAuthorizedScope(incomingOrder, businessId, branchIds)) {
    return currentOrders;
  }

  const existingIdx = currentOrders.findIndex((o) => o.id === incomingOrder.id);
  if (existingIdx === -1) {
    return [incomingOrder, ...currentOrders];
  }

  const existing = currentOrders[existingIdx];
  if (getOrderVersionMs(incomingOrder) < getOrderVersionMs(existing)) {
    // Ignore stale out-of-order delivery
    return currentOrders;
  }

  const next = [...currentOrders];
  next[existingIdx] = incomingOrder;
  return next;
}

export function broadcastDemoStateChange(source = 'local'): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return;
  }
  try {
    const channel = new BroadcastChannel(DEMO_BROADCAST_CHANNEL);
    channel.postMessage({
      type: 'demo_snapshot_updated',
      tabId: TAB_INSTANCE_ID,
      source,
      timestamp: new Date().toISOString(),
    });
    channel.close();
  } catch {
    // Ignore BroadcastChannel unavailability in restricted browser contexts
  }
}

export interface KdsSubscriptionOptions {
  mode: 'demo' | 'supabase';
  businessId: string;
  branchIds: string[];
  onStatusChange: (state: RealtimeConnectionState) => void;
  onOrderEvent: (orderId: string, eventKey: string) => void;
  onSyncRequested: (reason: RealtimeSyncReason) => void;
}

export interface RealtimeSubscriptionHandle {
  unsubscribe: () => void;
  reconnect: () => void;
}

export function subscribeToKdsUpdates(
  options: KdsSubscriptionOptions,
): RealtimeSubscriptionHandle {
  const {
    mode,
    businessId,
    branchIds,
    onStatusChange,
    onOrderEvent,
    onSyncRequested,
  } = options;

  let active = true;
  const deduplicator = new BoundedEventDeduplicator(500);
  const channels: RealtimeChannel[] = [];
  let hadDisconnect = false;
  let demoChannel: BroadcastChannel | null = null;
  let storageListener: ((e: StorageEvent) => void) | null = null;
  let onlineListener: (() => void) | null = null;
  let offlineListener: (() => void) | null = null;

  const cleanupChannels = () => {
    const client = getSupabaseClient();
    while (channels.length > 0) {
      const ch = channels.pop();
      if (ch && client) {
        void client.removeChannel(ch);
      }
    }
  };

  if (mode === 'demo') {
    onStatusChange('demo_sync');

    if (typeof window !== 'undefined') {
      storageListener = (e: StorageEvent) => {
        if (!active) return;
        if (e.key === DEMO_STORAGE_KEY) {
          onSyncRequested('demo_storage');
        }
      };
      window.addEventListener('storage', storageListener);

      if (typeof BroadcastChannel !== 'undefined') {
        try {
          demoChannel = new BroadcastChannel(DEMO_BROADCAST_CHANNEL);
          demoChannel.onmessage = (event: MessageEvent<{ tabId?: string }>) => {
            if (!active) return;
            if (event.data?.tabId && event.data.tabId === TAB_INSTANCE_ID) {
              return;
            }
            onSyncRequested('demo_storage');
          };
        } catch {
          demoChannel = null;
        }
      }
    }

    return {
      unsubscribe: () => {
        active = false;
        if (storageListener && typeof window !== 'undefined') {
          window.removeEventListener('storage', storageListener);
        }
        if (demoChannel) {
          demoChannel.close();
          demoChannel = null;
        }
      },
      reconnect: () => {
        if (!active) return;
        onStatusChange('demo_sync');
        onSyncRequested('manual');
      },
    };
  }

  // Supabase Realtime mode
  const startSupabaseChannels = () => {
    cleanupChannels();
    if (!active) return;

    const client = getSupabaseClient();
    if (!client || !businessId || branchIds.length === 0) {
      onStatusChange('offline');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      hadDisconnect = true;
      onStatusChange('offline');
      return;
    }

    onStatusChange(hadDisconnect ? 'reconnecting' : 'connecting');

    const branchStatuses = new Map<string, RealtimeConnectionState>();
    const recomputeCompositeStatus = () => {
      if (!active) return;
      const values = Array.from(branchStatuses.values());
      if (values.includes('error')) {
        onStatusChange('error');
      } else if (values.includes('reconnecting')) {
        onStatusChange('reconnecting');
      } else if (values.length === branchIds.length && values.every((s) => s === 'live')) {
        onStatusChange('live');
      } else {
        onStatusChange('connecting');
      }
    };

    for (const branchId of branchIds) {
      const channelName = `kds-orders:${businessId}:${branchId}:${Date.now()}`;
      const channel = client.channel(channelName);

      channel
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'orders',
            filter: `branch_id=eq.${branchId}`,
          },
          (payload) => {
            if (!active) return;
            const row = (payload.new ?? payload.old) as
              | { id?: string; business_id?: string; branch_id?: string }
              | undefined;
            if (!row?.id) return;
            if (row.business_id && row.business_id !== businessId) return;
            if (row.branch_id && !branchIds.includes(row.branch_id)) return;

            const eventKey = `orders:${row.id}:${payload.eventType}:${payload.commit_timestamp ?? ''}`;
            if (!deduplicator.markIfNew(eventKey)) return;

            onOrderEvent(row.id, eventKey);
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'order_items',
            filter: `branch_id=eq.${branchId}`,
          },
          (payload) => {
            if (!active) return;
            const row = (payload.new ?? payload.old) as
              | { id?: string; order_id?: string; business_id?: string }
              | undefined;
            if (!row?.order_id) return;
            if (row.business_id && row.business_id !== businessId) return;

            const eventKey = `order_items:${row.id ?? row.order_id}:${payload.eventType}:${payload.commit_timestamp ?? ''}`;
            if (!deduplicator.markIfNew(eventKey)) return;

            onOrderEvent(row.order_id, eventKey);
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'product_availability',
            filter: `branch_id=eq.${branchId}`,
          },
          () => {
            if (!active) return;
            onSyncRequested('reconnect');
          },
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            branchStatuses.set(branchId, 'live');
            if (hadDisconnect) {
              hadDisconnect = false;
              onSyncRequested('reconnect');
            }
          } else if (status === 'TIMED_OUT' || status === 'CLOSED') {
            hadDisconnect = true;
            branchStatuses.set(branchId, 'reconnecting');
          } else if (status === 'CHANNEL_ERROR') {
            hadDisconnect = true;
            branchStatuses.set(branchId, 'error');
          }
          recomputeCompositeStatus();
        });

      channels.push(channel);
    }
  };

  if (typeof window !== 'undefined') {
    onlineListener = () => {
      if (!active) return;
      hadDisconnect = true;
      startSupabaseChannels();
      onSyncRequested('online');
    };
    offlineListener = () => {
      if (!active) return;
      hadDisconnect = true;
      onStatusChange('offline');
    };
    window.addEventListener('online', onlineListener);
    window.addEventListener('offline', offlineListener);
  }

  startSupabaseChannels();

  return {
    unsubscribe: () => {
      active = false;
      cleanupChannels();
      deduplicator.clear();
      if (onlineListener && typeof window !== 'undefined') {
        window.removeEventListener('online', onlineListener);
      }
      if (offlineListener && typeof window !== 'undefined') {
        window.removeEventListener('offline', offlineListener);
      }
    },
    reconnect: () => {
      if (!active) return;
      hadDisconnect = true;
      startSupabaseChannels();
      onSyncRequested('manual');
    },
  };
}
