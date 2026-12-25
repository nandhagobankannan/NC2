import React, { useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  ADMIN_NOTIFS_STORAGE_KEY,
  adminApiRequest,
  formatAdminTimestamp,
  formatInrPlain,
  playAdminChime,
} from './adminApi';
import type {
  AdminConsoleSession,
  AdminNotificationItem,
  AdminOrderSummary,
  AdminProductSummary,
} from './adminTypes';

interface AdminNotificationsTabProps {
  session: AdminConsoleSession;
  orders: AdminOrderSummary[];
  products: AdminProductSummary[];
  feedItems: AdminNotificationItem[];
  onFeedItemsChange: (next: AdminNotificationItem[]) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  webPushSubscribed: boolean;
  webPushSupported: boolean;
  webPushEndpoint: string;
  onEnablePush: () => Promise<void>;
  onDisablePush: () => Promise<void>;
  onUnauthorized: () => void;
  onOpenOrder?: (orderId: string) => void;
  onOpenProduct?: (productId: string) => void;
}

type NotifFilter = 'ALL' | 'order' | 'restock' | 'feed';

function isOrderPaid(order: AdminOrderSummary): boolean {
  return order.paymentStatus === 'Paid' || Boolean(order.paidAt);
}

function getEffectiveOrderStatus(order: AdminOrderSummary): string {
  return String(order.orderStatus || 'New');
}

