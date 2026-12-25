import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import {
  countUnreadAfterTimestamp,
  emitNotifPrefsChanged,
  filterAfterTimestamp,
  formatRelativeTime,
  getCategoryLabel,
  isLegacyRoutePath,
  normalizeOrderNotifications,
  normalizePublicNotifications,
  NOTIF_STORAGE_KEYS,
  playNotificationChime,
  readNumericPref,
  readSoundEnabled,
  urlBase64ToUint8Array,
  writeNumericPref,
  writeSoundEnabled,
  type NormalizedNotification,
  type NotificationFilter,
} from '../lib/notifications';
import { ringHeaderBell } from '../lib/storeAnimations';

interface NotificationsModalProps {
  open: boolean;
  onClose: () => void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({ open, onClose }) => {
  const { customerNotifications } = useStore();
  const { authenticated, customer } = useAuth();
  const { showToast } = useToast();

  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [seenAtMs, setSeenAtMs] = useState(() => readNumericPref(NOTIF_STORAGE_KEYS.SEEN_AT));
  const [clearedAtMs, setClearedAtMs] = useState(() =>
    readNumericPref(NOTIF_STORAGE_KEYS.CLEARED_AT)
  );
  const [orderSeenAtMs, setOrderSeenAtMs] = useState(0);
  const [orderClearedAtMs, setOrderClearedAtMs] = useState(0);
  const [orderNotifs, setOrderNotifs] = useState<NormalizedNotification[]>([]);
  const [orderLoading, setOrderLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => readSoundEnabled());

  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(
    'default'
  );
  const [pushPublicKey, setPushPublicKey] = useState('');
  const [pushBusy, setPushBusy] = useState(false);
  const [swReg, setSwReg] = useState<ServiceWorkerRegistration | null>(null);

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  const fetchSeqRef = useRef(0);

  // Detect environment & install prompt availability
  useEffect(() => {
    const ua = (navigator.userAgent || '').toLowerCase();
    const ios =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1);
    const standalone = Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        (window.navigator as { standalone?: boolean }).standalone === true
    );
    setIsIos(ios);
    setIsStandalone(standalone);
    setPushSupported(
      'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window
    );
    setPushPermission(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');

    const onBeforeInstall = (ev: Event) => {
      ev.preventDefault();
      setDeferredPrompt(ev as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Load/clear customer-scoped prefs and private order feed on auth change
  useEffect(() => {
    if (!authenticated || !customer?.id) {
      fetchSeqRef.current += 1;
      setOrderNotifs([]);
      setOrderLoading(false);
      setOrderSeenAtMs(0);
      setOrderClearedAtMs(0);
      setFilter((prev) => (prev === 'order' ? 'all' : prev));
      return;
    }
    const cid = String(customer.id);
    setOrderSeenAtMs(readNumericPref(`${NOTIF_STORAGE_KEYS.ORDER_SEEN_PREFIX}${cid}`));
    setOrderClearedAtMs(readNumericPref(`${NOTIF_STORAGE_KEYS.ORDER_CLEARED_PREFIX}${cid}`));
  }, [authenticated, customer?.id]);

  // Refresh Web Push status when modal opens
  useEffect(() => {
    if (!open || !pushSupported) return;
    let cancelled = false;
    const checkPush = async () => {
      try {
        const reg =
          swReg ||
          (await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          }));
        if (cancelled) return;
        setSwReg(reg);
        setPushPermission(Notification.permission);
        const existing = await reg.pushManager.getSubscription();
        const endpoint = existing?.endpoint || '';
        const q = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
        const resp = await fetch(`/api/store/push/config${q}`, { cache: 'no-store' });
        if (cancelled) return;
        if (resp.ok) {
          const cfg = (await resp.json()) as {
            publicKey?: string;
            endpointRegistered?: boolean;
          };
          setPushPublicKey(cfg?.publicKey || '');
          setPushSubscribed(
            Boolean(existing && (cfg?.endpointRegistered === undefined || cfg.endpointRegistered))
          );
        } else {
          setPushSubscribed(Boolean(existing));
        }
      } catch {
        // Keep current status on transient errors.
      }
    };
    void checkPush();
    return () => {
      cancelled = true;
    };
  }, [open, pushSupported, swReg]);

  // Fetch private order notifications in memory only (never stored in shared localStorage)
  useEffect(() => {
    if (!open || !authenticated || !customer?.id) return;
    const expectedCustomerId = String(customer.id);
    const seq = ++fetchSeqRef.current;
    setOrderLoading(true);
    fetch('/api/customer/order-notifications', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    })
      .then(async (resp) => {
        if (seq !== fetchSeqRef.current) return;
        if (resp.status === 401) {
          setOrderNotifs([]);
          return;
        }
        if (!resp.ok) return;
        const payload = (await resp.json().catch(() => null)) as {
          customerId?: string;
          notifications?: unknown;
        } | null;
        if (seq !== fetchSeqRef.current || !payload || !Array.isArray(payload.notifications)) return;
        if (payload.customerId && String(payload.customerId) !== expectedCustomerId) return;
        setOrderNotifs(normalizeOrderNotifications(payload.notifications));
      })
      .catch(() => {
        // Keep in-memory list intact on transient errors.
      })
      .finally(() => {
        if (seq === fetchSeqRef.current) setOrderLoading(false);
      });
  }, [open, authenticated, customer?.id]);

  // Escape key close + body scroll lock
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const normalizedPublic = useMemo(
    () => normalizePublicNotifications(customerNotifications),
    [customerNotifications]
  );
  const visiblePublic = useMemo(
    () => filterAfterTimestamp(normalizedPublic, clearedAtMs),
    [normalizedPublic, clearedAtMs]
  );
  const visibleOrders = useMemo(
    () => (authenticated ? filterAfterTimestamp(orderNotifs, orderClearedAtMs) : []),
    [authenticated, orderNotifs, orderClearedAtMs]
  );

  const visibleAll = useMemo(() => {
    if (visibleOrders.length === 0) return visiblePublic;
    return [...visibleOrders, ...visiblePublic].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [visibleOrders, visiblePublic]);

  const filteredItems = useMemo(
    () => visibleAll.filter((item) => filter === 'all' || item.category === filter),
    [visibleAll, filter]
  );

  const unreadPublic = useMemo(
    () => countUnreadAfterTimestamp(visiblePublic, seenAtMs),
    [visiblePublic, seenAtMs]
  );
  const unreadOrders = useMemo(
    () => countUnreadAfterTimestamp(visibleOrders, orderSeenAtMs),
    [visibleOrders, orderSeenAtMs]
  );
  const totalUnread = unreadPublic + unreadOrders;

  const markAllRead = useCallback(() => {
    let newestPub = Date.now();
    for (const item of normalizedPublic) {
      const ts = new Date(item.createdAt).getTime();
      if (Number.isFinite(ts) && ts > newestPub) newestPub = ts;
    }
    setSeenAtMs(newestPub);
    writeNumericPref(NOTIF_STORAGE_KEYS.SEEN_AT, newestPub);

    if (authenticated && customer?.id) {
      let newestOrd = Date.now();
      for (const item of orderNotifs) {
        const ts = new Date(item.createdAt).getTime();
        if (Number.isFinite(ts) && ts > newestOrd) newestOrd = ts;
      }
      setOrderSeenAtMs(newestOrd);
      writeNumericPref(`${NOTIF_STORAGE_KEYS.ORDER_SEEN_PREFIX}${customer.id}`, newestOrd);
    }
    emitNotifPrefsChanged();
  }, [normalizedPublic, orderNotifs, authenticated, customer?.id]);

  const clearAllNotifications = useCallback(() => {
    let newestPub = Date.now();
    for (const item of normalizedPublic) {
      const ts = new Date(item.createdAt).getTime();
      if (Number.isFinite(ts) && ts > newestPub) newestPub = ts;
    }
    const nextSeenPub = Math.max(seenAtMs, newestPub);
    setClearedAtMs(newestPub);
    setSeenAtMs(nextSeenPub);
    writeNumericPref(NOTIF_STORAGE_KEYS.CLEARED_AT, newestPub);
    writeNumericPref(NOTIF_STORAGE_KEYS.SEEN_AT, nextSeenPub);

    if (authenticated && customer?.id) {
      let newestOrd = Date.now();
      for (const item of orderNotifs) {
        const ts = new Date(item.createdAt).getTime();
        if (Number.isFinite(ts) && ts > newestOrd) newestOrd = ts;
      }
      const nextSeenOrd = Math.max(orderSeenAtMs, newestOrd);
      setOrderClearedAtMs(newestOrd);
      setOrderSeenAtMs(nextSeenOrd);
      writeNumericPref(`${NOTIF_STORAGE_KEYS.ORDER_CLEARED_PREFIX}${customer.id}`, newestOrd);
      writeNumericPref(`${NOTIF_STORAGE_KEYS.ORDER_SEEN_PREFIX}${customer.id}`, nextSeenOrd);
    }
    emitNotifPrefsChanged();
    showToast('Notifications cleared.', 'info');
  }, [
    normalizedPublic,
    orderNotifs,
    seenAtMs,
    orderSeenAtMs,
    authenticated,
    customer?.id,
    showToast,
  ]);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    writeSoundEnabled(next);
    if (next) {
      playNotificationChime(true);
      ringHeaderBell();
    }
  };

  const handleTogglePush = async () => {
    if (pushBusy) return;
    if (isIos && !isStandalone) {
      showToast('On iPhone/iPad, tap Share → Add to Home Screen first to enable Web Push alerts.', 'info');
      return;
    }
    if (!pushSupported) {
      showToast('Web Push notifications require a modern browser with Service Worker support.', 'info');
      return;
    }

    setPushBusy(true);
    try {
      const reg =
        swReg ||
        (await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        }));
      setSwReg(reg);

      if (pushSubscribed) {
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          const endpoint = existing.endpoint;
          await existing.unsubscribe().catch(() => {});
          await fetch('/api/store/push/unsubscribe', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({ endpoint }),
          }).catch(() => {});
        }
        setPushSubscribed(false);
        showToast('Web Push alerts disabled on this device.', 'info');
        return;
      }

      let permission = Notification.permission;
      if (permission !== 'granted') {
        permission = await Notification.requestPermission();
      }
      setPushPermission(permission);
      if (permission === 'denied') {
        showToast('Notifications are blocked in browser settings. Please allow them to enable alerts.', 'error');
        return;
      }
      if (permission !== 'granted') {
        showToast('Notification permission was not granted.', 'info');
        return;
      }

      let publicKey = pushPublicKey;
      if (!publicKey) {
        const cfgRes = await fetch('/api/store/push/config', { cache: 'no-store' });
        if (cfgRes.ok) {
          const cfg = (await cfgRes.json()) as { publicKey?: string };
          publicKey = cfg?.publicKey || '';
          setPushPublicKey(publicKey);
        }
      }
      if (!publicKey) {
        showToast('Push alerts are temporarily unavailable on the server.', 'error');
        return;
      }

      const expectedKey = urlBase64ToUint8Array(publicKey);
      let sub = await reg.pushManager.getSubscription();
      if (sub?.options?.applicationServerKey) {
        const currentBytes = new Uint8Array(sub.options.applicationServerKey);
        const mismatch =
          currentBytes.length !== expectedKey.length ||
          currentBytes.some((b, idx) => b !== expectedKey[idx]);
        if (mismatch) {
          await sub.unsubscribe().catch(() => {});
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKey as BufferSource,
        });
      }

      const saveRes = await fetch('/api/store/push/subscribe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ subscription: sub.toJSON() }),
      });
      if (!saveRes.ok) {
        throw new Error('Could not register push subscription.');
      }
      setPushSubscribed(true);
      playNotificationChime(true);
      showToast('Web Push enabled for instant Order, New Stock & Notice Board alerts.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update Web Push right now.', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const handleInstallApp = async () => {
    if (deferredPrompt) {
      const promptEv = deferredPrompt;
      setDeferredPrompt(null);
      try {
        await promptEv.prompt();
        const choice = await promptEv.userChoice;
        if (choice.outcome === 'accepted') {
          setIsStandalone(true);
          showToast('Neydhal Clothing app installed.', 'success');
        }
      } catch {
        // ignore cancelled prompt
      }
      return;
    }
    if (isIos) {
      showToast('Tap Share in Safari, then choose "Add to Home Screen".', 'info');
    } else {
      showToast('Use your browser menu and select "Install app" or "Add to Home screen".', 'info');
    }
  };

  if (!open) return null;

  const canShowInstall = !isStandalone && (Boolean(deferredPrompt) || isIos);
  const pushLabel = pushBusy
    ? 'Updating Push…'
    : pushSubscribed
      ? 'Push Active · Disable'
      : pushPermission === 'denied'
        ? 'Push Blocked in Browser'
        : 'Enable Web Push';

  const tabs: Array<{ id: NotificationFilter; label: string; isPrivate?: boolean; unread?: number }> = [
    { id: 'all', label: 'All' },
    ...(authenticated
      ? [{ id: 'order' as const, label: 'Order Updates', isPrivate: true, unread: unreadOrders }]
      : []),
    { id: 'new_stock', label: 'New Stock' },
    { id: 'restock', label: 'Restocks' },
    { id: 'out_of_stock', label: 'Out of Stock' },
    { id: 'notice', label: 'Notice Board' },
  ];

  return (
    <div
      id="nc-customer-notif-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Store Updates and Alerts"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <div
        className="fixed inset-0 bg-[#1B1323]/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-md h-full bg-white shadow-2xl border-l border-[#431067]/15 flex flex-col">
        {/* Header matching previous Updates drawer */}
        <div className="px-5 py-3.5 sm:py-4 border-b border-[#431067]/12 bg-[#FAF7FC] space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#9A6B11]">
                Neydhal Updates
              </p>
              <h2 className="text-lg font-bold text-[#1B1323]">Orders, Stock &amp; Notices</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Updates Drawer"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#431067] hover:bg-[#431067]/8 transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-xmark text-lg" aria-hidden="true" />
            </button>
          </div>

          <div id="nc-drawer-header-actions" className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={totalUnread === 0}
              onClick={markAllRead}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition whitespace-nowrap ${
                totalUnread === 0
                  ? 'border-[#431067]/12 bg-white/60 text-[#8E7F9B] cursor-not-allowed'
                  : 'border-[#431067]/25 bg-white text-[#431067] hover:bg-[#F3EAF9] cursor-pointer'
              }`}
            >
              <i className="fa-solid fa-check text-[10px]" aria-hidden="true" />
              <span>Mark as read</span>
            </button>
            <button
              type="button"
              disabled={visibleAll.length === 0}
              onClick={clearAllNotifications}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition whitespace-nowrap ${
                visibleAll.length === 0
                  ? 'border-[#431067]/12 bg-white/60 text-[#8E7F9B] cursor-not-allowed'
                  : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-50 cursor-pointer'
              }`}
            >
              <i className="fa-regular fa-trash-can text-[10px]" aria-hidden="true" />
              <span>Clear notifications</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Underline Filter Tabs */}
          <div className="border-b border-[#431067]/12">
            <div className="flex items-center gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar">
              {tabs.map((t) => {
                const active = filter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilter(t.id)}
                    className={`py-2.5 text-xs font-semibold tracking-wide border-b-2 transition cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                      active
                        ? 'border-[#431067] text-[#431067]'
                        : 'border-transparent text-[#6E6079] hover:text-[#431067]'
                    }`}
                  >
                    {t.isPrivate && (
                      <i className="fa-solid fa-lock text-[10px] shrink-0" aria-hidden="true" />
                    )}
                    <span>{t.label}</span>
                    {t.unread && t.unread > 0 ? (
                      <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-[#431067] text-white text-[10px] font-bold leading-[16px] text-center tabular-nums">
                        {t.unread > 99 ? '99+' : t.unread}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Controls: Push / Sound / Install */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleTogglePush()}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-semibold tracking-wide transition cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60 ${
                pushSubscribed
                  ? 'bg-emerald-700 text-white hover:bg-emerald-800 border-emerald-700'
                  : 'bg-[#431067] text-white hover:bg-[#5E1C8A] border-[#431067]'
              }`}
            >
              <i className="fa-regular fa-bell text-xs shrink-0" aria-hidden="true" />
              <span>{pushLabel}</span>
            </button>

            <button
              type="button"
              aria-pressed={soundEnabled}
              onClick={handleToggleSound}
              className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-semibold tracking-wide transition cursor-pointer inline-flex items-center gap-1.5 ${
                soundEnabled
                  ? 'bg-[#F3EAF9] text-[#431067] border-[#431067]/25 hover:bg-[#E7D8F3]'
                  : 'bg-white text-[#52465C] border-[#431067]/20 hover:bg-[#FAF7FC]'
              }`}
            >
              <i
                className={`fa-solid ${soundEnabled ? 'fa-volume-high' : 'fa-volume-xmark'} text-xs shrink-0`}
                aria-hidden="true"
              />
              <span>{soundEnabled ? 'Sound On' : 'Sound Muted'}</span>
            </button>

            {canShowInstall && (
              <button
                type="button"
                onClick={() => void handleInstallApp()}
                className="min-h-[40px] px-3 py-2 rounded-lg border border-[#D4AF37] bg-[#FBF6E8] text-[#431067] hover:bg-[#F5E9C9] text-xs font-semibold tracking-wide transition cursor-pointer inline-flex items-center gap-1.5"
              >
                <i className="fa-solid fa-download text-xs shrink-0" aria-hidden="true" />
                <span>Install App</span>
              </button>
            )}
          </div>

          {/* Private Order Updates Banner */}
          {filter === 'order' && authenticated && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F8F3FC] border border-[#431067]/15 text-[11px] text-[#431067]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <i className="fa-solid fa-lock text-[10px] shrink-0" aria-hidden="true" />
                <span>Private to your signed-in account</span>
              </span>
              <Link
                to="/my-orders"
                onClick={onClose}
                className="font-semibold underline underline-offset-2 whitespace-nowrap hover:text-[#2F094B]"
              >
                My Orders &rarr;
              </Link>
            </div>
          )}

          {/* Feed Items */}
          {filter === 'order' && orderLoading && filteredItems.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#6E6079]">
              Loading your order updates…
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#6E6079]">
              {filter === 'order'
                ? 'No private order updates yet. Updates for your confirmed, packed, dispatched, cancelled, or refunded orders will appear here.'
                : filter === 'all'
                  ? 'No store updates yet. Enable Web Push to get notified as soon as new silk arrivals, restocks, out of stock updates, or notice board updates go live.'
                  : `No ${getCategoryLabel(filter).toLowerCase()} updates yet.`}
            </div>
          ) : (
            <div className="divide-y divide-[#431067]/10">
              {filteredItems.map((item) => {
                const isOrder = item.category === 'order';
                const ts = new Date(item.createdAt).getTime();
                const isUnread =
                  Number.isFinite(ts) && ts > (isOrder ? orderSeenAtMs : seenAtMs);
                const catColor =
                  item.category === 'order' || item.category === 'new_stock'
                    ? 'text-[#431067]'
                    : item.category === 'restock'
                      ? 'text-emerald-700'
                      : item.category === 'out_of_stock'
                        ? 'text-rose-700'
                        : 'text-[#9A6B11]';

                const inner = (
                  <>
                    {item.productImage ? (
                      <img
                        src={item.productImage}
                        alt={item.title}
                        loading="lazy"
                        className="w-12 h-14 rounded-md object-cover border border-[#431067]/12 shrink-0 bg-[#F3EAF9]"
                      />
                    ) : isOrder ? (
                      <div className="w-12 h-14 rounded-md border border-[#431067]/20 bg-[#F3EAF9] text-[#431067] flex items-center justify-center shrink-0">
                        <i className="fa-solid fa-box-open text-base" aria-hidden="true" />
                      </div>
                    ) : (
                      <div className="w-12 h-14 rounded-md border border-[#431067]/12 bg-[#F3EAF9] text-[#431067] flex items-center justify-center shrink-0">
                        <i className="fa-regular fa-bell text-base" aria-hidden="true" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${catColor} flex items-center flex-wrap gap-x-1`}
                      >
                        {isOrder && (
                          <i className="fa-solid fa-lock text-[9px] shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {isOrder ? 'Order Update · Private' : getCategoryLabel(item.category)}
                        </span>
                        <span className="text-[#8E7F9B]">·</span>
                        <span className="text-[#6E6079] font-medium">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                        {isUnread && <span className="text-[#9A6B11]">· New</span>}
                      </p>
                      <h4 className="mt-0.5 text-sm font-semibold text-[#1B1323] group-hover:text-[#431067] transition line-clamp-1">
                        {item.title}
                      </h4>
                      <p className="mt-0.5 text-xs text-[#52465C] leading-relaxed line-clamp-2">
                        {item.message}
                      </p>
                    </div>
                  </>
                );

                const itemClass = `flex items-start gap-3 py-3.5 px-1.5 hover:bg-[#FAF7FC] transition group ${
                  isUnread ? 'bg-[#F8F3FC]' : ''
                } ${isOrder ? 'border-l-2 border-[#431067]' : ''}`;

                const onItemClick = () => {
                  markAllRead();
                  onClose();
                };

                return isLegacyRoutePath(item.targetUrl) ? (
                  <a
                    key={item.id}
                    href={item.targetUrl}
                    onClick={onItemClick}
                    className={itemClass}
                  >
                    {inner}
                  </a>
                ) : (
                  <Link
                    key={item.id}
                    to={item.targetUrl}
                    onClick={onItemClick}
                    className={itemClass}
                  >
                    {inner}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
