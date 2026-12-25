import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useToast } from '../../context/ToastContext';
import { BRAND_LOGO_URL } from '../../lib/api';
import { AdminAnalyticsTab } from './AdminAnalyticsTab';
import { AdminInventoryTab } from './AdminInventoryTab';
import { AdminLedgerTab } from './AdminLedgerTab';
import { AdminManualInvoicesTab } from './AdminManualInvoicesTab';
import { AdminNotificationsTab } from './AdminNotificationsTab';
import { AdminOffersTab } from './AdminOffersTab';
import { AdminSettingsTab } from './AdminSettingsTab';
import { AdminShippingPackagingTab } from './AdminShippingPackagingTab';
import { AdminStaffBucketsTab } from './AdminStaffBucketsTab';
import {
  ADMIN_NOTIFS_STORAGE_KEY,
  ADMIN_SOUND_PREF_KEY,
  CONSOLE_PORTAL_KEY,
  adminApiRequest,
  clearConsoleBearerTokens,
  getFirstAllowedAdminTab,
  getPortalLoginUrl,
  isAdminTabAllowed,
  playAdminChime,
  uint8ArrayToUrlBase64,
  urlBase64ToUint8Array,
} from './adminApi';
import {
  ADMIN_TABS,
  type AdminBootstrapResponse,
  type AdminConsoleSession,
  type AdminCourier,
  type AdminGstCategory,
  type AdminNotice,
  type AdminNotificationItem,
  type AdminOrderSummary,
  type AdminProductSummary,
  type AdminStoreSettings,
  type AdminTabKey,
  type StaffBucketMember,
} from './adminTypes';

function readInitialHashTab(): AdminTabKey | null {
  const raw = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
  const normalized = raw === 'orders' ? 'staff-buckets' : raw;
  return ADMIN_TABS.some((t) => t.key === normalized) ? (normalized as AdminTabKey) : null;
}

