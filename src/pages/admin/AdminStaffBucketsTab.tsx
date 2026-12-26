import React, { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  adminApiRequest,
  adminDownloadFile,
  downloadCsvFile,
  formatAdminTimestamp,
  formatInrPlain,
  getOrderEffectiveStage,
  hasAdminPerm,
  type OrderStageKey,
} from './adminApi';
import {
  getCourierEmail,
  getCourierPhone,
  getCourierTrackingUrl,
  resolveCourierTrackingLink,
  type AdminConsoleSession,
  type AdminCourier,
  type AdminOrderSummary,
  type StaffBucketMember,
} from './adminTypes';
import { AdminOrderDetailModal } from './AdminOrderDetailModal';

interface AdminStaffBucketsTabProps {
  session: AdminConsoleSession;
  orders: AdminOrderSummary[];
  couriers: AdminCourier[];
  staffMembers: StaffBucketMember[];
  orderDeletionLocked: boolean;
  focusOrderId?: string;
  onClearFocusOrder?: () => void;
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
}

const STAGE_META: Array<{
  key: OrderStageKey;
  label: string;
  sublabel: string;
  badgeClass: string;
}> = [
  {
    key: 'All',
    label: 'All Orders',
    sublabel: 'Total queue',
    badgeClass: 'bg-sand text-[#431067] border-stonewarm',
  },
  {
    key: 'New',
    label: 'New / Pending',
    sublabel: 'Awaiting payment',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    key: 'Confirmed',
    label: 'Confirmed & Paid',
    sublabel: 'Ready to pack',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  {
    key: 'ToBePacked',
    label: 'To be packed',
    sublabel: 'Yet to be packed',
    badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  {
    key: 'PackedReady',
    label: 'Packed and Ready to Dispatch',
    sublabel: 'Ready for courier',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  {
    key: 'Dispatched',
    label: 'Dispatched',
    sublabel: 'In transit',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  {
    key: 'Cancelled',
    label: 'Cancelled / Refunded',
    sublabel: 'Closed orders',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
];

export const AdminStaffBucketsTab: React.FC<AdminStaffBucketsTabProps> = ({
  session,
  orders,
  couriers,
  staffMembers,
  orderDeletionLocked,
  focusOrderId,
  onClearFocusOrder,
  onRefresh,
  onUnauthorized,
}) => {
  const { showToast } = useToast();
  const [bucketScope, setBucketScope] = useState<string>('ALL');
  const [stageFilter, setStageFilter] = useState<OrderStageKey>('All');
  const [search, setSearch] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [pdfBusyKey, setPdfBusyKey] = useState<string | null>(null);

  // Inline modals state
  const [dispatchOrder, setDispatchOrder] = useState<AdminOrderSummary | null>(null);
  const [dispatchCourierId, setDispatchCourierId] = useState('');
  const [dispatchCourierName, setDispatchCourierName] = useState('');
  const [dispatchAwb, setDispatchAwb] = useState('');
  const [dispatchTrackingLink, setDispatchTrackingLink] = useState('');
  const [dispatchSupportPhone, setDispatchSupportPhone] = useState('');
  const [dispatchSupportEmail, setDispatchSupportEmail] = useState('');
  const [dispatchAddress, setDispatchAddress] = useState('');

  const [markPaidOrder, setMarkPaidOrder] = useState<AdminOrderSummary | null>(null);
  const [markPaidMode, setMarkPaidMode] = useState('UPI / Razorpay');
  const [markPaidUtr, setMarkPaidUtr] = useState('');

  const [cancelOrder, setCancelOrder] = useState<AdminOrderSummary | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const [refundOrder, setRefundOrder] = useState<AdminOrderSummary | null>(null);
  const [refundType, setRefundType] = useState<'full' | 'partial'>('full');
  const [refundSpeed, setRefundSpeed] = useState<'normal' | 'instant'>('normal');
  const [refundIncludeDelivery, setRefundIncludeDelivery] = useState(true);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const canWriteOrders = Boolean(session.isPermanent || hasAdminPerm(session, 'staff_buckets', 'write'));
  const canDeleteOrders = Boolean(
    (session.isPermanent || hasAdminPerm(session, 'order_deletion', 'write')) && !orderDeletionLocked
  );

  const selectedOrder = useMemo(
    () => (selectedOrderId ? orders.find((o) => o.id === selectedOrderId) || null : null),
    [orders, selectedOrderId]
  );

  useEffect(() => {
    if (focusOrderId) {
      const target = orders.find((o) => o.id === focusOrderId || o.orderNumber === focusOrderId);
      if (target) {
        setBucketScope('ALL');
        setStageFilter('All');
        setSearch(target.orderNumber || target.id);
        setSelectedOrderId(target.id);
      }
    }
  }, [focusOrderId, orders]);

  const bucketFilteredOrders = useMemo(() => {
    if (bucketScope === 'ALL') return orders;
    if (bucketScope === 'MINE') {
      return orders.filter((o) => String(o.assignedStaffId || '') === String(session.actorId || ''));
    }
    if (bucketScope === 'UNASSIGNED') {
      return orders.filter((o) => !o.assignedStaffId);
    }
    return orders.filter((o) => String(o.assignedStaffId || '') === bucketScope);
  }, [orders, bucketScope, session.actorId]);

  const stageCounts = useMemo(() => {
    const counts: Record<OrderStageKey, { count: number; total: number }> = {
      All: { count: 0, total: 0 },
      New: { count: 0, total: 0 },
      Confirmed: { count: 0, total: 0 },
      ToBePacked: { count: 0, total: 0 },
      PackedReady: { count: 0, total: 0 },
      Dispatched: { count: 0, total: 0 },
      Cancelled: { count: 0, total: 0 },
    };
    bucketFilteredOrders.forEach((o) => {
      const amt = Number(o.subtotal) || 0;
      const st = getOrderEffectiveStage(o);
      counts.All.count += 1;
      counts.All.total += amt;
      counts[st].count += 1;
      counts[st].total += amt;
    });
    return counts;
  }, [bucketFilteredOrders]);

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bucketFilteredOrders
      .filter((o) => stageFilter === 'All' || getOrderEffectiveStage(o) === stageFilter)
      .filter((o) => {
        if (!q) return true;
        const hay = [
          o.orderNumber,
          o.invoiceNumber,
          o.id,
          o.customerName,
          o.customerPhone,
          o.customerPhoneWa,
          o.customerEmail,
          o.cityName,
          o.deliveryState,
          o.pincode,
          o.dispatchDetails?.awbNumber,
          o.dispatchDetails?.courierName,
          ...(Array.isArray(o.items) ? o.items.flatMap((i) => [i.sku, i.title]) : []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
  }, [bucketFilteredOrders, stageFilter, search]);

  const activeBucketLabel = useMemo(() => {
    if (bucketScope === 'ALL') return 'All Orders';
    if (bucketScope === 'MINE') return `My Bucket (@${session.username || 'me'})`;
    if (bucketScope === 'UNASSIGNED') return 'Unassigned';
    const found = staffMembers.find((s) => s.id === bucketScope);
    return found ? found.fullName || found.username : 'Staff Bucket';
  }, [bucketScope, session.username, staffMembers]);

  const handleAssign = async (
    order: AdminOrderSummary,
    action: 'assign_to_me' | 'unassign' | 'assign_to_staff',
    staffId?: string
  ) => {
    setBusyOrderId(order.id);
    try {
      await adminApiRequest(`/api/admin/orders/${encodeURIComponent(order.id)}/assign`, {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: { action, ...(staffId ? { staffId } : {}) },
      });
      await onRefresh();
      showToast(
        action === 'unassign'
          ? `Order ${order.orderNumber || order.id} unassigned.`
          : `Order ${order.orderNumber || order.id} assignment updated.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update assignment.', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const formatPushSuffix = (push?: { sent?: number; total?: number; warning?: string } | null) => {
    if (!push) return '';
    if (Number(push.sent) > 0) return ` · Web Push sent (${push.sent})`;
    if (push.warning) return ` · Push skipped: ${push.warning}`;
    return '';
  };

  const patchOrder = async (
    order: AdminOrderSummary,
    patch: Record<string, unknown>,
    successMsg: string
  ): Promise<boolean> => {
    setBusyOrderId(order.id);
    try {
      const res = await adminApiRequest<{
        customerPushNotification?: { sent?: number; total?: number; warning?: string };
      }>(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: patch,
      });
      await onRefresh();
      showToast(`${successMsg}${formatPushSuffix(res?.customerPushNotification)}`, 'success');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update order.', 'error');
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleAddLogNote = async (order: AdminOrderSummary, note: string): Promise<boolean> => {
    return patchOrder(order, { logNote: note }, `Log note added to ${order.orderNumber || order.id}.`);
  };

  const handleStagePdfDownload = async (stage: 'ToBePacked' | 'PackedReady' | 'Dispatched') => {
    const stageOrders = bucketFilteredOrders.filter((o) => getOrderEffectiveStage(o) === stage);
    if (stageOrders.length === 0) {
      showToast('No orders found in this stage to export.', 'info');
      return;
    }
    const orderIds = stageOrders.map((o) => o.id || o.orderNumber || '').filter(Boolean);
    const dateTag = new Date().toISOString().slice(0, 10);
    setPdfBusyKey(`stage-${stage}`);
    try {
      if (stage === 'ToBePacked') {
        await adminDownloadFile('/api/admin/orders/packing-slip-pdf', {
          body: { orderIds, bucketLabel: activeBucketLabel, includePicklist: true },
          fallbackFileName: `Packing_Slips_To_Be_Packed_${stageOrders.length}_orders_${dateTag}.pdf`,
          roleHint: session.role,
          onUnauthorized,
        });
      } else {
        const includeDispatch = stage === 'Dispatched';
        await adminDownloadFile('/api/admin/orders/delivery-label-pdf', {
          body: { orderIds, includeDispatch, bucketLabel: activeBucketLabel },
          fallbackFileName: `Tax_Invoices_4x6_${includeDispatch ? 'Dispatched' : 'Packed_Ready'}_${stageOrders.length}_orders_${dateTag}.pdf`,
          roleHint: session.role,
          onUnauthorized,
        });
      }
      showToast(`Downloaded PDF for ${stageOrders.length} order(s).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not download PDF.', 'error');
    } finally {
      setPdfBusyKey(null);
    }
  };

  const handleSinglePdfDownload = async (
    order: AdminOrderSummary,
    type: 'packing' | 'thermal4x6',
    includeDispatch = false
  ) => {
    const oid = order.id || order.orderNumber || '';
    const safeNum = String(order.orderNumber || oid).replace(/[^A-Za-z0-9_-]/g, '_');
    setPdfBusyKey(`${type}-${oid}`);
    try {
      if (type === 'packing') {
        await adminDownloadFile('/api/admin/orders/packing-slip-pdf', {
          body: { orderIds: [oid], bucketLabel: activeBucketLabel, includePicklist: false },
          fallbackFileName: `Packing_Slip_${safeNum}.pdf`,
          roleHint: session.role,
          onUnauthorized,
        });
      } else {
        await adminDownloadFile('/api/admin/orders/delivery-label-pdf', {
          body: { orderIds: [oid], includeDispatch, bucketLabel: activeBucketLabel },
          fallbackFileName: `Tax_Invoice_4x6_${safeNum}.pdf`,
          roleHint: session.role,
          onUnauthorized,
        });
      }
      showToast(`Downloaded ${type === 'packing' ? 'Packing Slip' : '4×6 Invoice'} PDF.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not download PDF.', 'error');
    } finally {
      setPdfBusyKey(null);
    }
  };

  const handleExportCsv = (targetStage?: OrderStageKey) => {
    const rowsSource = targetStage
      ? bucketFilteredOrders.filter((o) => targetStage === 'All' || getOrderEffectiveStage(o) === targetStage)
      : visibleOrders;
    if (rowsSource.length === 0) {
      showToast('No orders to export.', 'info');
      return;
    }
    const slug = (targetStage || stageFilter).toLowerCase();
    downloadCsvFile(
      `neydhal-orders-${slug}-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Order Number',
        'Invoice Number',
        'Stage',
        'Payment Status',
        'Customer Name',
        'Phone',
        'State',
        'Pincode',
        'Total (INR)',
        'Courier',
        'AWB',
        'Assigned Staff',
        'Created At',
      ],
      rowsSource.map((o) => [
        o.orderNumber || o.id,
        o.invoiceNumber || '',
        getOrderEffectiveStage(o),
        o.paymentStatus || '',
        o.customerName || '',
        o.customerPhoneWa || o.customerPhone || '',
        o.deliveryState || '',
        o.pincode || '',
        Number(o.subtotal || 0).toFixed(2),
        o.dispatchDetails?.courierName || '',
        o.dispatchDetails?.awbNumber || '',
        o.assignedStaffUsername || 'Unassigned',
        o.createdAt || '',
      ])
    );
    showToast(`Exported ${rowsSource.length} order(s) to CSV.`, 'success');
  };

  const handleConfirmMarkPaid = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!markPaidOrder) return;
    await patchOrder(
      markPaidOrder,
      {
        orderStatus: 'Confirmed',
        paymentStatus: 'Paid',
        paymentMode: markPaidMode.trim() || 'Manual Verification',
        paymentUtr: markPaidUtr.trim(),
        paidAt: new Date().toISOString(),
        notifyCustomerPush: true,
      },
      `Marked ${markPaidOrder.orderNumber || markPaidOrder.id} as Confirmed & Paid.`
    );
    setMarkPaidOrder(null);
    setMarkPaidUtr('');
  };

  const handleConfirmDispatch = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!dispatchOrder) return;
    const selectedCourier = couriers.find((c) => c.id === dispatchCourierId);
    const courierName = (selectedCourier?.name || dispatchCourierName).trim();
    const awbNumber = dispatchAwb.trim();
    if (!courierName) {
      showToast('Select or enter a courier partner name.', 'error');
      return;
    }
    const resolvedTrackingLink = resolveCourierTrackingLink(
      dispatchTrackingLink || getCourierTrackingUrl(selectedCourier),
      awbNumber
    ).trim();
    const nowIso = new Date().toISOString();
    await patchOrder(
      dispatchOrder,
      {
        orderStatus: 'Dispatched',
        dispatchedAt: nowIso,
        toBePacked: false,
        packedReady: false,
        notifyCustomerPush: true,
        dispatchDetails: {
          courierId: selectedCourier?.id || '',
          courierName,
          courierCode: selectedCourier?.courierCode || (/st\s*courier/i.test(courierName) ? 'ST_COURIER' : 'PORTAL_LINK'),
          trackingMode: selectedCourier?.trackingMode || (/st\s*courier/i.test(courierName) ? 'ST_COURIER' : 'PORTAL_LINK'),
          awbNumber,
          trackingLink: resolvedTrackingLink,
          supportPhone: (dispatchSupportPhone || getCourierPhone(selectedCourier)).trim(),
          supportEmail: (dispatchSupportEmail || getCourierEmail(selectedCourier)).trim(),
          address: (dispatchAddress || String(selectedCourier?.address || '')).trim(),
          dispatchedAt: nowIso,
        },
      },
      `Dispatched ${dispatchOrder.orderNumber || dispatchOrder.id} via ${courierName}.`
    );
    setDispatchOrder(null);
  };

  const handleConfirmCancel = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!cancelOrder) return;
    await patchOrder(
      cancelOrder,
      {
        orderStatus: 'Cancelled',
        cancellationReason: cancelReason.trim() || 'Cancelled by admin',
        cancelledAt: new Date().toISOString(),
        toBePacked: false,
        packedReady: false,
        notifyCustomerPush: true,
      },
      `Cancelled order ${cancelOrder.orderNumber || cancelOrder.id}.`
    );
    setCancelOrder(null);
    setCancelReason('');
  };

  const handleConfirmRefund = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!refundOrder) return;
    if (refundOrder.orderStatus !== 'Cancelled') {
      showToast('Please cancel the order first before initiating a refund.', 'error');
      return;
    }
    const orderTotal = Number(refundOrder.subtotal || 0);
    const amt = Number(refundAmount);
    if (!Number.isFinite(amt) || amt < 1) {
      showToast('Enter a valid refund amount (at least ₹1).', 'error');
      return;
    }
    if (orderTotal > 0 && amt > orderTotal + 0.01) {
      showToast(`Refund amount cannot exceed ₹${formatInrPlain(orderTotal)}.`, 'error');
      return;
    }
    const isPartial = refundType === 'partial' || (orderTotal > 0 && amt + 0.01 < orderTotal);
    const reasonText =
      refundReason.trim() ||
      (isPartial ? 'Partial refund after cancellation' : 'Order cancelled & refunded');
    setBusyOrderId(refundOrder.id);
    try {
      const res = await adminApiRequest<{
        customerPushNotification?: { sent?: number; total?: number; warning?: string };
      }>(`/api/admin/orders/${encodeURIComponent(refundOrder.id)}/razorpay-refund`, {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: {
          refundAmount: amt,
          speed: refundSpeed,
          includeDeliveryCharge: refundIncludeDelivery,
          creditNoteReason: reasonText,
          reason: reasonText,
          notifyCustomerPush: true,
        },
      });
      await onRefresh();
      showToast(
        `${refundSpeed === 'instant' ? 'Instant' : 'Normal'} ${isPartial ? 'partial refund' : 'full refund'} initiated for ${refundOrder.orderNumber || refundOrder.id}.${formatPushSuffix(res?.customerPushNotification)}`,
        'success'
      );
      setRefundOrder(null);
      setRefundAmount('');
      setRefundReason('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Refund request failed.', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDeleteOrder = async (order: AdminOrderSummary) => {
    setBusyOrderId(order.id);
    try {
      await adminApiRequest(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      setConfirmDeleteId(null);
      setSelectedOrderId((prev) => (prev === order.id ? null : prev));
      await onRefresh();
      showToast(`Deleted order ${order.orderNumber || order.id}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete order.', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const openMarkPaidForOrder = (order: AdminOrderSummary) => {
    setMarkPaidOrder(order);
    setMarkPaidMode(order.paymentMode || 'UPI / Razorpay');
    setMarkPaidUtr(order.paymentUtr || '');
  };

  const openDispatchForOrder = (order: AdminOrderSummary) => {
    setDispatchOrder(order);
    const existing = order.dispatchDetails;
    const matchedCourier =
      couriers.find((c) => existing?.courierId && c.id === existing.courierId) ||
      couriers.find(
        (c) =>
          existing?.courierName &&
          c.name.trim().toLowerCase() === existing.courierName.trim().toLowerCase()
      ) ||
      null;

    if (existing?.courierName) {
      setDispatchCourierId(matchedCourier?.id || '');
      setDispatchCourierName(existing.courierName || matchedCourier?.name || '');
      setDispatchAwb(existing.awbNumber || '');
      setDispatchTrackingLink(existing.trackingLink || getCourierTrackingUrl(matchedCourier));
      setDispatchSupportPhone(existing.supportPhone || getCourierPhone(matchedCourier));
      setDispatchSupportEmail(existing.supportEmail || getCourierEmail(matchedCourier));
      setDispatchAddress(existing.address || String(matchedCourier?.address || '').trim());
    } else if (couriers.length > 0) {
      const first = couriers[0];
      setDispatchCourierId(first.id);
      setDispatchCourierName(first.name);
      setDispatchAwb('');
      setDispatchTrackingLink(getCourierTrackingUrl(first));
      setDispatchSupportPhone(getCourierPhone(first));
      setDispatchSupportEmail(getCourierEmail(first));
      setDispatchAddress(String(first.address || '').trim());
    } else {
      setDispatchCourierId('');
      setDispatchCourierName('');
      setDispatchAwb('');
      setDispatchTrackingLink('');
      setDispatchSupportPhone('');
      setDispatchSupportEmail('');
      setDispatchAddress('');
    }
  };

  const openCancelForOrder = (order: AdminOrderSummary) => {
    setCancelOrder(order);
    setCancelReason('');
  };

  const openRefundForOrder = (order: AdminOrderSummary, defaultMode: 'full' | 'partial' = 'full') => {
    setRefundOrder(order);
    setRefundType(defaultMode);
    setRefundSpeed('normal');
    setRefundIncludeDelivery(true);
    const total = Number(order.subtotal || 0);
    setRefundAmount(defaultMode === 'full' && total > 0 ? total.toFixed(2) : '');
    setRefundReason(
      defaultMode === 'partial'
        ? 'Partial refund after cancellation'
        : order.cancellationReason || 'Order cancelled refund'
    );
  };

  return (
    <div className="space-y-6">
      {/* Header + Staff Bucket Switcher */}
      <section className="bg-white border border-stonewarm rounded-xl p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stonewarm pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Fulfillment &amp; Dispatch
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Staff Buckets &amp; Orders
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Assign orders to staff desks, print A4 packing slips with product photos, and generate 4×6 thermal tax invoices.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-rotate text-[11px]" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportCsv()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
            >
              <i className="fa-solid fa-download text-[11px]" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Bucket Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            { key: 'ALL', label: 'All Orders', count: orders.length },
            {
              key: 'MINE',
              label: 'My Bucket',
              count: orders.filter((o) => String(o.assignedStaffId || '') === String(session.actorId || '')).length,
            },
            {
              key: 'UNASSIGNED',
              label: 'Unassigned',
              count: orders.filter((o) => !o.assignedStaffId).length,
            },
            ...staffMembers.map((st) => ({
              key: st.id,
              label: st.fullName || st.username,
              count: orders.filter((o) => String(o.assignedStaffId || '') === st.id).length,
            })),
          ].map((b) => {
            const active = bucketScope === b.key;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => setBucketScope(b.key)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#431067] text-white border-[#431067] shadow-sm font-semibold'
                    : 'bg-ivory text-stone-700 border-stonewarm hover:border-[#431067]'
                }`}
              >
                <span className="truncate max-w-[140px]">{b.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                    active ? 'bg-gold-soft text-[#2F094B]' : 'bg-sand text-[#431067]'
                  }`}
                >
                  {b.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* 7 Responsive Stage Filter Tiles (no overlap across breakpoints) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7 gap-3">
          {STAGE_META.map((st) => {
            const info = stageCounts[st.key];
            const active = stageFilter === st.key;
            const hasPdf = st.key === 'ToBePacked' || st.key === 'PackedReady' || st.key === 'Dispatched';
            const pdfLabel = st.key === 'ToBePacked' ? 'PDF' : '4×6 PDF';
            return (
              <div
                key={st.key}
                role="button"
                tabIndex={0}
                onClick={() => setStageFilter(st.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setStageFilter(st.key);
                  }
                }}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 text-left transition-all cursor-pointer min-w-0 ${
                  active
                    ? 'bg-[#431067] border-[#431067] text-white shadow-md'
                    : 'bg-ivory border-stonewarm text-stone-900 hover:border-[#431067]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold leading-snug ${active ? 'text-white' : 'text-stone-900'}`}>
                      {st.label}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${active ? 'text-ivory/75' : 'text-stone-500'}`}>
                      {st.sublabel}
                    </p>
                  </div>
                  <span
                    className={`text-xl font-bold tabular-nums shrink-0 ${
                      active ? 'text-gold-soft' : 'text-[#431067]'
                    }`}
                  >
                    {info.count}
                  </span>
                </div>
                <div className="space-y-2">
                  <p className={`text-xs font-semibold tabular-nums ${active ? 'text-white' : 'text-stone-800'}`}>
                    ₹{formatInrPlain(info.total)}
                  </p>
                  {hasPdf && (
                    <div
                      className={`pt-2 border-t flex flex-col gap-1.5 ${
                        active ? 'border-white/20' : 'border-stonewarm'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wider ${
                          active ? 'text-gold-soft' : 'text-stone-500'
                        }`}
                      >
                        Filter
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={pdfBusyKey === `stage-${st.key}` || info.count === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleStagePdfDownload(st.key as 'ToBePacked' | 'PackedReady' | 'Dispatched');
                          }}
                          className={`flex-1 whitespace-nowrap inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-white text-[#431067] hover:bg-sand'
                              : 'bg-[#431067] text-white hover:bg-[#2F094B]'
                          }`}
                        >
                          <i className="fa-solid fa-file-pdf text-[10px]" aria-hidden="true" />
                          <span>{pdfBusyKey === `stage-${st.key}` ? '…' : pdfLabel}</span>
                        </button>
                        <button
                          type="button"
                          disabled={info.count === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleExportCsv(st.key);
                          }}
                          className={`flex-1 whitespace-nowrap inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-white/15 text-white border-white/30 hover:bg-white/25'
                              : 'bg-white text-[#431067] border-stonewarm hover:bg-sand'
                          }`}
                        >
                          <i className="fa-solid fa-download text-[9px]" aria-hidden="true" />
                          <span>CSV</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Search bar */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
          <div className="relative flex-1">
            <i
              className="fa-solid fa-magnifying-glass text-xs text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by order #, invoice #, customer name, phone, SKU, or AWB…"
              className="w-full pl-9 pr-4 py-2 text-xs sm:text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
            />
          </div>
          {(search || focusOrderId) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                onClearFocusOrder?.();
              }}
              className="px-3 py-2 text-xs font-medium text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg cursor-pointer shrink-0"
            >
              Clear Search
            </button>
          )}
          <span className="text-xs text-stone-500 whitespace-nowrap tabular-nums">
            Showing <strong className="text-stone-900">{visibleOrders.length}</strong> of {bucketFilteredOrders.length}
          </span>
        </div>
      </section>

      {/* Order Cards */}
      {visibleOrders.length === 0 ? (
        <div className="bg-white border border-stonewarm rounded-xl p-10 text-center space-y-2">
          <div className="w-12 h-12 rounded-full bg-sand text-[#431067] flex items-center justify-center mx-auto">
            <i className="fa-solid fa-inbox text-lg" aria-hidden="true" />
          </div>
          <h3 className="font-display text-lg font-semibold text-stone-900">No Matching Orders</h3>
          <p className="text-xs text-stone-500">
            Try switching bucket scope, stage filter, or clearing your search query.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {visibleOrders.map((order) => {
            const stage = getOrderEffectiveStage(order);
            const stageInfo = STAGE_META.find((s) => s.key === stage) || STAGE_META[0];
            const items = Array.isArray(order.items) ? order.items : [];
            const isBusy = busyOrderId === order.id;
            const phone = order.customerPhoneWa || order.customerPhone || '';
            const invHref = order.adminInvoiceToken
              ? `/tax-invoice?orderId=${encodeURIComponent(order.id)}&ct=${encodeURIComponent(order.adminInvoiceToken)}&from=admin`
              : `/tax-invoice?orderId=${encodeURIComponent(order.id)}&from=admin`;
            const isDispatched = stage === 'Dispatched';
            const showThermalBtn = stage === 'PackedReady' || stage === 'Dispatched';

            const logCount = Array.isArray(order.activityLog) ? order.activityLog.length : 0;

            return (
              <article
                key={order.id}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedOrderId(order.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedOrderId(order.id);
                  }
                }}
                aria-label={`Open order ${order.orderNumber || order.id} details and activity log`}
                className="bg-white border border-stonewarm hover:border-[#431067]/50 hover:shadow-md rounded-xl p-4 sm:p-5 shadow-sm space-y-3.5 transition-all cursor-pointer group"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#431067] group-hover:underline">
                        {order.orderNumber || order.id}
                      </span>
                      <span className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border ${stageInfo.badgeClass}`}>
                        {stageInfo.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${
                          order.paymentStatus === 'Paid' || order.paidAt
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : order.paymentStatus === 'Refunded'
                              ? 'bg-rose-50 text-rose-800 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {order.paymentStatus || (order.paidAt ? 'Paid' : 'Pending')}
                      </span>
                      {order.assignedStaffUsername && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-sand text-[#431067] border border-stonewarm">
                          <i className="fa-solid fa-user-tag mr-1 text-[9px]" aria-hidden="true" />
                          @{order.assignedStaffUsername}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold rounded-full bg-ivory text-stone-600 border border-stonewarm group-hover:bg-sand group-hover:text-[#431067] transition-colors">
                        <i className="fa-solid fa-clock-rotate-left text-[9px]" aria-hidden="true" />
                        <span>{logCount > 0 ? `${logCount} log${logCount === 1 ? '' : 's'}` : 'Open & Logs'}</span>
                        <i className="fa-solid fa-chevron-right text-[8px]" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-stone-900">
                      {order.customerName || 'Customer'}{' '}
                      <span className="text-xs font-normal text-stone-500">
                        · {order.cityName || ''}{order.deliveryState ? `, ${order.deliveryState}` : ''}
                        {order.pincode ? ` - ${order.pincode}` : ''}
                      </span>
                    </p>
                    <p className="text-[11px] text-stone-500 flex flex-wrap gap-x-3 gap-y-0.5">
                      {phone && <span>Ph/WA: {phone}</span>}
                      {order.createdAt && <span>Placed: {formatAdminTimestamp(order.createdAt)}</span>}
                      {order.dispatchDetails?.courierName && (
                        <span className="text-emerald-800 font-medium">
                          {order.dispatchDetails.courierName}
                          {order.dispatchDetails.awbNumber ? ` · AWB: ${order.dispatchDetails.awbNumber}` : ''}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 lg:flex-col lg:items-end">
                    <p className="text-lg font-bold text-stone-900 tabular-nums">
                      ₹{formatInrPlain(order.subtotal)}
                    </p>
                    <p className="text-[11px] text-stone-500 tabular-nums">
                      {items.reduce((s, i) => s + (Number(i.quantity) || 1), 0)} unit(s)
                    </p>
                    {session.role === 'admin' && (() => {
                      const sc = order.gstBreakdown?.shippingCalculation;
                      const weightGrams = Number(order.gstBreakdown?.totalWeightGrams || 0);
                      if (!sc && weightGrams <= 0) return null;
                      return (
                        <p className="text-[10px] text-stone-600 bg-ivory border border-stonewarm/70 rounded px-2 py-0.5 tabular-nums whitespace-nowrap">
                          <strong className="text-stone-800">
                            {sc ? sc.effectiveWeightKg.toFixed(2) : (weightGrams / 1000).toFixed(2)} kg
                          </strong>
                          {sc && (
                            <span className="text-[#431067] font-medium">
                              {' · '}
                              {sc.freeThresholdApplied
                                ? 'Free shipping'
                                : `${sc.slabUnits} slab${sc.slabUnits === 1 ? '' : 's'} · ${sc.isPrimaryState ? 'In-state' : 'Out-of-state'}`}
                            </span>
                          )}
                        </p>
                      );
                    })()}
                  </div>
                </div>

                {/* Line Items Preview */}
                {items.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-stonewarm/60">
                    {items.map((it, idx) => {
                      const img = it.image_url || it.imageUrl || it.image || '';
                      return (
                        <div
                          key={`${order.id}-it-${idx}`}
                          className="flex items-center gap-2.5 bg-ivory/80 border border-stonewarm/70 rounded-lg p-2 min-w-0"
                        >
                          {img ? (
                            <img
                              src={img}
                              alt={it.title || 'Item'}
                              className="w-10 h-12 rounded object-cover border border-stonewarm shrink-0 bg-white"
                            />
                          ) : (
                            <div className="w-10 h-12 rounded bg-sand border border-stonewarm flex items-center justify-center text-stone-400 shrink-0">
                              <i className="fa-regular fa-image text-xs" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-stone-900 truncate">
                              {it.title || 'Item'}
                            </p>
                            <p className="text-[10px] text-stone-500 font-mono truncate">
                              {it.sku || '—'} · {it.size || 'Std'} · ×{Number(it.quantity) || 1}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {order.deliveryNotes && (
                  <p className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-1.5">
                    <strong>Note:</strong> {order.deliveryNotes}
                  </p>
                )}

                {/* Action Bar */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-stonewarm/70"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* Assignment */}
                    {canWriteOrders && (
                      <>
                        {String(order.assignedStaffId || '') !== String(session.actorId || '') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAssign(order, 'assign_to_me')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-[#431067] bg-sand hover:bg-stonewarm/80 border border-[#431067]/20 rounded-lg cursor-pointer"
                          >
                            Assign to Me
                          </button>
                        )}
                        {staffMembers.length > 0 && (
                          <select
                            aria-label="Assign to staff"
                            value={order.assignedStaffId || ''}
                            disabled={isBusy}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (!val) void handleAssign(order, 'unassign');
                              else void handleAssign(order, 'assign_to_staff', val);
                            }}
                            className="px-2 py-1.5 text-[11px] bg-white border border-stonewarm rounded-lg text-stone-700"
                          >
                            <option value="">Unassigned</option>
                            {staffMembers.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.fullName || st.username}
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    )}

                    {/* Stage Transitions */}
                    {canWriteOrders && stage === 'New' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openMarkPaidForOrder(order)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                      >
                        Mark Paid
                      </button>
                    )}
                    {canWriteOrders && stage === 'Confirmed' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void patchOrder(
                            order,
                            { toBePacked: true, toBePackedAt: new Date().toISOString() },
                            `Moved ${order.orderNumber || order.id} to To be packed.`
                          )
                        }
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg cursor-pointer"
                      >
                        Push to Pack
                      </button>
                    )}
                    {canWriteOrders && stage === 'ToBePacked' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void patchOrder(
                            order,
                            { packedReady: true, packedReadyAt: new Date().toISOString(), toBePacked: false },
                            `Moved ${order.orderNumber || order.id} to Packed & Ready.`
                          )
                        }
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg cursor-pointer"
                      >
                        Mark Packed &amp; Ready
                      </button>
                    )}
                    {canWriteOrders && (stage === 'Confirmed' || stage === 'ToBePacked' || stage === 'PackedReady') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openDispatchForOrder(order)}
                        className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                      >
                        Dispatch &amp; AWB
                      </button>
                    )}
                    {canWriteOrders && stage !== 'Cancelled' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openCancelForOrder(order)}
                        className="px-2.5 py-1.5 text-[11px] font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    {canWriteOrders &&
                      order.orderStatus === 'Cancelled' &&
                      (order.paymentStatus === 'Paid' || Boolean(order.paidAt)) &&
                      order.paymentStatus !== 'Refunded' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openRefundForOrder(order, 'full')}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
                        >
                          Process Refund
                        </button>
                      )}
                  </div>

                  {/* Document & Delete Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {stage === 'ToBePacked' && (
                      <button
                        type="button"
                        disabled={pdfBusyKey === `packing-${order.id}`}
                        onClick={() => void handleSinglePdfDownload(order, 'packing')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                      >
                        <i className="fa-solid fa-box-open text-[10px]" aria-hidden="true" />
                        <span>Packing Slip (PDF)</span>
                      </button>
                    )}
                    {showThermalBtn && (
                      <button
                        type="button"
                        disabled={pdfBusyKey === `thermal4x6-${order.id}`}
                        onClick={() => void handleSinglePdfDownload(order, 'thermal4x6', isDispatched)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                      >
                        <i className="fa-solid fa-receipt text-[10px]" aria-hidden="true" />
                        <span>{isDispatched ? '4×6 Invoice + AWB' : '4×6 Invoice (PDF)'}</span>
                      </button>
                    )}
                    <a
                      href={invHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg"
                    >
                      <i className="fa-solid fa-file-invoice text-[10px]" aria-hidden="true" />
                      <span>A4 Invoice</span>
                    </a>
                    {canDeleteOrders &&
                      (confirmDeleteId === order.id ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteOrder(order)}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-700 rounded-lg cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 text-[11px] text-stone-600 bg-white border border-stonewarm rounded-lg cursor-pointer"
                          >
                            No
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(order.id)}
                          className="px-2 py-1.5 text-[11px] text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer"
                          title="Delete order"
                        >
                          <i className="fa-regular fa-trash-can" aria-hidden="true" />
                        </button>
                      ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Mark Paid Modal */}
      {markPaidOrder && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmMarkPaid}
            className="bg-white border border-stonewarm rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <h2 className="font-display text-xl font-semibold text-stone-900">
              Confirm &amp; Mark Paid
            </h2>
            <p className="text-xs text-stone-600">
              Order <strong>{markPaidOrder.orderNumber || markPaidOrder.id}</strong> · ₹{formatInrPlain(markPaidOrder.subtotal)}
            </p>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Payment Mode</label>
              <input
                type="text"
                value={markPaidMode}
                onChange={(e) => setMarkPaidMode(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Razorpay Payment ID / UTR</label>
              <input
                type="text"
                value={markPaidUtr}
                onChange={(e) => setMarkPaidUtr(e.target.value)}
                placeholder="e.g. pay_Px9... or UTR number"
                className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMarkPaidOrder(null)}
                className="px-4 py-2 text-xs font-semibold text-stone-700 bg-sand rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                Confirm Paid
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dispatch Modal */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmDispatch}
            className="bg-white border border-stonewarm rounded-2xl shadow-xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 space-y-3.5"
          >
            <div>
              <h2 className="font-display text-xl font-semibold text-stone-900">
                Dispatch Order
              </h2>
              <p className="text-xs text-stone-600 mt-0.5">
                Order <strong>{dispatchOrder.orderNumber || dispatchOrder.id}</strong> · {dispatchOrder.customerName}
              </p>
            </div>

            {couriers.length > 0 ? (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Courier Partner
                </label>
                <select
                  value={dispatchCourierId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setDispatchCourierId(id);
                    const c = couriers.find((x) => x.id === id);
                    if (c) {
                      setDispatchCourierName(c.name);
                      setDispatchTrackingLink(getCourierTrackingUrl(c));
                      setDispatchSupportPhone(getCourierPhone(c));
                      setDispatchSupportEmail(getCourierEmail(c));
                      setDispatchAddress(String(c.address || '').trim());
                    } else {
                      setDispatchCourierName('');
                      setDispatchTrackingLink('');
                      setDispatchSupportPhone('');
                      setDispatchSupportEmail('');
                      setDispatchAddress('');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                >
                  <option value="">Enter manually (Custom courier…)</option>
                  {couriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {dispatchCourierId ? (
                  <p className="mt-1 text-[11px] text-emerald-700">
                    <i className="fa-solid fa-circle-check mr-1" aria-hidden="true" />
                    Autofilled from Courier Partners. You can adjust any field below if needed.
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-amber-700">
                    <i className="fa-solid fa-pen-to-square mr-1" aria-hidden="true" />
                    Enter courier details manually for this dispatch.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                No saved courier partners found. Enter the courier details manually below (or add partners under Settings → Delivery &amp; Tax).
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Courier Name *
                </label>
                <input
                  type="text"
                  required
                  value={dispatchCourierName}
                  onChange={(e) => setDispatchCourierName(e.target.value)}
                  placeholder="e.g. ST Courier"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  AWB / Tracking Number
                </label>
                <input
                  type="text"
                  value={dispatchAwb}
                  onChange={(e) => setDispatchAwb(e.target.value)}
                  placeholder="e.g. 7X124587851"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Tracking URL (Optional)
              </label>
              <input
                type="text"
                value={dispatchTrackingLink}
                onChange={(e) => setDispatchTrackingLink(e.target.value)}
                placeholder="https://... (supports {awb} placeholder)"
                className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
              />
              {dispatchTrackingLink &&
                /\{\{?\s*(awb|awbNumber|tracking|trackingNumber)\s*\}?\}/i.test(dispatchTrackingLink) &&
                dispatchAwb.trim() && (
                  <p className="mt-1 text-[10px] text-stone-500 break-all">
                    Resolved link:{' '}
                    <span className="font-mono text-[#431067]">
                      {resolveCourierTrackingLink(dispatchTrackingLink, dispatchAwb)}
                    </span>
                  </p>
                )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Support Phone (Optional)
                </label>
                <input
                  type="text"
                  value={dispatchSupportPhone}
                  onChange={(e) => setDispatchSupportPhone(e.target.value)}
                  placeholder="e.g. 1800-..."
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Support Email (Optional)
                </label>
                <input
                  type="email"
                  value={dispatchSupportEmail}
                  onChange={(e) => setDispatchSupportEmail(e.target.value)}
                  placeholder="support@courier.com"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Courier Office / Address (Optional)
              </label>
              <input
                type="text"
                value={dispatchAddress}
                onChange={(e) => setDispatchAddress(e.target.value)}
                placeholder="Branch / hub address"
                className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDispatchOrder(null)}
                className="px-4 py-2 text-xs font-semibold text-stone-700 bg-sand rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
              >
                Mark Dispatched
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Modal */}
      {cancelOrder && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmCancel}
            className="bg-white border border-stonewarm rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <h2 className="font-display text-xl font-semibold text-stone-900">Cancel Order</h2>
            <p className="text-xs text-stone-600">
              Cancel <strong>{cancelOrder.orderNumber || cancelOrder.id}</strong>?
            </p>
            <textarea
              rows={3}
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancellation…"
              className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelOrder(null)}
                className="px-4 py-2 text-xs font-semibold text-stone-700 bg-sand rounded-lg cursor-pointer"
              >
                Keep Order
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
              >
                Confirm Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Order Detail & Activity Log Modal */}
      {selectedOrder && (() => {
        const stKey = getOrderEffectiveStage(selectedOrder);
        const stMeta = STAGE_META.find((s) => s.key === stKey) || STAGE_META[0];
        return (
          <AdminOrderDetailModal
            order={selectedOrder}
            stage={stKey}
            stageLabel={stMeta.label}
            stageBadgeClass={stMeta.badgeClass}
            session={session}
            staffMembers={staffMembers}
            canWriteOrders={canWriteOrders}
            canDeleteOrders={canDeleteOrders}
            isBusy={busyOrderId === selectedOrder.id}
            pdfBusyKey={pdfBusyKey}
            onClose={() => setSelectedOrderId(null)}
            onAssign={handleAssign}
            onOpenMarkPaid={openMarkPaidForOrder}
            onPushToPack={async (ord) => {
              await patchOrder(
                ord,
                { toBePacked: true, toBePackedAt: new Date().toISOString() },
                `Moved ${ord.orderNumber || ord.id} to To be packed.`
              );
            }}
            onMarkPackedReady={async (ord) => {
              await patchOrder(
                ord,
                { packedReady: true, packedReadyAt: new Date().toISOString(), toBePacked: false },
                `Moved ${ord.orderNumber || ord.id} to Packed & Ready.`
              );
            }}
            onOpenDispatch={openDispatchForOrder}
            onOpenCancel={openCancelForOrder}
            onOpenRefund={openRefundForOrder}
            onDownloadPdf={handleSinglePdfDownload}
            onDelete={handleDeleteOrder}
            onAddLogNote={handleAddLogNote}
          />
        );
      })()}

      {/* Process Refund Terminal (Razorpay Full/Partial + Normal/Instant) */}
      {refundOrder && (() => {
        const origTotal = Number(refundOrder.subtotal || 0);
        const delivFee = Math.max(0, Number(refundOrder.deliveryCharge || 0));
        const itemsOnlyTotal = Math.max(0, origTotal - delivFee);
        const maxFullAmt = refundIncludeDelivery ? origTotal : itemsOnlyTotal;
        const amtNum = Number(refundAmount);
        const isPartialPreview =
          refundType === 'partial' ||
          (Number.isFinite(amtNum) && amtNum > 0 && origTotal > 0 && amtNum + 0.01 < origTotal);
        return (
          <div className="fixed inset-0 z-[60] bg-black/55 flex items-center justify-center p-4">
            <form
              onSubmit={handleConfirmRefund}
              className="bg-white border border-stonewarm rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-4 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-2 border-b border-stonewarm pb-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#431067]">
                    Razorpay Refund Terminal
                  </p>
                  <h2 className="font-display text-xl font-semibold text-stone-900">
                    Process Refund
                  </h2>
                  <p className="text-xs text-stone-600 mt-0.5">
                    Order <strong className="font-mono">{refundOrder.orderNumber || refundOrder.id}</strong> · Paid ₹{formatInrPlain(origTotal)}
                    {delivFee > 0 ? ` (Items ₹${formatInrPlain(itemsOnlyTotal)} + Shipping ₹${formatInrPlain(delivFee)})` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRefundOrder(null)}
                  aria-label="Close refund terminal"
                  className="w-8 h-8 rounded-lg border border-stonewarm bg-ivory hover:bg-sand text-stone-600 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
                </button>
              </div>

              {/* Refund Type: Full vs Partial */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-stone-700">
                  1. Refund Type
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRefundType('full');
                      setRefundAmount(maxFullAmt > 0 ? maxFullAmt.toFixed(2) : '');
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      refundType === 'full'
                        ? 'bg-[#431067] border-[#431067] text-white shadow-sm'
                        : 'bg-ivory border-stonewarm text-stone-800 hover:border-[#431067]/50'
                    }`}
                  >
                    <p className="text-xs font-bold">Full Refund</p>
                    <p className={`text-[11px] mt-0.5 tabular-nums ${refundType === 'full' ? 'text-ivory/80' : 'text-stone-500'}`}>
                      ₹{formatInrPlain(maxFullAmt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRefundType('partial');
                      if (origTotal > 0 && Number(refundAmount) >= origTotal) {
                        setRefundAmount('');
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      refundType === 'partial'
                        ? 'bg-amber-600 border-amber-600 text-white shadow-sm'
                        : 'bg-ivory border-stonewarm text-stone-800 hover:border-amber-500/60'
                    }`}
                  >
                    <p className="text-xs font-bold">Partial Refund</p>
                    <p className={`text-[11px] mt-0.5 ${refundType === 'partial' ? 'text-amber-50' : 'text-stone-500'}`}>
                      Custom amount
                    </p>
                  </button>
                </div>
              </div>

              {/* Razorpay Refund Method: Normal vs Instant */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-stone-700">
                  2. Razorpay Refund Method
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRefundSpeed('normal')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      refundSpeed === 'normal'
                        ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                        : 'bg-ivory border-stonewarm text-stone-800 hover:border-emerald-500/60'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <i className="fa-regular fa-clock" aria-hidden="true" />
                      Normal Refund
                    </p>
                    <p className={`text-[10px] mt-0.5 ${refundSpeed === 'normal' ? 'text-emerald-50' : 'text-stone-500'}`}>
                      5–7 business days · No fee
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefundSpeed('instant')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      refundSpeed === 'instant'
                        ? 'bg-violet-700 border-violet-700 text-white shadow-sm'
                        : 'bg-ivory border-stonewarm text-stone-800 hover:border-violet-500/60'
                    }`}
                  >
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <i className="fa-solid fa-bolt" aria-hidden="true" />
                      Instant Refund
                    </p>
                    <p className={`text-[10px] mt-0.5 ${refundSpeed === 'instant' ? 'text-violet-100' : 'text-stone-500'}`}>
                      Optimum speed · Minutes*
                    </p>
                  </button>
                </div>
              </div>

              {delivFee > 0 && (
                <label className="flex items-center gap-2 text-xs text-stone-700 bg-ivory border border-stonewarm rounded-lg px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refundIncludeDelivery}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setRefundIncludeDelivery(next);
                      if (refundType === 'full') {
                        const nextFull = next ? origTotal : itemsOnlyTotal;
                        setRefundAmount(nextFull > 0 ? nextFull.toFixed(2) : '');
                      }
                    }}
                    className="rounded border-stonewarm text-[#431067] focus:ring-[#431067]"
                  />
                  <span>
                    Include Shipping &amp; Packaging charges (₹{formatInrPlain(delivFee)})
                  </span>
                </label>
              )}

              {/* Amount Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-stone-700">
                    Refund Amount (INR) *
                  </label>
                  <span className="text-[11px] text-stone-500 tabular-nums">
                    Max ₹{formatInrPlain(origTotal)}
                  </span>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  max={origTotal > 0 ? origTotal : undefined}
                  required
                  readOnly={refundType === 'full'}
                  value={refundAmount}
                  onChange={(e) => {
                    const val = e.target.value;
                    setRefundAmount(val);
                    const n = Number(val);
                    if (Number.isFinite(n) && n > 0 && origTotal > 0 && n + 0.01 < origTotal) {
                      setRefundType('partial');
                    }
                  }}
                  placeholder={refundType === 'partial' ? 'Enter partial refund amount' : ''}
                  className={`w-full px-3 py-2 text-sm border border-stonewarm rounded-lg tabular-nums ${
                    refundType === 'full' ? 'bg-sand/50 text-stone-800' : 'bg-ivory text-stone-900'
                  }`}
                />
              </div>

              {/* Reason */}
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Reason for Refund *</label>
                <input
                  type="text"
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Order cancelled by customer"
                  className="w-full px-3 py-2 text-sm bg-ivory border border-stonewarm rounded-lg"
                />
              </div>

              <div className="text-[11px] text-sky-900 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2 space-y-0.5">
                <p className="font-semibold">
                  <i className="fa-solid fa-bell mr-1.5" aria-hidden="true" />
                  {isPartialPreview ? 'Partial Refund' : 'Full Refund'} via Razorpay{' '}
                  {refundSpeed === 'instant' ? 'Instant' : 'Normal'} Refund
                </p>
                <p className="text-sky-800">
                  Logged automatically in the order Activity Log and sends a customer Web Push alert.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRefundOrder(null)}
                  className="px-4 py-2 text-xs font-semibold text-stone-700 bg-sand rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyOrderId === refundOrder.id}
                  className="px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {busyOrderId === refundOrder.id
                    ? 'Initiating…'
                    : `Initiate ${refundSpeed === 'instant' ? 'Instant' : 'Normal'} ${isPartialPreview ? 'Partial' : 'Full'} Refund`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
};
