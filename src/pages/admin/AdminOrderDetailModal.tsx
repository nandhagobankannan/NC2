import React, { useEffect, useMemo, useState } from 'react';
import { safeExternalUrl } from '../../lib/api';
import {
  formatAdminTimestamp,
  formatInrPlain,
  type OrderStageKey,
} from './adminApi';
import type {
  AdminConsoleSession,
  AdminOrderActivityLogEntry,
  AdminOrderSummary,
  StaffBucketMember,
} from './adminTypes';

interface AdminOrderDetailModalProps {
  order: AdminOrderSummary;
  stage: OrderStageKey;
  stageLabel: string;
  stageBadgeClass: string;
  session: AdminConsoleSession;
  staffMembers: StaffBucketMember[];
  canWriteOrders: boolean;
  canDeleteOrders: boolean;
  isBusy: boolean;
  pdfBusyKey: string | null;
  onClose: () => void;
  onAssign: (
    order: AdminOrderSummary,
    action: 'assign_to_me' | 'unassign' | 'assign_to_staff',
    staffId?: string
  ) => Promise<void>;
  onOpenMarkPaid: (order: AdminOrderSummary) => void;
  onPushToPack: (order: AdminOrderSummary) => Promise<void>;
  onMarkPackedReady: (order: AdminOrderSummary) => Promise<void>;
  onOpenDispatch: (order: AdminOrderSummary) => void;
  onOpenCancel: (order: AdminOrderSummary) => void;
  onOpenRefund: (order: AdminOrderSummary, defaultMode: 'full' | 'partial') => void;
  onDownloadPdf: (
    order: AdminOrderSummary,
    type: 'packing' | 'thermal4x6',
    includeDispatch?: boolean
  ) => Promise<void>;
  onDelete: (order: AdminOrderSummary) => Promise<void>;
  onAddLogNote: (order: AdminOrderSummary, note: string) => Promise<boolean>;
}

function getLogStyle(action: string): { icon: string; badgeClass: string; dotClass: string } {
  const lower = action.toLowerCase();
  if (lower.includes('web push sent')) {
    return {
      icon: 'fa-solid fa-bell',
      badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
      dotClass: 'bg-sky-600 text-white',
    };
  }
  if (lower.includes('web push')) {
    return {
      icon: 'fa-regular fa-bell-slash',
      badgeClass: 'bg-stone-100 text-stone-600 border-stone-200',
      dotClass: 'bg-stone-400 text-white',
    };
  }
  if (lower.includes('refund') || lower.includes('credit note')) {
    return {
      icon: 'fa-solid fa-rotate-left',
      badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
      dotClass: 'bg-rose-600 text-white',
    };
  }
  if (lower.includes('cancel')) {
    return {
      icon: 'fa-solid fa-ban',
      badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
      dotClass: 'bg-rose-600 text-white',
    };
  }
  if (lower.includes('dispatch') || lower.includes('shipped')) {
    return {
      icon: 'fa-solid fa-truck-fast',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      dotClass: 'bg-emerald-600 text-white',
    };
  }
  if (lower.includes('pack')) {
    return {
      icon: 'fa-solid fa-box-open',
      badgeClass: 'bg-violet-50 text-violet-800 border-violet-200',
      dotClass: 'bg-violet-600 text-white',
    };
  }
  if (lower.includes('paid') || lower.includes('payment') || lower.includes('confirm')) {
    return {
      icon: 'fa-solid fa-circle-check',
      badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      dotClass: 'bg-emerald-600 text-white',
    };
  }
  if (lower.includes('assign') || lower.includes('unassign') || lower.includes('bucket')) {
    return {
      icon: 'fa-solid fa-user-tag',
      badgeClass: 'bg-sand text-[#431067] border-stonewarm',
      dotClass: 'bg-[#431067] text-white',
    };
  }
  if (lower.includes('note')) {
    return {
      icon: 'fa-solid fa-note-sticky',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      dotClass: 'bg-amber-500 text-white',
    };
  }
  return {
    icon: 'fa-solid fa-clock-rotate-left',
    badgeClass: 'bg-ivory text-stone-700 border-stonewarm',
    dotClass: 'bg-[#431067] text-white',
  };
}