export const AdminPortalPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [session, setSession] = useState<AdminConsoleSession | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTabKey>('notifications');
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Live bootstrap data for all native React tabs & badges
  const [orders, setOrders] = useState<AdminOrderSummary[]>([]);
  const [products, setProducts] = useState<AdminProductSummary[]>([]);
  const [categories, setCategories] = useState<{ saree?: string[]; blouse?: string[] }>({});
  const [hiddenCategories, setHiddenCategories] = useState<string[]>([]);
  const [notices, setNotices] = useState<AdminNotice[]>([]);
  const [couriers, setCouriers] = useState<AdminCourier[]>([]);
  const [gstCategories, setGstCategories] = useState<AdminGstCategory[]>([]);
  const [settings, setSettings] = useState<AdminStoreSettings>({});
  const [staffMembers, setStaffMembers] = useState<StaffBucketMember[]>([]);
  const [focusOrderId, setFocusOrderId] = useState('');
  const [focusProductId, setFocusProductId] = useState('');
  const [feedItems, setFeedItems] = useState<AdminNotificationItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(ADMIN_NOTIFS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as AdminNotificationItem[]) : [];
    } catch {
      return [];
    }
  });

  // Alert sound & Web Push state
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ADMIN_SOUND_PREF_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const [webPushSupported, setWebPushSupported] = useState<boolean>(
    typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window
  );
  const [webPushSubscribed, setWebPushSubscribed] = useState(false);
  const [webPushEndpoint, setWebPushEndpoint] = useState('');

  useEffect(() => {
    document.title = 'Admin Console — Neydhal Clothing';
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const created = !robotsMeta;
    const prevContent = robotsMeta?.content || '';
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = 'noindex, nofollow';
    return () => {
      if (created) robotsMeta?.remove();
      else if (robotsMeta) robotsMeta.content = prevContent;
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleUnauthorized = useCallback(() => {
    const loginPath = getPortalLoginUrl(session?.role);
    window.location.replace(loginPath);
  }, [session?.role]);

  // Verify authoritative server console session
  useEffect(() => {
    let active = true;
    try {
      const params = new URLSearchParams(location.search);
      const urlPortal = params.get('portal');
      if (urlPortal === 'staff' || urlPortal === 'admin') {
        window.sessionStorage.setItem(CONSOLE_PORTAL_KEY, urlPortal);
      }
    } catch {
      // ignore storage errors
    }

    const checkSession = async () => {
      try {
        const res = await adminApiRequest<AdminConsoleSession>('/api/admin/console-session');
        if (!active) return;
        if (res && res.authenticated) {
          const normalized: AdminConsoleSession = {
            ...res,
            role: res.role === 'staff' ? 'staff' : 'admin',
            isPermanent: res.role === 'admin' && Boolean(res.isPermanent),
          };
          try {
            window.sessionStorage.setItem(CONSOLE_PORTAL_KEY, normalized.role);
          } catch {
            // ignore
          }
          setSession(normalized);
          const params = new URLSearchParams(location.search);
          const qOrderId = (params.get('orderId') || '').trim();
          const qProductId = (params.get('productId') || '').trim();
          const hashTab = readInitialHashTab();
          const initialTab =
            qOrderId && isAdminTabAllowed(normalized, 'staff-buckets')
              ? 'staff-buckets'
              : qProductId && isAdminTabAllowed(normalized, 'inventory')
                ? 'inventory'
                : hashTab && isAdminTabAllowed(normalized, hashTab)
                  ? hashTab
                  : getFirstAllowedAdminTab(normalized);
          if (qOrderId) setFocusOrderId(qOrderId);
          if (qProductId) setFocusProductId(qProductId);
          setActiveTab(initialTab);
          setAuthChecked(true);
          return;
        }
      } catch {
        // fall through to redirect
      }
      if (active) {
        window.location.replace(getPortalLoginUrl());
      }
    };
    void checkSession();
    return () => {
      active = false;
    };
  }, [location.search]);

  // Load full admin bootstrap data for all native React tabs
  const loadBootstrap = useCallback(async () => {
    if (!session) return;
    try {
      const data = await adminApiRequest<AdminBootstrapResponse>('/api/admin/bootstrap', {
        roleHint: session.role,
        onUnauthorized: handleUnauthorized,
      });
      if (Array.isArray(data.orders)) setOrders(data.orders);
      if (Array.isArray(data.products)) setProducts(data.products);
      if (data.categories && typeof data.categories === 'object') setCategories(data.categories);
      if (Array.isArray(data.hiddenCategories)) setHiddenCategories(data.hiddenCategories);
      else if (Array.isArray(data.settings?.hiddenCategories)) {
        setHiddenCategories(data.settings.hiddenCategories);
      }
      if (Array.isArray(data.notices)) setNotices(data.notices);
      if (Array.isArray(data.couriers)) setCouriers(data.couriers);
      if (Array.isArray(data.gstCategories)) setGstCategories(data.gstCategories);
      if (data.settings && typeof data.settings === 'object') setSettings(data.settings);
      if (Array.isArray(data.staffBucketMembers)) setStaffMembers(data.staffBucketMembers);
      if (Array.isArray(data.notifications)) {
        setFeedItems(data.notifications);
        try {
          window.localStorage.setItem(ADMIN_NOTIFS_STORAGE_KEY, JSON.stringify(data.notifications));
        } catch {
          // ignore
        }
      }
    } catch {
      // keep existing cached data when offline or DB unreachable
    }
  }, [session, handleUnauthorized]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Check existing Web Push subscription state silently
  useEffect(() => {
    if (!session || !webPushSupported) return;
    let active = true;
    const inspectPush = async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration('/admin-alert-sw.js');
        if (!reg?.pushManager) return;
        const sub = await reg.pushManager.getSubscription();
        if (active && sub) {
          setWebPushSubscribed(true);
          setWebPushEndpoint(sub.endpoint || '');
        }
      } catch {
        // ignore
      }
    };
    void inspectPush();
    return () => {
      active = false;
    };
  }, [session, webPushSupported]);

  const handleEnablePush = useCallback(async () => {
    if (!session) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setWebPushSupported(false);
      showToast('Web Push is not supported on this browser.', 'error');
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast('Notification permission was not granted.', 'error');
        return;
      }
      const reg =
        (await navigator.serviceWorker.register('/admin-alert-sw.js')) ||
        (await navigator.serviceWorker.ready);
      const readyReg = (await navigator.serviceWorker.ready) || reg;
      let sub = await readyReg.pushManager.getSubscription();
      const query = sub?.endpoint ? `?endpoint=${encodeURIComponent(sub.endpoint)}` : '';
      const cfg = await adminApiRequest<{ publicKey?: string }>(`/api/admin/push/config${query}`, {
        roleHint: session.role,
        onUnauthorized: handleUnauthorized,
      });
      if (!cfg.publicKey) {
        throw new Error('Server push configuration unavailable.');
      }
      const expectedKey = cfg.publicKey.trim();
      if (sub?.options?.applicationServerKey) {
        const currentKey = uint8ArrayToUrlBase64(sub.options.applicationServerKey);
        if (currentKey && currentKey !== expectedKey) {
          await sub.unsubscribe().catch(() => {});
          sub = null;
        }
      }
      if (!sub) {
        const keyBytes = urlBase64ToUint8Array(expectedKey);
        sub = await readyReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes as BufferSource,
        });
      }
      const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : JSON.parse(JSON.stringify(sub));
      await adminApiRequest('/api/admin/push/subscribe', {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized: handleUnauthorized,
        body: { subscription: subJson },
      });
      setWebPushSubscribed(true);
      setWebPushEndpoint(sub.endpoint || '');
      showToast('Background Web Push enabled for this device.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not enable Web Push.', 'error');
    }
  }, [session, handleUnauthorized, showToast]);

  const handleDisablePush = useCallback(async () => {
    if (!session) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const endpoint = sub?.endpoint || webPushEndpoint;
      if (sub) await sub.unsubscribe().catch(() => {});
      if (endpoint) {
        await adminApiRequest('/api/admin/push/unsubscribe', {
          method: 'POST',
          roleHint: session.role,
          onUnauthorized: handleUnauthorized,
          body: { endpoint },
        }).catch(() => {});
      }
      setWebPushSubscribed(false);
      setWebPushEndpoint('');
      showToast('Background Web Push unsubscribed on this device.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not unsubscribe push.', 'error');
    }
  }, [session, webPushEndpoint, handleUnauthorized, showToast]);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      window.localStorage.setItem(ADMIN_SOUND_PREF_KEY, next ? 'on' : 'off');
    } catch {
      // ignore
    }
    if (next) playAdminChime();
    showToast(next ? 'Alert sounds enabled.' : 'Alert sounds muted.', 'info');
  };

  const handleLogout = async () => {
    const isStaff = session?.role === 'staff';
    const endpoint = isStaff ? '/api/staff/auth/logout' : '/api/admin/auth/logout';
    const loginPath = isStaff ? '/staff-login' : '/admin-login';
    try {
      await adminApiRequest(endpoint, { method: 'POST', body: {}, roleHint: session?.role });
    } catch {
      // ignore
    }
    clearConsoleBearerTokens();
    try {
      window.sessionStorage.removeItem(CONSOLE_PORTAL_KEY);
    } catch {
      // ignore
    }
    window.location.replace(loginPath);
  };

  const handleSelectTab = (tabKey: AdminTabKey) => {
    setActiveTab(tabKey);
    navigate(`/admin#${tabKey}`, { replace: true });
  };

  const allowedTabs = useMemo(
    () => ADMIN_TABS.filter((t) => isAdminTabAllowed(session, t.key)),
    [session]
  );

  const unreadNotifCount = useMemo(
    () => feedItems.filter((n) => !n.read).length,
    [feedItems]
  );

  if (!authChecked || !session) {
    return (
      <div className="min-h-screen bg-ivory flex items-center justify-center p-6">
        <div className="bg-white border border-stonewarm rounded-2xl shadow-sm px-8 py-10 text-center space-y-3">
          <i className="fa-solid fa-spinner fa-spin text-2xl text-[#431067]" aria-hidden="true" />
          <p className="text-sm font-medium text-stone-700">Verifying admin console session…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-ivory text-[#1B1224] overflow-x-hidden">
      {isOffline && (
        <div
          role="status"
          className="fixed top-0 inset-x-0 z-[60] bg-[#1B1323] text-white text-xs py-2 px-4 text-center border-b border-gold-soft/40"
        >
          Offline mode · Cached Admin shell loaded. Reconnect to sync orders, stock, and Web Push updates.
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-40 bg-[#431067] border-b border-[#5D1B8C] text-white">
        <div className="w-full lg:max-w-[97%] 2xl:max-w-[95%] mx-auto px-3 sm:px-6 lg:px-8 min-h-[72px] sm:min-h-20 py-2 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            to="/admin"
            className="min-w-0 inline-flex items-center gap-2.5 sm:gap-3 font-display text-lg sm:text-2xl font-semibold tracking-tight text-white"
          >
            <img
              src={BRAND_LOGO_URL}
              alt="Neydhal Clothing logo"
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white p-1 object-contain shrink-0 ring-2 ring-gold-soft/85 shadow-md"
            />
            <span className="truncate">Neydhal Clothing</span>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#561883] border border-white/20 text-[11px] sm:text-xs font-medium text-ivory max-w-[140px] sm:max-w-none">
              <i className="fa-solid fa-user-shield text-gold-soft text-[11px] shrink-0" aria-hidden="true" />
              <span className="truncate">{session.displayName || session.username || 'Admin'}</span>
            </span>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sign Out"
              aria-label="Sign Out"
              className="inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 text-[#431067] bg-white hover:bg-sand rounded-lg shadow-sm transition-colors cursor-pointer shrink-0"
            >
              <i className="fa-solid fa-right-from-bracket text-xs sm:text-sm" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="border-t border-[#5D1B8C]/80 bg-[#360B56]">
          <div className="w-full lg:max-w-[97%] 2xl:max-w-[95%] mx-auto px-2.5 sm:px-6 lg:px-8 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <span className="text-[11px] font-medium text-ivory/80 inline-flex items-center gap-1.5">
              <i className="fa-solid fa-bell-concierge text-gold-soft text-[11px]" aria-hidden="true" />
              <span>React Admin Console · {session.role === 'staff' ? 'Staff Portal' : 'Admin Portal'}</span>
            </span>
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <Link
                to="/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-gold-soft/50 text-[11px] sm:text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                <i className="fa-solid fa-arrow-up-right-from-square text-gold-soft text-[11px]" aria-hidden="true" />
                <span>Storefront</span>
              </Link>
              <button
                type="button"
                onClick={handleToggleSound}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#561883] hover:bg-[#67219A] border border-white/20 text-[11px] sm:text-xs font-medium text-ivory transition-colors cursor-pointer"
              >
                <i
                  className={`fa-solid ${soundEnabled ? 'fa-volume-high' : 'fa-volume-xmark'} text-gold-soft text-[11px]`}
                  aria-hidden="true"
                />
                <span>{soundEnabled ? 'Sound On' : 'Sound Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTab('notifications')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#561883] hover:bg-[#67219A] border border-white/20 text-[11px] sm:text-xs font-medium text-ivory transition-colors cursor-pointer"
              >
                <i className="fa-solid fa-bell text-gold-soft text-[11px]" aria-hidden="true" />
                <span>Alerts</span>
                {unreadNotifCount > 0 && (
                  <span className="min-w-[16px] h-4 px-1 rounded-full bg-gold-soft text-[#2F094B] text-[9px] font-bold leading-4 text-center tabular-nums">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full lg:max-w-[97%] 2xl:max-w-[95%] mx-auto px-2.5 sm:px-6 lg:px-8 py-5 sm:py-8 pb-24 lg:pb-10 space-y-6">
        {/* Tabs */}
        <div className="lg:pb-4 lg:border-b lg:border-stonewarm">
          <div
            className="flex flex-wrap items-center p-1 bg-sand border border-stonewarm rounded-xl gap-1"
            role="tablist"
            aria-label="Admin Console Sections"
          >
            {allowedTabs.map((tab) => {
              const selected = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectTab(tab.key)}
                  className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    selected
                      ? 'font-semibold bg-[#431067] text-white shadow-sm'
                      : 'font-medium text-stone-700 hover:text-[#431067]'
                  }`}
                >
                  <i className={`${tab.icon} text-xs`} aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.migrated && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                        selected ? 'bg-gold-soft text-[#2F094B]' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      React
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Tab Content */}
        {activeTab === 'staff-buckets' && (
          <AdminStaffBucketsTab
            session={session}
            orders={orders}
            couriers={couriers}
            staffMembers={staffMembers}
            orderDeletionLocked={Boolean(settings.orderDeletionLocked)}
            focusOrderId={focusOrderId}
            onClearFocusOrder={() => setFocusOrderId('')}
            onRefresh={loadBootstrap}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {activeTab === 'inventory' && (
          <AdminInventoryTab
            session={session}
            products={products}
            categories={categories}
            hiddenCategories={hiddenCategories}
            gstCategories={gstCategories}
            focusProductId={focusProductId}
            onClearFocusProduct={() => setFocusProductId('')}
            onRefresh={loadBootstrap}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {activeTab === 'offers' && (
          <AdminOffersTab
            session={session}
            products={products}
            onRefresh={loadBootstrap}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {activeTab === 'analytics' && (
          <AdminAnalyticsTab
            session={session}
            orders={orders}
            products={products}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {activeTab === 'manual-invoices' && (
          <AdminManualInvoicesTab
            session={session}
            sellerTaxProfile={settings.sellerTaxProfile}
            onUnauthorized={handleUnauthorized}
          />
        )}

        {activeTab === 'shipping-packaging' && (
          <AdminShippingPackagingTab
            session={session}
            onUnauthorized={handleUnauthorized}
            onRefreshStoreSettings={loadBootstrap}
          />
        )}

        {activeTab === 'settings' && (
          <AdminSettingsTab
            session={session}
            settings={settings}
            notices={notices}
            couriers={couriers}
            gstCategories={gstCategories}
            onRefresh={loadBootstrap}
            onUnauthorized={handleUnauthorized}
            onOpenShippingPackaging={
              isAdminTabAllowed(session, 'shipping-packaging')
                ? () => handleSelectTab('shipping-packaging')
                : undefined
            }
          />
        )}

        {activeTab === 'notifications' && (
          <AdminNotificationsTab
            session={session}
            orders={orders}
            products={products}
            feedItems={feedItems}
            onFeedItemsChange={setFeedItems}
            soundEnabled={soundEnabled}
            onToggleSound={handleToggleSound}
            webPushSubscribed={webPushSubscribed}
            webPushSupported={webPushSupported}
            webPushEndpoint={webPushEndpoint}
            onEnablePush={handleEnablePush}
            onDisablePush={handleDisablePush}
            onUnauthorized={handleUnauthorized}
            onOpenOrder={(orderId) => {
              if (isAdminTabAllowed(session, 'staff-buckets')) {
                setFocusOrderId(orderId);
                handleSelectTab('staff-buckets');
              }
            }}
            onOpenProduct={(productId) => {
              if (isAdminTabAllowed(session, 'inventory')) {
                setFocusProductId(productId);
                handleSelectTab('inventory');
              }
            }}
          />
        )}

        {activeTab === 'ledger' && (
          <AdminLedgerTab session={session} onUnauthorized={handleUnauthorized} />
        )}
      </main>

      <footer className="border-t border-[#5D1B8C] bg-[#431067] text-ivory">
        <div className="w-full lg:max-w-[97%] 2xl:max-w-[95%] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-ivory/80">
          <span>&copy; 2026 Neydhal Clothing. Admin Console.</span>
          <span>
            Developed by <strong className="font-bold text-white">Neydhal Clothing IT Team</strong>
          </span>
        </div>
      </footer>
    </div>
  );
};