export const AdminNotificationsTab: React.FC<AdminNotificationsTabProps> = ({
  session,
  orders,
  products,
  feedItems,
  onFeedItemsChange,
  soundEnabled,
  onToggleSound,
  webPushSubscribed,
  webPushSupported,
  webPushEndpoint,
  onEnablePush,
  onDisablePush,
  onUnauthorized,
  onOpenOrder,
  onOpenProduct,
}) => {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<NotifFilter>('ALL');
  const [pushBusy, setPushBusy] = useState(false);

  const isIosBrowser = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const isIos = /iPad|iPhone|iPod/i.test(navigator.userAgent);
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    return isIos && !isStandalone;
  }, []);

  const { orderAlerts, restockAlerts } = useMemo(() => {
    const nextOrderAlerts: AdminNotificationItem[] = [];
    const nextRestockAlerts: AdminNotificationItem[] = [];

    orders.forEach((order) => {
      const status = getEffectiveOrderStatus(order);
      const paid = isOrderPaid(order);
      const payStatus = paid ? 'Paid' : order.paymentStatus || 'Pending';
      const items = Array.isArray(order.items) ? order.items : [];
      const itemsBrief = items
        .slice(0, 2)
        .map(
          (it) =>
            `${it.sku || it.title || 'Item'}${it.category === 'saree' ? '' : ` (${it.size || 'Std'})`} ×${Number(it.quantity) || 1}`
        )
        .join(', ');
      const moreSuffix = items.length > 2 ? ` +${items.length - 2} more` : '';

      if (!paid && status === 'New' && payStatus === 'Pending') {
        nextOrderAlerts.push({
          id: `live-order-new-${order.id}`,
          category: 'order',
          severity: 'primary',
          badge: 'New Order',
          title: `${order.orderNumber || 'NC-ORD'} · ${order.customerName || 'Customer'} (₹${formatInrPlain(order.subtotal)})`,
          message: `Awaiting payment confirmation · ${itemsBrief}${moreSuffix}`,
          ctaLabel: 'Review Order',
          taskType: 'order_review',
          orderId: order.id,
          createdAt: order.createdAt || '',
        });
      } else if (
        !paid &&
        (payStatus === 'Link Sent' || status === 'Payment Sent') &&
        status !== 'Cancelled' &&
        status !== 'Refunded'
      ) {
        nextOrderAlerts.push({
          id: `live-order-pay-${order.id}`,
          category: 'order',
          severity: 'amber',
          badge: 'Payment Pending',
          title: `${order.orderNumber || 'NC-ORD'} · Awaiting Payment (₹${formatInrPlain(order.subtotal)})`,
          message: `${order.customerName || 'Customer'} · Verify Razorpay Payment ID or UTR if paid`,
          ctaLabel: 'Confirm & Mark Paid',
          taskType: 'order_mark_paid',
          orderId: order.id,
          createdAt: order.lastPaymentRequestedAt || order.createdAt || '',
        });
      } else if (
        (status === 'Confirmed' || status === 'ToBePacked' || status === 'PackedReady') &&
        paid
      ) {
        nextOrderAlerts.push({
          id: `live-order-dispatch-${order.id}`,
          category: 'order',
          severity: 'emerald',
          badge:
            status === 'PackedReady'
              ? 'Packed & Ready'
              : status === 'ToBePacked'
                ? 'Yet to be Packed'
                : 'Ready to Dispatch',
          title: `${order.orderNumber || 'NC-ORD'} · ${
            status === 'PackedReady'
              ? 'Packed & Ready to Dispatch (Pending Dispatch)'
              : status === 'ToBePacked'
                ? 'Yet to be packed (Pending Dispatch)'
                : 'Confirmed & Paid (Pending Dispatch)'
          }`,
          message: `${order.customerName || 'Customer'}${order.deliveryState ? ` (${order.deliveryState})` : ''} · ${itemsBrief}${moreSuffix}`,
          ctaLabel: 'Assign Courier & Dispatch',
          taskType: 'order_dispatch',
          orderId: order.id,
          createdAt: order.paidAt || order.createdAt || '',
        });
      } else if (
        status === 'Cancelled' &&
        payStatus !== 'Refunded' &&
        (!order.refundDetails || !order.refundDetails.refundedAt)
      ) {
        nextOrderAlerts.push({
          id: `live-order-refund-${order.id}`,
          category: 'order',
          severity: 'rose',
          badge: 'Refund Pending',
          title: `${order.orderNumber || 'NC-ORD'} · Process Refund (₹${formatInrPlain(order.subtotal)})`,
          message: `${order.customerName || 'Customer'} · ${order.cancellationReason || 'Order cancelled'}`,
          ctaLabel: 'Process Refund',
          taskType: 'order_refund',
          orderId: order.id,
          createdAt: order.cancelledAt || order.createdAt || '',
        });
      }
    });

    products.forEach((prod) => {
      const isOut = Boolean(prod.out_of_stock) || prod.stock_quantity <= 0;
      if (isOut) {
        nextRestockAlerts.push({
          id: `live-restock-oos-${prod.id}`,
          category: 'restock',
          severity: 'rose',
          badge: 'Out of Stock',
          title: `${prod.sku} · ${prod.title}`,
          message: `${prod.category === 'saree' ? 'Saree' : 'Blouse'} · ${prod.subcategory} is currently Out of Stock (${prod.stock_quantity} units left).`,
          ctaLabel: 'Restock Item',
          taskType: 'product_restock',
          productId: prod.id,
        });
        return;
      }
      if (prod.category === 'blouse') {
        const sizes = Array.isArray(prod.sizes) ? prod.sizes : [];
        const zeroSizes = sizes.filter((sz) => prod.size_stock && Number(prod.size_stock[sz]) <= 0);
        const lowSizes = sizes.filter((sz) => prod.size_stock && Number(prod.size_stock[sz]) === 1);
        if (prod.stock_quantity <= 1 || zeroSizes.length > 0 || lowSizes.length > 0) {
          const parts: string[] = [];
          if (zeroSizes.length > 0) parts.push(`0 in ${zeroSizes.join(', ')}`);
          if (lowSizes.length > 0) parts.push(`Low (1 left) in ${lowSizes.join(', ')}`);
          if (parts.length === 0) parts.push(`Only ${prod.stock_quantity} total left`);
          nextRestockAlerts.push({
            id: `live-restock-low-${prod.id}`,
            category: 'restock',
            severity: 'amber',
            badge: 'Low Stock',
            title: `${prod.sku} · ${prod.title}`,
            message: `${prod.subcategory} · ${parts.join(' · ')} (Total: ${prod.stock_quantity})`,
            ctaLabel: 'Update Stock',
            taskType: 'product_restock',
            productId: prod.id,
          });
        }
      }
    });

    return { orderAlerts: nextOrderAlerts, restockAlerts: nextRestockAlerts };
  }, [orders, products]);

  const unreadCount = useMemo(
    () => feedItems.filter((n) => !n.read).length,
    [feedItems]
  );

  const visibleTasks = useMemo(() => {
    if (filter === 'feed') return [];
    if (filter === 'order') return orderAlerts;
    if (filter === 'restock') return restockAlerts;
    return [...orderAlerts, ...restockAlerts];
  }, [filter, orderAlerts, restockAlerts]);

  const visibleFeed = useMemo(() => {
    if (filter === 'order') return feedItems.filter((n) => n.category === 'order');
    if (filter === 'restock') return feedItems.filter((n) => n.category === 'restock');
    return feedItems;
  }, [filter, feedItems]);

  const persistFeed = (next: AdminNotificationItem[]) => {
    onFeedItemsChange(next);
    try {
      window.localStorage.setItem(ADMIN_NOTIFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleMarkAllRead = () => {
    const next = feedItems.map((n) => ({ ...n, read: true }));
    persistFeed(next);
    adminApiRequest('/api/admin/notifications/read-all', {
      method: 'PATCH',
      roleHint: session.role,
      onUnauthorized,
    }).catch(() => {});
    showToast('All activity updates marked as read.', 'success');
  };

  const handleClearRead = () => {
    const next = feedItems.filter((n) => !n.read);
    persistFeed(next);
    adminApiRequest('/api/admin/notifications', {
      method: 'DELETE',
      roleHint: session.role,
      onUnauthorized,
    }).catch(() => {});
    showToast('Cleared read updates.', 'success');
  };

  const handleTestAlert = async (delayMs: number) => {
    if (soundEnabled) playAdminChime();
    const tag = `nc-push-test-${Date.now()}`;
    if (webPushSubscribed) {
      if (delayMs > 0) {
        showToast(
          'Minimize or close the browser now — true Web Push will arrive in 5 seconds.',
          'info'
        );
      }
      try {
        await adminApiRequest('/api/admin/push/test', {
          method: 'POST',
          roleHint: session.role,
          onUnauthorized,
          body: { delayMs, endpoint: webPushEndpoint, tag },
        });
        if (delayMs === 0) showToast('Dispatched test Web Push alert.', 'success');
        return;
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Background Web Push test failed — showing local test alert.',
          'error'
        );
      }
    }
    if (delayMs > 0) {
      showToast('Test alert will chime in 5 seconds.', 'info');
      window.setTimeout(() => {
        if (soundEnabled) playAdminChime();
        showToast('Background Order Alert · NC-ORD-TEST', 'info');
      }, delayMs);
    } else {
      showToast('Test Order Notification · NC-ORD-TEST', 'info');
    }
  };

  const openTaskInConsole = (notif: AdminNotificationItem) => {
    if (notif.orderId) {
      if (onOpenOrder) onOpenOrder(notif.orderId);
      else window.location.href = `/admin?orderId=${encodeURIComponent(notif.orderId)}#staff-buckets`;
    } else if (notif.productId) {
      if (onOpenProduct) onOpenProduct(notif.productId);
      else window.location.href = `/admin?productId=${encodeURIComponent(notif.productId)}#inventory`;
    }
  };

  const permissionStatus =
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';

  const renderCard = (notif: AdminNotificationItem, isFeedItem: boolean) => {
    const isUnread = isFeedItem && !notif.read;
    const iconClass =
      notif.category === 'restock'
        ? notif.severity === 'rose'
          ? 'fa-box-open text-rose-700 bg-rose-50 border-rose-200'
          : 'fa-triangle-exclamation text-amber-700 bg-amber-50 border-amber-200'
        : notif.taskType === 'order_dispatch'
          ? 'fa-truck-fast text-emerald-700 bg-emerald-50 border-emerald-200'
          : notif.taskType === 'order_refund'
            ? 'fa-rotate-left text-rose-700 bg-rose-50 border-rose-200'
            : 'fa-receipt text-[#431067] bg-white border-stonewarm';

    const badgeClass =
      notif.severity === 'rose'
        ? 'bg-rose-100 text-rose-800 border-rose-200'
        : notif.severity === 'amber'
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : notif.severity === 'emerald'
            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
            : 'bg-[#431067] text-white border-[#431067]';

    const badgeLabel =
      notif.badge || (notif.category === 'restock' ? 'Restock Alert' : 'Order Update');
    const timeText = notif.createdAt ? formatAdminTimestamp(notif.createdAt) : '';

    return (
      <button
        key={notif.id}
        type="button"
        onClick={() => openTaskInConsole(notif)}
        className={`w-full text-left rounded-xl border p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] ${
          isUnread
            ? 'bg-sand/55 border-[#431067]/40 hover:border-[#431067] shadow-sm'
            : 'bg-ivory/70 border-stonewarm hover:bg-sand/40 hover:border-[#431067]/50'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${iconClass}`}
          >
            <i className={`fa-solid ${iconClass.split(' ')[0]} text-sm`} aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border ${badgeClass}`}
              >
                {badgeLabel}
              </span>
              {isUnread && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-gold-soft text-[#2F094B]">
                  New
                </span>
              )}
              {timeText && (
                <span className="text-[11px] font-mono text-stone-500">{timeText}</span>
              )}
            </div>
            <p className="text-sm font-semibold text-stone-900">{notif.title}</p>
            <p className="text-xs text-stone-600">{notif.message}</p>
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#431067] shrink-0 self-end sm:self-center">
          <span>{notif.ctaLabel || 'Open Task'}</span>
          <i className="fa-solid fa-arrow-right text-[10px]" aria-hidden="true" />
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Action Center
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Notifications &amp; Alerts
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Click any order alert, restock alert, or activity update below to jump straight to that task.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-check-double text-[11px]" aria-hidden="true" />
              <span>Mark All Read</span>
            </button>
            <button
              type="button"
              onClick={handleClearRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
            >
              <i className="fa-regular fa-trash-can text-[11px]" aria-hidden="true" />
              <span>Clear Read Feed</span>
            </button>
          </div>
        </div>

        {/* Web Push & Sound Controls */}
        <div className="bg-ivory border border-stonewarm rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-stone-900 inline-flex items-center gap-1.5">
                <i className="fa-solid fa-bell text-[#431067]" aria-hidden="true" />
                <span>Background Web Push &amp; Sound Alerts</span>
              </span>
              <span
                className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border ${
                  webPushSubscribed
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : permissionStatus === 'denied'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {webPushSubscribed
                  ? 'Push Active'
                  : permissionStatus === 'denied'
                    ? 'Permission Blocked'
                    : !webPushSupported
                      ? 'Unsupported'
                      : 'Permission Needed'}
              </span>
            </div>
            <p className="text-xs text-stone-600">
              Enable Web Push notifications so new orders and stock alerts wake your device even when the browser is minimized, suspended, or closed.
            </p>
            {isIosBrowser && (
              <p className="text-[11px] font-medium text-[#431067] bg-sand/70 border border-[#431067]/20 rounded-lg px-2.5 py-1.5">
                <i className="fa-solid fa-mobile-screen-button mr-1" aria-hidden="true" />
                On iPhone/iPad, tap <strong>Share &rarr; Add to Home Screen</strong> and open Neydhal Admin from your Home Screen icon to enable background Web Push alerts.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={pushBusy || !webPushSupported}
              onClick={async () => {
                setPushBusy(true);
                try {
                  await onEnablePush();
                } finally {
                  setPushBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#561883] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-bell text-[11px]" aria-hidden="true" />
              <span>{webPushSubscribed ? 'Refresh Push' : 'Enable Web Push'}</span>
            </button>
            {webPushSubscribed && (
              <button
                type="button"
                disabled={pushBusy}
                onClick={async () => {
                  setPushBusy(true);
                  try {
                    await onDisablePush();
                  } finally {
                    setPushBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer"
              >
                <i className="fa-regular fa-bell-slash text-[11px]" aria-hidden="true" />
                <span>Unsubscribe Device</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleSound}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-white hover:bg-sand border border-[#431067]/25 rounded-lg transition-colors cursor-pointer"
            >
              <i
                className={`fa-solid ${soundEnabled ? 'fa-volume-high' : 'fa-volume-xmark'} text-[11px]`}
                aria-hidden="true"
              />
              <span>Sound: {soundEnabled ? 'On' : 'Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleTestAlert(0)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-play text-[10px]" aria-hidden="true" />
              <span>Test Alert</span>
            </button>
            <button
              type="button"
              onClick={() => void handleTestAlert(5000)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
            >
              <i className="fa-regular fa-clock text-[11px]" aria-hidden="true" />
              <span>Test Push in 5s</span>
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-xs font-medium text-stone-500">Order Action Alerts</p>
            <p className="mt-1 text-2xl font-bold text-[#431067] tabular-nums">
              {orderAlerts.length}
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              New, payment pending, dispatch &amp; refunds
            </p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-xs font-medium text-stone-500">Restock Alerts</p>
            <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
              {restockAlerts.length}
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              Out-of-stock &amp; low-stock catalog items
            </p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-xs font-medium text-stone-500">Unread Activity Updates</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">{unreadCount}</p>
            <p className="mt-0.5 text-[11px] text-stone-500">
              Recent orders, stock deductions &amp; alerts
            </p>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-stonewarm/70">
          {(
            [
              { key: 'ALL', label: 'All Notifications' },
              { key: 'order', label: 'Order Alerts' },
              { key: 'restock', label: 'Restock Alerts' },
              { key: 'feed', label: 'Activity Feed' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={
                filter === item.key
                  ? 'px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#431067] text-white shadow-sm transition-colors cursor-pointer'
                  : 'px-3.5 py-1.5 text-xs font-medium rounded-lg bg-ivory text-stone-700 border border-stonewarm hover:border-[#431067] transition-colors cursor-pointer'
              }
            >
              {item.label}
            </button>
          ))}
        </div>
      </section>

      {visibleTasks.length > 0 && (
        <section className="bg-white border border-stonewarm rounded-xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Actionable Order &amp; Restock Tasks
            </h2>
            <span className="text-[11px] text-stone-500">
              Click any notification to open that task
            </span>
          </div>
          <div className="space-y-2.5">{visibleTasks.map((n) => renderCard(n, false))}</div>
        </section>
      )}

      {visibleFeed.length > 0 && (
        <section className="bg-white border border-stonewarm rounded-xl p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Recent Updates &amp; Stock Deduction Log
            </h2>
            <span className="text-[11px] text-stone-500">
              Click any update to view order or item
            </span>
          </div>
          <div className="space-y-2.5">{visibleFeed.map((n) => renderCard(n, true))}</div>
        </section>
      )}

      {visibleTasks.length === 0 && visibleFeed.length === 0 && (
        <div className="bg-white border border-stonewarm rounded-xl p-10 text-center space-y-2">
          <div className="w-12 h-12 rounded-full bg-sand text-[#431067] flex items-center justify-center mx-auto">
            <i className="fa-regular fa-bell-slash text-lg" aria-hidden="true" />
          </div>
          <h3 className="font-display text-lg font-semibold text-stone-900">All Caught Up</h3>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            There are no matching order notifications or restock alerts right now.
          </p>
        </div>
      )}
    </div>
  );
};