export const AdminOrderDetailModal: React.FC<AdminOrderDetailModalProps> = ({
  order,
  stage,
  stageLabel,
  stageBadgeClass,
  session,
  staffMembers,
  canWriteOrders,
  canDeleteOrders,
  isBusy,
  pdfBusyKey,
  onClose,
  onAssign,
  onOpenMarkPaid,
  onPushToPack,
  onMarkPackedReady,
  onOpenDispatch,
  onOpenCancel,
  onOpenRefund,
  onDownloadPdf,
  onDelete,
  onAddLogNote,
}) => {
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const items = Array.isArray(order.items) ? order.items : [];
  const totalUnits = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);
  const phone = order.customerPhoneWa || order.customerPhone || '';
  const phoneDigits = phone.replace(/\D/g, '');
  const waHref = phoneDigits
    ? `https://wa.me/${phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits}`
    : '';
  const invHref = order.adminInvoiceToken
    ? `/tax-invoice?orderId=${encodeURIComponent(order.id)}&ct=${encodeURIComponent(order.adminInvoiceToken)}&from=admin`
    : `/tax-invoice?orderId=${encodeURIComponent(order.id)}&from=admin`;

  const isPaid = Boolean(order.paymentStatus === 'Paid' || order.paidAt);
  const isRefunded = order.paymentStatus === 'Refunded' || order.orderStatus === 'Refunded';
  const isPartialRefund =
    Boolean(order.creditNote?.isPartialRefund) ||
    Boolean(
      order.refundDetails?.amount &&
        Number(order.refundDetails.amount) > 0 &&
        Number(order.refundDetails.amount) + 0.01 < Number(order.subtotal || 0)
    );
  const isDispatched = stage === 'Dispatched';
  const showThermalBtn = stage === 'PackedReady' || stage === 'Dispatched';

  const fullAddress = useMemo(() => {
    if (order.deliveryAddress && order.deliveryAddress.trim()) {
      return order.deliveryAddress.trim();
    }
    return [
      order.doorNumber,
      order.streetName,
      order.townVillage,
      order.cityName,
      order.deliveryState,
      order.pincode ? `PIN: ${order.pincode}` : '',
    ]
      .filter(Boolean)
      .join(', ');
  }, [order]);

  const timelineEntries = useMemo<AdminOrderActivityLogEntry[]>(() => {
    const raw = Array.isArray(order.activityLog) ? [...order.activityLog] : [];
    const sorted = raw
      .filter((e): e is AdminOrderActivityLogEntry => Boolean(e && typeof e === 'object'))
      .sort((a, b) => {
        const ta = a.timestamp ? Date.parse(a.timestamp) : 0;
        const tb = b.timestamp ? Date.parse(b.timestamp) : 0;
        return tb - ta;
      });
    if (sorted.length === 0 && order.createdAt) {
      return [
        {
          id: 'created-fallback',
          timestamp: order.createdAt,
          action: 'Order Placed',
          details: `Order ${order.orderNumber || order.id} created for ₹${formatInrPlain(order.subtotal)}.`,
        },
      ];
    }
    return sorted;
  }, [order.activityLog, order.createdAt, order.id, order.orderNumber, order.subtotal]);

  const handleSubmitNote = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed) return;
    setSavingNote(true);
    try {
      const ok = await onAddLogNote(order, trimmed);
      if (ok) setNoteText('');
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Order ${order.orderNumber || order.id} details and activity log`}
      onClick={onClose}
    >
      <div
        className="bg-white border border-stonewarm rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <header className="px-4 sm:px-6 py-4 bg-ivory border-b border-stonewarm flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base sm:text-lg font-bold text-[#431067]">
                {order.orderNumber || order.id}
              </span>
              <span
                className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full border ${stageBadgeClass}`}
              >
                {stageLabel}
              </span>
              <span
                className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${
                  isRefunded
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : isPaid
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {isRefunded
                  ? isPartialRefund
                    ? 'Partial Refund'
                    : 'Refunded'
                  : order.paymentStatus || (order.paidAt ? 'Paid' : 'Pending')}
              </span>
              {order.assignedStaffUsername && (
                <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-sand text-[#431067] border border-stonewarm">
                  <i className="fa-solid fa-user-tag mr-1 text-[9px]" aria-hidden="true" />@{order.assignedStaffUsername}
                </span>
              )}
            </div>
            <p className="text-xs text-stone-600 flex flex-wrap items-center gap-x-3 gap-y-0.5">
              {order.createdAt && (
                <span>
                  <i className="fa-regular fa-clock mr-1 text-stone-400" aria-hidden="true" />
                  Placed {formatAdminTimestamp(order.createdAt)}
                </span>
              )}
              {order.invoiceNumber && (
                <span className="font-mono text-stone-700">Inv: {order.invoiceNumber}</span>
              )}
              <span className="font-semibold text-stone-900 tabular-nums">
                ₹{formatInrPlain(order.subtotal)} · {totalUnits} unit(s)
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order details"
            className="w-8 h-8 rounded-lg border border-stonewarm bg-white hover:bg-sand text-stone-700 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Column: Customer, Items, Payment/Dispatch/Refund */}
            <div className="lg:col-span-7 space-y-4">
              {/* Customer & Shipping */}
              <section className="bg-ivory/70 border border-stonewarm rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                    <i className="fa-solid fa-location-dot mr-1.5" aria-hidden="true" />
                    Customer &amp; Delivery
                  </h3>
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md"
                    >
                      <i className="fa-brands fa-whatsapp" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                </div>
                <p className="text-sm font-semibold text-stone-900">
                  {order.customerName || 'Customer'}
                </p>
                <div className="text-xs text-stone-700 space-y-1">
                  {phone && (
                    <p>
                      <span className="text-stone-500">Phone / WA:</span>{' '}
                      <span className="font-mono">{phone}</span>
                    </p>
                  )}
                  {order.customerEmail && (
                    <p>
                      <span className="text-stone-500">Email:</span> {order.customerEmail}
                    </p>
                  )}
                  {fullAddress && (
                    <p>
                      <span className="text-stone-500">Address:</span> {fullAddress}
                    </p>
                  )}
                  {(order.customerBusinessName || order.customerGstin) && (
                    <p>
                      <span className="text-stone-500">Business / GSTIN:</span>{' '}
                      {[order.customerBusinessName, order.customerGstin].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                {order.deliveryNotes && (
                  <p className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
                    <strong>Delivery Note:</strong> {order.deliveryNotes}
                  </p>
                )}
              </section>

              {/* Items Ordered */}
              <section className="bg-white border border-stonewarm rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                  <i className="fa-solid fa-bag-shopping mr-1.5" aria-hidden="true" />
                  Items Ordered ({totalUnits})
                </h3>
                <div className="divide-y divide-stonewarm/60">
                  {items.map((it, idx) => {
                    const img = it.image_url || it.imageUrl || it.image || '';
                    const qty = Number(it.quantity) || 1;
                    const unitPrice = Number(it.unitPrice ?? it.price ?? 0);
                    const lineTotal = Number(it.lineTotal ?? unitPrice * qty);
                    return (
                      <div key={`${order.id}-modal-it-${idx}`} className="py-2.5 flex items-center gap-3">
                        {img ? (
                          <img
                            src={img}
                            alt={it.title || 'Item'}
                            className="w-12 h-14 rounded-lg object-cover border border-stonewarm shrink-0 bg-white"
                          />
                        ) : (
                          <div className="w-12 h-14 rounded-lg bg-sand border border-stonewarm flex items-center justify-center text-stone-400 shrink-0">
                            <i className="fa-regular fa-image text-sm" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-semibold text-stone-900 truncate">
                            {it.title || 'Item'}
                          </p>
                          <p className="text-[11px] text-stone-500 font-mono">
                            {it.sku || '—'} · Size: {it.size || 'Std'} · Qty: {qty}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs sm:text-sm font-semibold text-stone-900 tabular-nums">
                            ₹{formatInrPlain(lineTotal)}
                          </p>
                          {qty > 1 && unitPrice > 0 && (
                            <p className="text-[10px] text-stone-500 tabular-nums">
                              ₹{formatInrPlain(unitPrice)} each
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="pt-2.5 border-t border-stonewarm space-y-1 text-xs">
                  {Number(order.itemsSubtotal) > 0 && (
                    <div className="flex justify-between text-stone-600">
                      <span>Items Subtotal</span>
                      <span className="tabular-nums">₹{formatInrPlain(order.itemsSubtotal)}</span>
                    </div>
                  )}
                  {order.deliveryCharge !== undefined && (
                    <div className="flex justify-between text-stone-600">
                      <span>Shipping &amp; Packaging</span>
                      <span className="tabular-nums">₹{formatInrPlain(order.deliveryCharge)}</span>
                    </div>
                  )}
                  {session.role === 'admin' && (() => {
                    const sc = order.gstBreakdown?.shippingCalculation;
                    const weightGrams = Number(order.gstBreakdown?.totalWeightGrams || 0);
                    if (!sc && weightGrams <= 0) return null;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 bg-ivory border border-stonewarm/70 rounded-lg px-2.5 py-1.5 tabular-nums">
                        <span>
                          Total Weight:{' '}
                          <strong className="text-stone-800">
                            {sc ? sc.effectiveWeightKg.toFixed(2) : (weightGrams / 1000).toFixed(2)} kg
                          </strong>
                          {sc && sc.bufferAppliedKg > 0 && (
                            <span className="text-stone-500">
                              {' '}({sc.rawWeightKg.toFixed(2)} + {sc.bufferAppliedKg.toFixed(2)} kg pack)
                            </span>
                          )}
                        </span>
                        {sc && (
                          <span className="text-[#431067] font-medium">
                            {sc.freeThresholdApplied
                              ? 'Free shipping applied'
                              : `${sc.slabUnits} slab${sc.slabUnits === 1 ? '' : 's'} · ${sc.isPrimaryState ? 'In-state' : 'Out-of-state'}`}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  <div className="flex justify-between text-sm font-bold text-stone-900 pt-1">
                    <span>Order Total</span>
                    <span className="tabular-nums">₹{formatInrPlain(order.subtotal)}</span>
                  </div>
                </div>
              </section>

              {/* Payment, Dispatch & Refund Summary */}
              <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-ivory/70 border border-stonewarm rounded-xl p-3.5 space-y-1.5 text-xs">
                  <h4 className="font-bold uppercase tracking-wider text-[11px] text-[#431067]">
                    <i className="fa-solid fa-credit-card mr-1.5" aria-hidden="true" />
                    Payment
                  </h4>
                  <p className="text-stone-700">
                    <span className="text-stone-500">Mode:</span>{' '}
                    {order.paymentMode || '—'}
                  </p>
                  {(order.paymentUtr || order.razorpayPaymentId) && (
                    <p className="text-stone-700 font-mono text-[11px] break-all">
                      <span className="text-stone-500 font-sans">Ref/ID:</span>{' '}
                      {order.razorpayPaymentId || order.paymentUtr}
                    </p>
                  )}
                  {order.paidAt && (
                    <p className="text-emerald-800 font-medium">
                      Paid {formatAdminTimestamp(order.paidAt)}
                    </p>
                  )}
                </div>

                <div className="bg-ivory/70 border border-stonewarm rounded-xl p-3.5 space-y-1.5 text-xs">
                  <h4 className="font-bold uppercase tracking-wider text-[11px] text-[#431067]">
                    <i className="fa-solid fa-truck-fast mr-1.5" aria-hidden="true" />
                    Dispatch
                  </h4>
                  {order.dispatchDetails?.courierName ? (
                    <>
                      <p className="text-stone-900 font-semibold">
                        {order.dispatchDetails.courierName}
                      </p>
                      {order.dispatchDetails.awbNumber && (
                        <p className="font-mono text-[11px] text-stone-700">
                          AWB: {order.dispatchDetails.awbNumber}
                        </p>
                      )}
                      {order.dispatchDetails.supportPhone && (
                        <p className="text-stone-600">
                          Phone: {order.dispatchDetails.supportPhone}
                        </p>
                      )}
                      {order.dispatchDetails.supportEmail && (
                        <p className="text-stone-600 break-all">
                          Email: {order.dispatchDetails.supportEmail}
                        </p>
                      )}
                      {order.dispatchDetails.address && (
                        <p className="text-stone-600">
                          {order.dispatchDetails.address}
                        </p>
                      )}
                      {order.dispatchedAt && (
                        <p className="text-stone-500">
                          {formatAdminTimestamp(order.dispatchedAt)}
                        </p>
                      )}
                      {safeExternalUrl(order.dispatchDetails.trackingLink) && (
                        <a
                          href={safeExternalUrl(order.dispatchDetails.trackingLink)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#431067] font-semibold hover:underline"
                        >
                          Track Parcel <i className="fa-solid fa-arrow-up-right-from-square text-[10px]" aria-hidden="true" />
                        </a>
                      )}
                    </>
                  ) : (
                    <p className="text-stone-500">Not dispatched yet.</p>
                  )}
                </div>
              </section>

              {(order.cancellationReason || order.refundDetails) && (
                <section className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 space-y-1.5 text-xs text-rose-900">
                  {order.cancellationReason && (
                    <p>
                      <strong>Cancellation Reason:</strong> {order.cancellationReason}
                      {order.cancelledAt ? ` (${formatAdminTimestamp(order.cancelledAt)})` : ''}
                    </p>
                  )}
                  {order.refundDetails && (
                    <div className="space-y-1">
                      <p className="font-semibold">
                        {isPartialRefund ? 'Partial Refund' : 'Full Refund'}: ₹
                        {formatInrPlain(order.refundDetails.amount)}
                        {order.refundDetails.status ? ` · ${order.refundDetails.status}` : ''}
                      </p>
                      {order.refundDetails.razorpayRefundId && (
                        <p className="font-mono text-[11px]">
                          Refund ID: {order.refundDetails.razorpayRefundId}
                        </p>
                      )}
                      {order.refundDetails.reason && (
                        <p>Reason: {order.refundDetails.reason}</p>
                      )}
                      {(order.creditNote?.creditNoteNumber || order.creditNote?.number) && (
                        <p className="font-mono text-[11px]">
                          Credit Note: {order.creditNote.creditNoteNumber || order.creditNote.number}
                        </p>
                      )}
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* Right Column: Activity Log Timeline + Add Note + Web Push Info */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* Auto Web Push Status Banner */}
              <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-3 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-900 flex items-center gap-1.5">
                  <i className="fa-solid fa-bell text-sky-700" aria-hidden="true" />
                  Customer Web Push Alerts (Auto)
                </p>
                <p className="text-[11px] text-sky-800 leading-relaxed">
                  Automatically sends a browser notification to the customer when this order moves to:
                </p>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {['Confirmed & Paid', 'Dispatched', 'Cancelled', 'Refunded', 'Partial Refund'].map(
                    (lbl) => (
                      <span
                        key={lbl}
                        className="px-1.5 py-0.5 text-[10px] font-semibold bg-white text-sky-900 border border-sky-200 rounded"
                      >
                        {lbl}
                      </span>
                    )
                  )}
                </div>
              </div>

              {/* Activity & Audit Log */}
              <section className="bg-white border border-stonewarm rounded-xl p-4 flex-1 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                    <i className="fa-solid fa-list-check mr-1.5" aria-hidden="true" />
                    Order Activity Log
                  </h3>
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-sand text-[#431067] tabular-nums">
                    {timelineEntries.length}
                  </span>
                </div>

                {canWriteOrders && (
                  <form onSubmit={handleSubmitNote} className="flex gap-2">
                    <input
                      type="text"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Add internal log note…"
                      maxLength={400}
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                    />
                    <button
                      type="submit"
                      disabled={savingNote || isBusy || !noteText.trim()}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {savingNote ? 'Saving…' : 'Log'}
                    </button>
                  </form>
                )}

                <ol className="relative space-y-3 pl-5 border-l-2 border-stonewarm/80 ml-2 max-h-[380px] overflow-y-auto pr-1">
                  {timelineEntries.map((entry, idx) => {
                    const action = String(entry.action || 'Update');
                    const detail = String(
                      entry.details || entry.detail || entry.note || entry.message || ''
                    ).trim();
                    const style = getLogStyle(action);
                    return (
                      <li key={entry.id || `log-${idx}`} className="relative">
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] absolute -left-[31px] top-0.5 ring-2 ring-white ${style.dotClass}`}
                          aria-hidden="true"
                        >
                          <i className={style.icon} />
                        </span>
                        <div className="bg-ivory/70 border border-stonewarm/70 rounded-lg p-2.5 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-bold rounded border ${style.badgeClass}`}
                            >
                              {action}
                            </span>
                            {entry.timestamp && (
                              <span className="text-[10px] text-stone-500 tabular-nums">
                                {formatAdminTimestamp(entry.timestamp)}
                              </span>
                            )}
                          </div>
                          {detail && (
                            <p className="text-[11px] text-stone-700 leading-snug break-words">
                              {detail}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>
          </div>
        </div>

        {/* Sticky Footer Action Bar */}
        <footer className="px-4 sm:px-6 py-3 bg-ivory border-t border-stonewarm flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {canWriteOrders && (
              <>
                {String(order.assignedStaffId || '') !== String(session.actorId || '') && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onAssign(order, 'assign_to_me')}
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
                      if (!val) void onAssign(order, 'unassign');
                      else void onAssign(order, 'assign_to_staff', val);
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

            {canWriteOrders && stage === 'New' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenMarkPaid(order)}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
              >
                Mark Paid
              </button>
            )}
            {canWriteOrders && stage === 'Confirmed' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onPushToPack(order)}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-lg cursor-pointer"
              >
                Push to Pack
              </button>
            )}
            {canWriteOrders && stage === 'ToBePacked' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onMarkPackedReady(order)}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg cursor-pointer"
              >
                Mark Packed &amp; Ready
              </button>
            )}
            {canWriteOrders &&
              (stage === 'Confirmed' || stage === 'ToBePacked' || stage === 'PackedReady') && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onOpenDispatch(order)}
                  className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                >
                  Dispatch &amp; AWB
                </button>
              )}
            {canWriteOrders && stage !== 'Cancelled' && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenCancel(order)}
                className="px-2.5 py-1.5 text-[11px] font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            )}
            {canWriteOrders && order.orderStatus === 'Cancelled' && isPaid && !isRefunded && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenRefund(order, 'full')}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg cursor-pointer"
              >
                Process Refund
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {stage === 'ToBePacked' && (
              <button
                type="button"
                disabled={pdfBusyKey === `packing-${order.id}`}
                onClick={() => void onDownloadPdf(order, 'packing')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
              >
                <i className="fa-solid fa-box-open text-[10px]" aria-hidden="true" />
                <span>Packing Slip</span>
              </button>
            )}
            {showThermalBtn && (
              <button
                type="button"
                disabled={pdfBusyKey === `thermal4x6-${order.id}`}
                onClick={() => void onDownloadPdf(order, 'thermal4x6', isDispatched)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
              >
                <i className="fa-solid fa-receipt text-[10px]" aria-hidden="true" />
                <span>{isDispatched ? '4×6 + AWB' : '4×6 Invoice'}</span>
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
              (confirmDelete ? (
                <>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onDelete(order)}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-rose-700 rounded-lg cursor-pointer"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1.5 text-[11px] text-stone-600 bg-white border border-stonewarm rounded-lg cursor-pointer"
                  >
                    No
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="px-2 py-1.5 text-[11px] text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer"
                  title="Delete order"
                >
                  <i className="fa-regular fa-trash-can" aria-hidden="true" />
                </button>
              ))}
          </div>
        </footer>
      </div>
    </div>
  );
};
