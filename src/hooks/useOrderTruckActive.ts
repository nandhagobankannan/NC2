import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';

const MY_ORDERS_STORAGE_KEY = 'neydhal_customer_orders_v1';
const ORDER_TRUCK_UNTIL_KEY = 'neydhal_order_truck_until_v1';
const BAG_SYNCED_CUSTOMER_KEY = 'neydhal_bag_synced_customer_id_v1';
const ORDER_TRUCK_DURATION_MS = 30000;

interface StoredOrderLike {
  id?: string;
  orderNumber?: string;
  customerId?: string;
  orderStatus?: string;
  status?: string;
  savedAt?: string;
  createdAt?: string;
  paidAt?: string;
  shipmentTracking?: { isDelivered?: boolean; currentStatus?: string; deliveryStatus?: string } | null;
  dispatchDetails?: { isDelivered?: boolean; currentStatus?: string; deliveryStatus?: string } | null;
}

function safeReadStorage(key: string): string {
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeWriteStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

function isActiveOrderRecord(order: StoredOrderLike | null | undefined): boolean {
  if (!order || typeof order !== 'object') return false;
  if (!order.orderNumber && !order.id) return false;
  const status = String(order.orderStatus || order.status || 'New').trim().toLowerCase();
  if (
    status.includes('cancel') ||
    status.includes('refund') ||
    status.includes('deliver') ||
    status.includes('closed') ||
    status.includes('complet') ||
    status.includes('return')
  ) {
    return false;
  }
  const tracking = order.shipmentTracking || order.dispatchDetails || null;
  if (tracking && tracking.isDelivered === true) return false;
  const trackStatus = String(tracking?.currentStatus || tracking?.deliveryStatus || '').toLowerCase();
  if (trackStatus.includes('delivered')) return false;
  return true;
}

function readStoredCustomerOrdersForTruck(expectedCustomerId: string): StoredOrderLike[] {
  const raw = safeReadStorage(MY_ORDERS_STORAGE_KEY);
  if (!raw) return [];
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  const targetCid = String(expectedCustomerId || safeReadStorage(BAG_SYNCED_CUSTOMER_KEY) || '').trim();
  if (!targetCid) return [];
  if (Array.isArray(parsed)) {
    return (parsed as StoredOrderLike[]).filter(
      (o) => o && String(o.customerId || '').trim() === targetCid
    );
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    String((parsed as { customerId?: string }).customerId || '').trim() === targetCid &&
    Array.isArray((parsed as { orders?: unknown[] }).orders)
  ) {
    return (parsed as { orders: StoredOrderLike[] }).orders;
  }
  return [];
}

function readTruckUntilMs(): number {
  const n = Number(safeReadStorage(ORDER_TRUCK_UNTIL_KEY));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function getLatestActiveOrderUntilMs(orders: StoredOrderLike[]): number {
  let latestUntil = 0;
  for (const o of orders) {
    if (!isActiveOrderRecord(o)) continue;
    const ts =
      Date.parse(o.savedAt || '') || Date.parse(o.createdAt || '') || Date.parse(o.paidAt || '') || 0;
    if (ts > 0) {
      const candidateUntil = ts + ORDER_TRUCK_DURATION_MS;
      if (candidateUntil > latestUntil) latestUntil = candidateUntil;
    }
  }
  return latestUntil;
}

function getRemainingOrderTruckMs(expectedCustomerId: string, overrideOrders?: StoredOrderLike[]): number {
  const now = Date.now();
  const explicitUntil = readTruckUntilMs();
  const orderList = overrideOrders || readStoredCustomerOrdersForTruck(expectedCustomerId);
  const orderUntil = getLatestActiveOrderUntilMs(orderList);
  const remaining = Math.max(explicitUntil, orderUntil) - now;
  if (remaining <= 0) return 0;
  return Math.min(remaining, ORDER_TRUCK_DURATION_MS);
}

let orderTruckFetchInFlight: Promise<void> | null = null;
let orderTruckLastFetchedCustomerId = '';

export function triggerOrderTruckWindow(): void {
  safeWriteStorage(ORDER_TRUCK_UNTIL_KEY, String(Date.now() + ORDER_TRUCK_DURATION_MS));
  window.dispatchEvent(new CustomEvent('nc:order-truck-sync'));
}

export function useOrderTruckActive(): boolean {
  const { authenticated, customer } = useAuth();
  const [active, setActive] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const applyRemaining = (ms: number) => {
      clearTimer();
      const clamped = Number(ms) || 0;
      if (clamped > 0) {
        setActive(true);
        timerRef.current = window.setTimeout(() => {
          safeRemoveStorage(ORDER_TRUCK_UNTIL_KEY);
          setActive(false);
        }, clamped);
      } else {
        setActive(false);
        const until = readTruckUntilMs();
        if (until > 0 && until <= Date.now()) {
          safeRemoveStorage(ORDER_TRUCK_UNTIL_KEY);
        }
      }
    };

    const cid = authenticated && customer?.id ? String(customer.id).trim() : '';
    const fetchOrders = (customerId: string): Promise<void> => {
      if (!customerId || orderTruckFetchInFlight) return Promise.resolve();
      orderTruckLastFetchedCustomerId = customerId;
      orderTruckFetchInFlight = fetch('/api/customer/orders', {
        credentials: 'include',
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json().catch(() => null) : null))
        .then((data: { orders?: StoredOrderLike[] } | null) => {
          if (!data || !Array.isArray(data.orders)) return;
          safeWriteStorage(
            MY_ORDERS_STORAGE_KEY,
            JSON.stringify({
              customerId,
              orders: data.orders.slice(0, 50),
            })
          );
          window.dispatchEvent(new CustomEvent('nc:order-truck-sync'));
        })
        .catch(() => {
          // leave current state intact if network/DB is unavailable
        })
        .finally(() => {
          orderTruckFetchInFlight = null;
        });
      return orderTruckFetchInFlight;
    };

    const refresh = () => {
      const targetCid = cid || safeReadStorage(BAG_SYNCED_CUSTOMER_KEY) || '';
      if (!targetCid && readTruckUntilMs() <= Date.now()) {
        applyRemaining(0);
        return;
      }
      applyRemaining(getRemainingOrderTruckMs(targetCid));
    };

    if (!cid) {
      orderTruckLastFetchedCustomerId = '';
      if (readTruckUntilMs() <= Date.now()) {
        safeRemoveStorage(ORDER_TRUCK_UNTIL_KEY);
        applyRemaining(0);
      } else {
        refresh();
      }
    } else {
      refresh();
      if (orderTruckLastFetchedCustomerId !== cid) {
        void fetchOrders(cid);
      }
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === MY_ORDERS_STORAGE_KEY || ev.key === ORDER_TRUCK_UNTIL_KEY) {
        refresh();
      }
    };
    const onOrderPlaced = () => {
      safeWriteStorage(ORDER_TRUCK_UNTIL_KEY, String(Date.now() + ORDER_TRUCK_DURATION_MS));
      applyRemaining(ORDER_TRUCK_DURATION_MS);
    };
    const onSync = () => refresh();

    window.addEventListener('storage', onStorage);
    window.addEventListener('nc:order-placed', onOrderPlaced);
    window.addEventListener('nc:order-truck-sync', onSync);

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel === 'function') {
        bc = new BroadcastChannel('neydhal_store_sync_v1');
        bc.addEventListener('message', (ev) => {
          const data = ev?.data as { type?: string; order?: StoredOrderLike } | undefined;
          if (data?.type === 'ORDERS_UPDATED') {
            if (data.order && isActiveOrderRecord(data.order)) {
              onOrderPlaced();
            } else {
              refresh();
              if (cid) void fetchOrders(cid);
            }
          }
        });
      }
    } catch {
      bc = null;
    }

    return () => {
      clearTimer();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('nc:order-placed', onOrderPlaced);
      window.removeEventListener('nc:order-truck-sync', onSync);
      bc?.close();
    };
  }, [authenticated, customer?.id]);

  return active;
}
