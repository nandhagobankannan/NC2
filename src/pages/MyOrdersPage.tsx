import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ShipmentTracker } from '../../components/ShipmentTracker';
import { NoticeMarquee } from '../components/NoticeMarquee';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { CUST_BEARER_KEY, CUSTOMER_ORDERS_KEY, readCustToken, writeCustToken } from '../lib/customerAuth';
import { playNotificationChime, urlBase64ToUint8Array } from '../lib/notifications';

type OrderFilter = 'ALL' | 'ACTIVE' | 'DISPATCHED' | 'CLOSED';

interface OrderItemRecord {
  productId?: string;
  id?: string;
  sku?: string;
  title?: string;
  category?: string;
  size?: string;
  quantity?: number;
  unitPrice?: number;
  lineTotal?: number;
  image_url?: string;
  imageUrl?: string;
  image?: string;
}

interface OrderDispatchDetails {
  dispatchedAt?: string;
  courierName?: string;
  courierCode?: string;
  trackingMode?: string;
  awbNumber?: string;
  trackingLink?: string;
  customerCarePhone?: string;
  supportEmail?: string;
}

interface OrderRefundDetails {
  amount?: number;
  mode?: string;
  refNumber?: string;
  notes?: string;
  refundedAt?: string;
  creditNoteNumber?: string;
  creditNoteReason?: string;
  isDamagedReturn?: boolean;
}

interface OrderCreditNote {
  creditNoteNumber?: string;
  reason?: string;
  isDamagedReturn?: boolean;
  breakdown?: {
    totals?: {
      totalGst?: number;
    };
  };
}

interface CustomerOrderRecord {
  id?: string;
  orderNumber?: string;
  invoiceNumber?: string;
  invoiceToken?: string;
  orderStatus?: string;
  paymentStatus?: string;
  paymentMode?: string;
  razorpayPaymentId?: string;
  paymentUtr?: string;
  refundStatus?: string;
  cancellationReason?: string;
  createdAt?: string;
  savedAt?: string;
  paidAt?: string;
  dispatchedAt?: string;
  refundedAt?: string;
  subtotal?: number;
  itemsSubtotal?: number;
  deliveryCharge?: number;
  shippingCharge?: number;
  packagingCharge?: number;
  totalSavings?: number;
  totalUnits?: number;
  customerName?: string;
  customerPhone?: string;
  customerPhoneWa?: string;
  customerEmail?: string;
  customerGstin?: string;
  customerBusinessName?: string;
  deliveryAddress?: string;
  doorNumber?: string;
  streetName?: string;
  townVillage?: string;
  cityName?: string;
  deliveryState?: string;
  pincode?: string;
  trackingOnly?: boolean;
  dispatchDetails?: OrderDispatchDetails | null;
  refundDetails?: OrderRefundDetails | null;
  creditNote?: OrderCreditNote | null;
  items?: OrderItemRecord[];
}

interface PushStateSnapshot {
  subscribed?: boolean;
  permission?: string;
  busy?: boolean;
}

interface NeydhalOrderTruckApi {
  refresh?: (force?: boolean) => void;
}

declare global {
  interface Window {
    NeydhalOrderTruck?: NeydhalOrderTruckApi;
  }
}

function formatInr(amount: unknown): string {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num).toLocaleString('en-IN');
}

function formatOrderTimestamp(raw?: string): string {
  if (!raw) return 'Recently placed';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function normalizeLast10(raw?: string): string {
  let digits = String(raw || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits.length === 10 ? digits : '';
}

function sanitizeSafeHttpUrl(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

function sanitizeOrderImageUrl(raw?: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  if (/^(https?:\/\/|\/|\.\/|src\/)/i.test(cleaned)) return cleaned;
  if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml);/i.test(cleaned)) return cleaned;
  return '';
}

function isOrderPaidFlag(order: CustomerOrderRecord): boolean {
  const st = String(order.orderStatus || '').trim();
  const ps = String(order.paymentStatus || '').trim();
  return (
    ps === 'Paid' ||
    st === 'Paid' ||
    Boolean(order.paidAt) ||
    Boolean(String(order.razorpayPaymentId || '').trim()) ||
    String(order.paymentUtr || '').trim().startsWith('pay_')
  );
}

function getNormalizedOrderStatus(order: CustomerOrderRecord): string {
  const st = String(order.orderStatus || 'New').trim();
  if (st === 'Dispatched' || st === 'Cancelled' || st === 'Refunded') return st;
  if (isOrderPaidFlag(order)) return 'Confirmed';
  return st || 'New';
}

function getOrderStatusLabel(order: CustomerOrderRecord): string {
  const st = getNormalizedOrderStatus(order);
  if (st === 'Confirmed' && isOrderPaidFlag(order)) return 'Confirmed & Paid';
  return st;
}

function getOrderStatusTone(status: string, isPaid: boolean): { cls: string; icon: string } {
  switch (String(status || 'New').trim()) {
    case 'Dispatched':
      return { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: 'fa-truck-fast' };
    case 'Paid':
      return { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: 'fa-circle-check' };
    case 'Confirmed':
      return isPaid
        ? { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: 'fa-circle-check' }
        : { cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: 'fa-clock' };
    case 'Payment Sent':
      return { cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: 'fa-clock' };
    case 'Cancelled':
      return { cls: 'bg-rose-50 text-rose-800 border-rose-200', icon: 'fa-ban' };
    case 'Refunded':
      return { cls: 'bg-purple-50 text-[#431067] border-stonewarm', icon: 'fa-rotate-left' };
    default:
      return { cls: 'bg-sand text-[#431067] border-stonewarm', icon: 'fa-receipt' };
  }
}

function isOrderClosedStatus(order: CustomerOrderRecord): boolean {
  const st = String(order.orderStatus || '').trim();
  return st === 'Cancelled' || st === 'Refunded' || order.refundStatus === 'Refunded';
}

function filterMatches(order: CustomerOrderRecord, filterKey: OrderFilter): boolean {
  if (filterKey === 'ALL') return true;
  if (filterKey === 'DISPATCHED') return String(order.orderStatus || '').trim() === 'Dispatched';
  if (filterKey === 'CLOSED') return isOrderClosedStatus(order);
  return !isOrderClosedStatus(order) && String(order.orderStatus || '').trim() !== 'Dispatched';
}

function readStoredOrdersForCustomer(customerId: string): CustomerOrderRecord[] {
  if (!customerId) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOMER_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      String((parsed as { customerId?: string }).customerId || '').trim() === customerId &&
      Array.isArray((parsed as { orders?: unknown }).orders)
    ) {
      return (parsed as { orders: CustomerOrderRecord[] }).orders;
    }
  } catch {
    // ignore invalid cache
  }
  return [];
}

function writeStoredOrders(orders: CustomerOrderRecord[], customerId: string): void {
  try {
    const persistable = orders.filter((o) => o && !o.trackingOnly).slice(0, 50);
    window.localStorage.setItem(
      CUSTOMER_ORDERS_KEY,
      JSON.stringify({ customerId: customerId || '', orders: persistable })
    );
    window.NeydhalOrderTruck?.refresh?.(false);
    window.dispatchEvent(new CustomEvent('nc:orders-changed'));
  } catch {
    // ignore storage quota errors
  }
}

const OrderStageStoryScene: React.FC<{ stepIndex: number }> = ({ stepIndex }) => {
  const caption =
    stepIndex === 1
      ? 'Customer placing order at the Neydhal counter with our store team'
      : stepIndex === 2
        ? 'Order confirmed! Our staff is requesting payment to begin packing'
        : stepIndex === 3
          ? 'Payment received! Picking your parcel & carrying it to the waiting truck'
          : 'Loaded onto the delivery truck & waving goodbye — on its way to you!';

  return (
    <div className="mt-3 pt-2.5 border-t border-stonewarm/60">
      <div className="rounded-lg bg-gradient-to-b from-[#FAF7F2] to-[#F3ECF8]/60 border border-stonewarm/70 px-2 pt-2 pb-1.5 overflow-hidden">
        {stepIndex === 1 ? (
          <svg
            viewBox="0 0 360 100"
            className="w-full max-w-[360px] h-[88px] sm:h-[96px] mx-auto block"
            role="img"
            aria-label="Order placed animation: customer ordering at counter with store staff"
          >
            <rect x="12" y="84" width="336" height="4" rx="2" fill="#E9DFD3" />
            <rect x="242" y="20" width="84" height="64" rx="5" fill="#F3ECF8" stroke="#D8C7E8" strokeWidth="1.5" />
            <line x1="242" y1="42" x2="326" y2="42" stroke="#D8C7E8" strokeWidth="1.5" />
            <line x1="242" y1="62" x2="326" y2="62" stroke="#D8C7E8" strokeWidth="1.5" />
            <rect x="250" y="28" width="18" height="14" rx="2" fill="#C89B3C" opacity="0.7" />
            <rect x="274" y="30" width="20" height="12" rx="2" fill="#431067" opacity="0.75" />
            <rect x="252" y="48" width="22" height="14" rx="2" fill="#8B3A62" opacity="0.6" />
            <rect x="282" y="50" width="18" height="12" rx="2" fill="#C89B3C" opacity="0.55" />
            <g className="nc-ord-bob">
              <circle cx="206" cy="30" r="10" fill="#E7B98D" stroke="#431067" strokeWidth="1.5" />
              <path d="M196 28C196 20 216 20 216 28" fill="#431067" />
              <circle cx="203" cy="30" r="1.1" fill="#2F094B" />
              <circle cx="209" cy="30" r="1.1" fill="#2F094B" />
              <path d="M203.5 34C205 35.5 207 35.5 208.5 34" stroke="#2F094B" strokeWidth="1.1" fill="none" strokeLinecap="round" />
              <path d="M191 58C191 46 221 46 221 58Z" fill="#431067" />
              <rect x="202" y="45" width="8" height="4" rx="2" fill="#E3C17D" />
            </g>
            <rect x="140" y="54" width="92" height="30" rx="4" fill="#431067" />
            <rect x="136" y="51" width="100" height="6" rx="3" fill="#E3C17D" />
            <rect x="150" y="64" width="72" height="12" rx="2" fill="#5D1B8C" />
            <text x="186" y="73" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#F5D78E" letterSpacing="1.2">
              NEYDHAL
            </text>
            <g className="nc-ord-slip-pop">
              <rect x="158" y="21" width="24" height="28" rx="3" fill="#FFFFFF" stroke="#431067" strokeWidth="1.5" />
              <line x1="163" y1="29" x2="177" y2="29" stroke="#C89B3C" strokeWidth="2" strokeLinecap="round" />
              <line x1="163" y1="35" x2="174" y2="35" stroke="#B7A8C4" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="176" cy="42" r="4.5" fill="#16A34A" />
              <path d="M174 42L175.6 43.6L178.4 40.6" stroke="#FFFFFF" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </g>
            <g className="nc-ord-walk-in">
              <circle cx="108" cy="30" r="10" fill="#E7B98D" stroke="#2F094B" strokeWidth="1.5" />
              <path d="M98 29C98 19 118 19 118 29C118 27 114 25 108 25C102 25 98 27 98 29Z" fill="#2F094B" />
              <circle cx="111" cy="30" r="1.1" fill="#2F094B" />
              <path d="M108.5 34.5C110 35.5 112 35.2 113 34" stroke="#2F094B" strokeWidth="1.1" fill="none" strokeLinecap="round" />
              <path d="M94 64C94 48 122 48 122 64L120 74H96Z" fill="#9D4EDD" stroke="#431067" strokeWidth="1.2" />
              <line x1="103" y1="74" x2="102" y2="84" stroke="#2F094B" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="113" y1="74" x2="115" y2="84" stroke="#2F094B" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="118" y1="53" x2="139" y2="49" stroke="#E7B98D" strokeWidth="3.2" strokeLinecap="round" />
            </g>
          </svg>
        ) : stepIndex === 2 ? (
          <svg
            viewBox="0 0 360 100"
            className="w-full max-w-[360px] h-[88px] sm:h-[96px] mx-auto block"
            role="img"
            aria-label="Order confirmed animation: staff confirmed order and asks customer for payment"
          >
            <rect x="12" y="84" width="336" height="4" rx="2" fill="#E9DFD3" />
            <g className="nc-ord-bob">
              <circle cx="218" cy="30" r="10" fill="#E7B98D" stroke="#431067" strokeWidth="1.5" />
              <path d="M208 28C208 20 228 20 228 28" fill="#431067" />
              <circle cx="215" cy="30" r="1.1" fill="#2F094B" />
              <circle cx="221" cy="30" r="1.1" fill="#2F094B" />
              <path d="M215.5 34C217 35.5 219 35.5 220.5 34" stroke="#2F094B" strokeWidth="1.1" fill="none" strokeLinecap="round" />
              <path d="M203 58C203 46 233 46 233 58Z" fill="#431067" />
              <rect x="214" y="45" width="8" height="4" rx="2" fill="#E3C17D" />
            </g>
            <rect x="150" y="54" width="104" height="30" rx="4" fill="#431067" />
            <rect x="146" y="51" width="112" height="6" rx="3" fill="#E3C17D" />
            <rect x="166" y="64" width="72" height="12" rx="2" fill="#5D1B8C" />
            <text x="202" y="73" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#F5D78E" letterSpacing="1.2">
              NEYDHAL
            </text>
            <g>
              <circle cx="104" cy="30" r="10" fill="#E7B98D" stroke="#2F094B" strokeWidth="1.5" />
              <path d="M94 29C94 19 114 19 114 29C114 27 110 25 104 25C98 25 94 27 94 29Z" fill="#2F094B" />
              <circle cx="107" cy="30" r="1.1" fill="#2F094B" />
              <path d="M90 64C90 48 118 48 118 64L116 74H92Z" fill="#9D4EDD" stroke="#431067" strokeWidth="1.2" />
              <line x1="99" y1="74" x2="98" y2="84" stroke="#2F094B" strokeWidth="3.5" strokeLinecap="round" />
              <line x1="109" y1="74" x2="111" y2="84" stroke="#2F094B" strokeWidth="3.5" strokeLinecap="round" />
            </g>
            <g className="nc-ord-stamp-pop">
              <rect x="242" y="14" width="66" height="22" rx="6" fill="#ECFDF5" stroke="#16A34A" strokeWidth="1.6" />
              <text x="275" y="28" textAnchor="middle" fontSize="7.8" fontWeight="800" fill="#15803D">
                CONFIRMED ✓
              </text>
            </g>
            <g className="nc-ord-pay-prompt">
              <rect x="132" y="14" width="60" height="24" rx="12" fill="#FFFBEB" stroke="#C89B3C" strokeWidth="1.6" />
              <circle cx="145" cy="26" r="7" fill="#C89B3C" />
              <text x="145" y="29" textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#FFFFFF">
                ₹
              </text>
              <text x="171" y="29" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#431067">
                Pay Now
              </text>
            </g>
          </svg>
        ) : stepIndex === 3 ? (
          <svg
            viewBox="0 0 360 100"
            className="w-full max-w-[360px] h-[88px] sm:h-[96px] mx-auto block"
            role="img"
            aria-label="Paid animation: staff picking parcel from inventory and walking toward a waiting delivery truck with driver leaning outside"
          >
            <rect x="8" y="84" width="344" height="4" rx="2" fill="#E9DFD3" />
            <rect x="132" y="18" width="48" height="66" rx="4" fill="#F3ECF8" stroke="#D8C7E8" strokeWidth="1.5" />
            <line x1="132" y1="40" x2="180" y2="40" stroke="#D8C7E8" strokeWidth="1.5" />
            <line x1="132" y1="62" x2="180" y2="62" stroke="#D8C7E8" strokeWidth="1.5" />
            <rect x="138" y="25" width="15" height="14" rx="2" fill="#C89B3C" opacity="0.65" />
            <rect x="157" y="25" width="16" height="14" rx="2" fill="#431067" opacity="0.45" />
            <rect x="138" y="68" width="16" height="13" rx="2" fill="#8B3A62" opacity="0.45" />
            <g className="nc-ord-shelf-box">
              <rect x="145" y="45" width="20" height="16" rx="2" fill="#E3C17D" stroke="#431067" strokeWidth="1.4" />
              <line x1="155" y1="45" x2="155" y2="61" stroke="#431067" strokeWidth="1.5" />
              <line x1="145" y1="53" x2="165" y2="53" stroke="#431067" strokeWidth="1.3" />
            </g>
            <g>
              <circle cx="34" cy="30" r="9.5" fill="#E7B98D" stroke="#2F094B" strokeWidth="1.5" />
              <path d="M24.5 29C24.5 19.5 43.5 19.5 43.5 29C43.5 27 40 25 34 25C28 25 24.5 27 24.5 29Z" fill="#2F094B" />
              <circle cx="37" cy="30" r="1.1" fill="#2F094B" />
              <path d="M21 64C21 48 47 48 47 64L45 74H23Z" fill="#9D4EDD" stroke="#431067" strokeWidth="1.2" />
              <line x1="29" y1="74" x2="28" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <line x1="39" y1="74" x2="40" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
            </g>
            <g className="nc-ord-coin-slide">
              <circle cx="52" cy="48" r="7.5" fill="#F2D082" stroke="#9A721E" strokeWidth="1.4" />
              <text x="52" y="51" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="#431067">
                ₹
              </text>
            </g>
            <rect x="80" y="58" width="38" height="26" rx="3" fill="#431067" />
            <rect x="77" y="55" width="44" height="5" rx="2.5" fill="#E3C17D" />
            <g className="nc-ord-paid-stamp">
              <rect x="71" y="12" width="54" height="20" rx="5" fill="#ECFDF5" stroke="#16A34A" strokeWidth="1.6" />
              <text x="98" y="25" textAnchor="middle" fontSize="7.8" fontWeight="900" fill="#15803D">
                PAID ✓
              </text>
            </g>
            <g className="nc-ord-staff-pick">
              <circle cx="122" cy="34" r="9" fill="#E7B98D" stroke="#431067" strokeWidth="1.5" />
              <path d="M113 32C113 24 131 24 131 32" fill="#431067" />
              <circle cx="125.5" cy="34" r="1" fill="#2F094B" />
              <path d="M110 62C110 46 134 46 134 62L132 73H112Z" fill="#431067" />
              <line x1="117" y1="73" x2="116" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <line x1="127" y1="73" x2="128" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <g className="nc-ord-held-box">
                <line x1="129" y1="53" x2="138" y2="55" stroke="#E7B98D" strokeWidth="3" strokeLinecap="round" />
                <rect x="132" y="46" width="20" height="16" rx="2" fill="#E3C17D" stroke="#431067" strokeWidth="1.4" />
                <line x1="142" y1="46" x2="142" y2="62" stroke="#431067" strokeWidth="1.5" />
                <line x1="132" y1="54" x2="152" y2="54" stroke="#431067" strokeWidth="1.3" />
              </g>
            </g>
            <g>
              <rect x="276" y="34" width="48" height="42" rx="4" fill="#431067" />
              <rect x="282" y="43" width="36" height="22" rx="2" fill="#5D1B8C" />
              <text x="300" y="56.5" textAnchor="middle" fontSize="5.6" fontWeight="800" fill="#F5D78E" letterSpacing="0.6">
                EXPRESS
              </text>
              <path d="M324 46H340C343 46 344 48 345 51L348 62V76H324V46Z" fill="#C89B3C" />
              <path d="M328 50H338L341 60H328V50Z" fill="#FAF7F2" opacity="0.92" />
              <rect x="344" y="65" width="5" height="4.5" rx="1.5" fill="#FEF08A" />
              <circle cx="292" cy="78" r="7" fill="#2F094B" stroke="#E3C17D" strokeWidth="1.6" />
              <line x1="292" y1="73.5" x2="292" y2="82.5" stroke="#E3C17D" strokeWidth="1.2" />
              <circle cx="334" cy="78" r="7" fill="#2F094B" stroke="#E3C17D" strokeWidth="1.6" />
              <line x1="334" y1="73.5" x2="334" y2="82.5" stroke="#E3C17D" strokeWidth="1.2" />
            </g>
            <g className="nc-ord-driver-wait">
              <path d="M261 62C261 48 275 46 276 62L273 73H258Z" fill="#6D28D9" stroke="#2F094B" strokeWidth="1.2" />
              <line x1="268" y1="53" x2="276" y2="56" stroke="#E7B98D" strokeWidth="3" strokeLinecap="round" />
              <circle cx="264" cy="36" r="8.5" fill="#E7B98D" stroke="#2F094B" strokeWidth="1.4" />
              <path d="M255 34C255 27 273 27 273 34Z" fill="#431067" />
              <path d="M252 34H263" stroke="#E3C17D" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="261" cy="36" r="1" fill="#2F094B" />
              <path d="M259.5 39.5C261 40.5 262.5 40.5 263.5 39.5" stroke="#2F094B" strokeWidth="1" fill="none" strokeLinecap="round" />
              <line x1="268" y1="73" x2="269" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <line x1="262" y1="73" x2="256" y2="83" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <ellipse className="nc-ord-driver-tap" cx="254.5" cy="83.5" rx="3" ry="1.6" fill="#2F094B" />
            </g>
          </svg>
        ) : (
          <svg
            viewBox="0 0 360 100"
            className="w-full max-w-[360px] h-[88px] sm:h-[96px] mx-auto block overflow-hidden"
            role="img"
            aria-label="Dispatched animation: staff loading parcel into delivery truck and waving goodbye"
          >
            <rect x="12" y="84" width="336" height="4" rx="2" fill="#E9DFD3" />
            <rect x="20" y="34" width="52" height="50" rx="4" fill="#F3ECF8" stroke="#D8C7E8" strokeWidth="1.5" />
            <text x="46" y="47" textAnchor="middle" fontSize="6" fontWeight="800" fill="#431067">
              NEYDHAL
            </text>
            <g>
              <circle cx="96" cy="34" r="9" fill="#E7B98D" stroke="#431067" strokeWidth="1.5" />
              <path d="M87 32C87 24 105 24 105 32" fill="#431067" />
              <circle cx="99" cy="34" r="1.1" fill="#2F094B" />
              <path d="M95 38C96.5 39.5 98.5 39.5 100 38" stroke="#2F094B" strokeWidth="1.1" fill="none" strokeLinecap="round" />
              <path d="M84 62C84 46 108 46 108 62L106 73H86Z" fill="#431067" />
              <line x1="91" y1="73" x2="90" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <line x1="101" y1="73" x2="102" y2="84" stroke="#2F094B" strokeWidth="3.2" strokeLinecap="round" />
              <g className="nc-ord-arm-wave">
                <line x1="105" y1="50" x2="120" y2="34" stroke="#E7B98D" strokeWidth="3.3" strokeLinecap="round" />
                <circle cx="121" cy="32" r="2.6" fill="#E7B98D" />
              </g>
            </g>
            <g className="nc-ord-load-box">
              <rect x="116" y="48" width="22" height="17" rx="2.5" fill="#E3C17D" stroke="#431067" strokeWidth="1.4" />
              <line x1="127" y1="48" x2="127" y2="65" stroke="#431067" strokeWidth="1.6" />
              <line x1="116" y1="56.5" x2="138" y2="56.5" stroke="#431067" strokeWidth="1.4" />
            </g>
            <circle className="nc-ord-puff" cx="150" cy="76" r="5" fill="#D4C7DE" />
            <circle className="nc-ord-puff nc-ord-puff-delayed" cx="144" cy="72" r="4" fill="#E3C17D" />
            <g className="nc-ord-truck-drive">
              <rect x="156" y="34" width="66" height="42" rx="4" fill="#431067" />
              <rect x="164" y="43" width="50" height="24" rx="2" fill="#5D1B8C" />
              <text x="189" y="57" textAnchor="middle" fontSize="6.8" fontWeight="800" fill="#F5D78E" letterSpacing="0.8">
                EXPRESS
              </text>
              <path d="M222 46H244C247 46 249 48 250 51L254 62V76H222V46Z" fill="#C89B3C" />
              <path d="M227 50H241L245 60H227V50Z" fill="#FAF7F2" opacity="0.92" />
              <rect x="249" y="65" width="6" height="5" rx="1.5" fill="#FEF08A" />
              <g className="nc-ord-wheel-spin">
                <circle cx="176" cy="78" r="7.5" fill="#2F094B" stroke="#E3C17D" strokeWidth="1.6" />
                <line x1="176" y1="73" x2="176" y2="83" stroke="#E3C17D" strokeWidth="1.2" />
              </g>
              <g className="nc-ord-wheel-spin">
                <circle cx="236" cy="78" r="7.5" fill="#2F094B" stroke="#E3C17D" strokeWidth="1.6" />
                <line x1="236" y1="73" x2="236" y2="83" stroke="#E3C17D" strokeWidth="1.2" />
              </g>
            </g>
          </svg>
        )}
      </div>
      <p className="mt-1.5 text-center text-[11px] font-medium text-[#431067]/90">{caption}</p>
    </div>
  );
};

const OrderItemThumbnail: React.FC<{
  src: string;
  alt: string;
  category?: string;
  className: string;
  iconClassName?: string;
}> = ({ src, alt, category, className, iconClassName = 'text-sm' }) => {
  const [failed, setFailed] = useState(false);
  const fallbackIcon = category === 'saree' ? 'fa-rug' : 'fa-vest-patches';

  if (!src || failed) {
    return (
      <div className={className}>
        <i className={`fa-solid ${fallbackIcon} text-[#431067] ${iconClassName}`} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className={className}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain object-center"
      />
    </div>
  );
};

const PaymentBadge: React.FC<{ order: CustomerOrderRecord }> = ({ order }) => {
  const st = getNormalizedOrderStatus(order);
  const ps = String(
    order.paymentStatus || (isOrderPaidFlag(order) || st === 'Dispatched' ? 'Paid' : 'Pending')
  ).trim();
  if (order.refundStatus === 'Refunded' || ps === 'Refunded' || st === 'Refunded') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-[#431067] border border-stonewarm">
        <i className="fa-solid fa-rotate-left text-[10px]" aria-hidden="true" />
        <span>Refunded</span>
      </span>
    );
  }
  if (ps === 'Paid' || isOrderPaidFlag(order)) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <i className="fa-solid fa-check text-[10px]" aria-hidden="true" />
        <span>Payment Verified</span>
      </span>
    );
  }
  if (ps === 'Link Sent') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <i className="fa-regular fa-clock text-[10px]" aria-hidden="true" />
        <span>Awaiting Payment</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-200">
      <i className="fa-regular fa-clock text-[10px]" aria-hidden="true" />
      <span>Payment Pending</span>
    </span>
  );
};

export const MyOrdersPage: React.FC = () => {
  const { products } = useStore();
  const { showToast } = useToast();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const requestedOrderNumber = useMemo(
    () =>
      String(searchParams.get('order') || searchParams.get('orderNumber') || '')
        .trim()
        .toUpperCase(),
    [searchParams]
  );

  const [orders, setOrders] = useState<CustomerOrderRecord[]>([]);
  const [filter, setFilter] = useState<OrderFilter>('ALL');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() =>
    requestedOrderNumber ? new Set([requestedOrderNumber]) : new Set()
  );
  const [highlightedKey, setHighlightedKey] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [customerCode, setCustomerCode] = useState('');

  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupOrderId, setLookupOrderId] = useState(requestedOrderNumber);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupSubmitting, setLookupSubmitting] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<{ msg: string; isError: boolean } | null>(
    null
  );

  const [downloadingPdfKey, setDownloadingPdfKey] = useState<string>('');
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [pushState, setPushState] = useState<PushStateSnapshot>({});
  const [pushPublicKey, setPushPublicKey] = useState('');
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);

  const manualLookupSetRef = useRef<Set<string>>(new Set());
  const ordersRef = useRef<CustomerOrderRecord[]>([]);
  const customerIdRef = useRef<string>('');
  const lastSyncAtRef = useRef<number>(0);
  const isRefreshingRef = useRef<boolean>(false);
  const handledDeepLinkRef = useRef<string>('');
  const lookupPhoneInputRef = useRef<HTMLInputElement | null>(null);
  const removeTriggerRef = useRef<HTMLElement | null>(null);
  const cancelRemoveBtnRef = useRef<HTMLButtonElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  ordersRef.current = orders;
  customerIdRef.current = customerId;

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'My Orders — Neydhal Clothing';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  // Push alerts state sync (real Service Worker / Web Push API)
  useEffect(() => {
    let cancelled = false;
    const supported =
      'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

    const refreshPushStatus = async () => {
      if (!supported) {
        if (!cancelled) setPushState({ subscribed: false, permission: 'unsupported', busy: false });
        return;
      }
      try {
        const reg =
          swRegRef.current ||
          (await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          }));
        if (cancelled) return;
        swRegRef.current = reg;
        const perm = Notification.permission;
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
          setPushState({
            subscribed: Boolean(
              existing && (cfg?.endpointRegistered === undefined || cfg.endpointRegistered)
            ),
            permission: perm,
            busy: false,
          });
        } else {
          setPushState({ subscribed: Boolean(existing), permission: perm, busy: false });
        }
      } catch {
        if (!cancelled) {
          setPushState((prev) => ({
            ...prev,
            permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
            busy: false,
          }));
        }
      }
    };

    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<PushStateSnapshot>).detail;
      if (detail) setPushState({ ...detail });
      else void refreshPushStatus();
    };
    window.addEventListener('nc:push-status-changed', handler);
    void refreshPushStatus();
    return () => {
      cancelled = true;
      window.removeEventListener('nc:push-status-changed', handler);
    };
  }, []);

  const emitPushState = (next: PushStateSnapshot) => {
    setPushState(next);
    window.dispatchEvent(new CustomEvent('nc:push-status-changed', { detail: next }));
  };

  const handlePushToggle = async () => {
    if (pushState.busy) return;
    const ua = (navigator.userAgent || '').toLowerCase();
    const isIos =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1);
    const isStandalone = Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        (window.navigator as { standalone?: boolean }).standalone === true
    );
    if (isIos && !isStandalone) {
      showToast('On iPhone/iPad, tap Share → Add to Home Screen first to enable Web Push alerts.', 'info');
      return;
    }
    if (!('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window)) {
      showToast('Web Push notifications require a modern browser with Service Worker support.', 'info');
      return;
    }

    emitPushState({ ...pushState, busy: true });
    try {
      const reg =
        swRegRef.current ||
        (await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        }));
      swRegRef.current = reg;

      if (pushState.subscribed) {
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
        emitPushState({ subscribed: false, permission: Notification.permission, busy: false });
        showToast('Order alerts disabled on this device.', 'info');
        return;
      }

      let permission = Notification.permission;
      if (permission !== 'granted') {
        permission = await Notification.requestPermission();
      }
      if (permission === 'denied') {
        emitPushState({ subscribed: false, permission: 'denied', busy: false });
        showToast('Notifications are blocked in browser settings. Please allow them to enable alerts.', 'error');
        return;
      }
      if (permission !== 'granted') {
        emitPushState({ subscribed: false, permission, busy: false });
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
        emitPushState({ subscribed: false, permission, busy: false });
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
      emitPushState({ subscribed: true, permission: 'granted', busy: false });
      playNotificationChime(true);
      showToast('Order alerts enabled on this device.', 'success');
    } catch (err) {
      emitPushState({
        subscribed: Boolean(pushState.subscribed),
        permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
        busy: false,
      });
      showToast(err instanceof Error ? err.message : 'Could not update order alerts right now.', 'error');
    }
  };

  const scrollToOrderCard = useCallback((orderNumber: string) => {
    const target = String(orderNumber || '').trim().toUpperCase();
    if (!target) return;
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(
        `article[data-order-number="${target.replace(/"/g, '')}"]`
      );
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightedKey(target);
        if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightedKey((prev) => (prev === target ? '' : prev));
        }, 2600);
      }
    }, 80);
  }, []);

  const fetchOrderTrackingLink = useCallback(async (orderNumber: string): Promise<CustomerOrderRecord | null> => {
    const clean = String(orderNumber || '').trim().toUpperCase();
    if (!clean) return null;
    try {
      const resp = await fetch(`/api/store/orders/track?order=${encodeURIComponent(clean)}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!resp.ok) return null;
      const data = (await resp.json().catch(() => null)) as { order?: CustomerOrderRecord } | null;
      if (data && data.order && data.order.orderNumber) {
        return data.order;
      }
    } catch {
      // ignore network error
    }
    return null;
  }, []);

  const syncOrdersFromServer = useCallback(
    async (showFeedback = false) => {
      if (isRefreshingRef.current) return;
      isRefreshingRef.current = true;
      setIsRefreshing(true);

      let syncedFromAccount = false;
      let refreshedTracked = false;
      let activeCustomerId = customerIdRef.current;
      let currentOrders = ordersRef.current;
      const accountOrderNumbers = new Set<string>();

      try {
        try {
          const custBearer = readCustToken(CUST_BEARER_KEY);
          const acctResp = await fetch('/api/customer/orders', {
            credentials: 'include',
            cache: 'no-store',
            headers: custBearer ? { Authorization: `Bearer ${custBearer}` } : undefined,
          });
          if (acctResp.ok) {
            const acctData = (await acctResp.json().catch(() => null)) as {
              customer?: { id?: string; whatsappNumber?: string; customerCode?: string };
              orders?: CustomerOrderRecord[];
            } | null;
            const custId = String(acctData?.customer?.id || '').trim();
            const custWa = String(acctData?.customer?.whatsappNumber || '').replace(/\D+/g, '');
            const custWaTrimmed =
              custWa.length === 12 && custWa.startsWith('91')
                ? custWa.slice(2)
                : custWa.length === 11 && custWa.startsWith('0')
                  ? custWa.slice(1)
                  : custWa;
            const code = String(
              acctData?.customer?.customerCode ||
                (custWaTrimmed.slice(0, 3) ? `NC${custWaTrimmed.slice(0, 3)}` : '')
            ).trim();

            activeCustomerId = custId;
            setAuthChecked(true);
            setIsAuthenticated(Boolean(custId));
            setCustomerId(custId);
            setCustomerCode(custId ? code : '');

            if (acctData && Array.isArray(acctData.orders)) {
              syncedFromAccount = true;
              const mergedByNo = new Map<string, CustomerOrderRecord>();
              readStoredOrdersForCustomer(custId).forEach((existing) => {
                const key = String(existing?.orderNumber || '').trim().toUpperCase();
                if (key) mergedByNo.set(key, { ...existing, orderNumber: key });
              });
              currentOrders.forEach((existing) => {
                const key = String(existing?.orderNumber || '').trim().toUpperCase();
                if (key && manualLookupSetRef.current.has(key)) {
                  mergedByNo.set(key, { ...existing, orderNumber: key });
                }
              });
              acctData.orders.forEach((live) => {
                const key = String(live?.orderNumber || '').trim().toUpperCase();
                if (!key) return;
                accountOrderNumbers.add(key);
                const prev = mergedByNo.get(key);
                mergedByNo.set(
                  key,
                  prev ? { ...prev, ...live, orderNumber: key } : { ...live, orderNumber: key }
                );
              });
              const mergedList = Array.from(mergedByNo.values());
              mergedList.sort((a, b) => {
                const ta = new Date(a.createdAt || a.savedAt || 0).getTime() || 0;
                const tb = new Date(b.createdAt || b.savedAt || 0).getTime() || 0;
                return tb - ta;
              });
              currentOrders = mergedList;
              setOrders(mergedList);
              writeStoredOrders(mergedList, custId);
              lastSyncAtRef.current = Date.now();
            }
          } else if (acctResp.status === 401) {
            activeCustomerId = '';
            setAuthChecked(true);
            setIsAuthenticated(false);
            setCustomerId('');
            setCustomerCode('');
            writeCustToken(CUST_BEARER_KEY, '');
            try {
              window.localStorage.removeItem(CUSTOMER_ORDERS_KEY);
            } catch {
              // ignore storage error
            }
            const kept = currentOrders.filter((o) => {
              const key = String(o?.orderNumber || '').trim().toUpperCase();
              return key && manualLookupSetRef.current.has(key);
            });
            currentOrders = kept;
            setOrders(kept);
          }
        } catch {
          setAuthChecked(true);
        }

        const trackingOnlyOrders = currentOrders.filter(
          (o) =>
            o &&
            o.trackingOnly &&
            o.orderNumber &&
            !accountOrderNumbers.has(String(o.orderNumber).trim().toUpperCase())
        );
        for (const tracked of trackingOnlyOrders) {
          const tKey = String(tracked.orderNumber || '').trim().toUpperCase();
          if (!tKey) continue;
          const live = await fetchOrderTrackingLink(tKey);
          if (live && live.orderNumber) {
            refreshedTracked = true;
            currentOrders = currentOrders.map((existing) =>
              String(existing?.orderNumber || '').trim().toUpperCase() === tKey
                ? { ...existing, ...live, orderNumber: tKey }
                : existing
            );
          }
        }
        if (refreshedTracked) {
          setOrders(currentOrders);
          lastSyncAtRef.current = Date.now();
        }

        const lookups = currentOrders
          .map((o) => ({
            orderNumber: String(o.orderNumber || '').trim().toUpperCase(),
            phone: normalizeLast10(o.customerPhoneWa || o.customerPhone),
          }))
          .filter((x) => x.orderNumber && x.phone && !accountOrderNumbers.has(x.orderNumber));

        if (lookups.length === 0) {
          if (showFeedback) {
            if (syncedFromAccount || refreshedTracked || currentOrders.length > 0) {
              showToast('Order statuses refreshed');
            } else {
              showToast(
                activeCustomerId
                  ? 'No orders found on your account yet'
                  : 'Sign in or use Find Order to check an order'
              );
            }
          }
          return;
        }

        const resp = await fetch('/api/store/orders/lookup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lookups }),
        });
        if (!resp.ok) {
          if (showFeedback) {
            showToast(
              syncedFromAccount ? 'Order statuses refreshed' : 'Could not refresh order details'
            );
          }
          return;
        }
        const data = (await resp.json().catch(() => null)) as {
          orders?: CustomerOrderRecord[];
        } | null;
        if (data && Array.isArray(data.orders)) {
          const liveByNo = new Map<string, CustomerOrderRecord>();
          data.orders.forEach((o) => {
            if (o && o.orderNumber) {
              liveByNo.set(String(o.orderNumber).trim().toUpperCase(), o);
            }
          });
          const updated = currentOrders.map((existing) => {
            const key = String(existing.orderNumber || '').trim().toUpperCase();
            const live = liveByNo.get(key);
            return live ? { ...existing, ...live, orderNumber: key } : existing;
          });
          setOrders(updated);
          writeStoredOrders(updated, activeCustomerId);
          lastSyncAtRef.current = Date.now();
          if (showFeedback) showToast('Order statuses refreshed');
        }
      } catch {
        if (showFeedback) showToast('Could not reach server; please try again');
      } finally {
        setAuthChecked(true);
        isRefreshingRef.current = false;
        setIsRefreshing(false);
      }
    },
    [fetchOrderTrackingLink, showToast]
  );

  const handleDeepLink = useCallback(async () => {
    const target = requestedOrderNumber;
    if (!target || handledDeepLinkRef.current === target) return;

    const existing = ordersRef.current.find(
      (o) => String(o?.orderNumber || '').trim().toUpperCase() === target
    );
    if (existing) {
      setFilter('ALL');
      setExpandedKeys((prev) => new Set(prev).add(target));
      setLookupOpen(false);
      scrollToOrderCard(target);
      handledDeepLinkRef.current = target;
      return;
    }

    const live = await fetchOrderTrackingLink(target);
    if (live && live.orderNumber) {
      const key = String(live.orderNumber).trim().toUpperCase();
      setOrders((prev) => {
        const rest = prev.filter((o) => String(o?.orderNumber || '').trim().toUpperCase() !== key);
        return [{ ...live, orderNumber: key, trackingOnly: true }, ...rest];
      });
      setFilter('ALL');
      setExpandedKeys((prev) => new Set(prev).add(key));
      setLookupOpen(false);
      scrollToOrderCard(key);
      showToast(`Loaded live status for Order ${key}`);
      handledDeepLinkRef.current = target;
      return;
    }

    setLookupOpen(true);
    setLookupOrderId(target);
    setLookupFeedback({
      msg: `Could not automatically load Order ${target}. Enter your Order ID and 10-digit mobile number to look it up.`,
      isError: true,
    });
    window.setTimeout(() => lookupPhoneInputRef.current?.focus(), 60);
    handledDeepLinkRef.current = target;
  }, [fetchOrderTrackingLink, requestedOrderNumber, scrollToOrderCard, showToast]);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      await syncOrdersFromServer(false);
      if (active) {
        await handleDeepLink();
      }
    };
    void boot();
    return () => {
      active = false;
    };
  }, [handleDeepLink, syncOrdersFromServer]);

  // Refresh when returning to tab if > 15s since last sync, and react to cross-tab storage updates
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastSyncAtRef.current > 15000) {
        void syncOrdersFromServer(false);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === CUSTOMER_ORDERS_KEY) {
        if (customerIdRef.current) {
          setOrders(readStoredOrdersForCustomer(customerIdRef.current));
        }
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
    };
  }, [syncOrdersFromServer]);

  // Remove confirmation modal Escape key & focus restore
  useEffect(() => {
    if (!removeTarget) return;
    const prevFocus = removeTriggerRef.current;
    cancelRemoveBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setRemoveTarget(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        prevFocus.focus();
      }
    };
  }, [removeTarget]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleManualLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderNumber = lookupOrderId.trim().toUpperCase();
    const phoneLast10 = normalizeLast10(lookupPhone);
    if (!orderNumber || !phoneLast10) {
      setLookupFeedback({
        msg: 'Enter a valid Order ID and a 10-digit mobile number.',
        isError: true,
      });
      return;
    }

    setLookupSubmitting(true);
    try {
      const resp = await fetch('/api/store/orders/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderNumber, customerPhone: phoneLast10 }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        orders?: CustomerOrderRecord[];
        error?: string;
      };
      if (resp.ok && Array.isArray(data.orders) && data.orders.length > 0) {
        const found = data.orders[0];
        const key = String(found.orderNumber || orderNumber).trim().toUpperCase();
        manualLookupSetRef.current.add(key);
        const nextOrders = [
          { ...found, orderNumber: key, savedAt: new Date().toISOString() },
          ...ordersRef.current.filter((o) => String(o?.orderNumber || '').trim().toUpperCase() !== key),
        ];
        setOrders(nextOrders);
        writeStoredOrders(nextOrders, customerIdRef.current);
        setFilter('ALL');
        setExpandedKeys((prev) => new Set(prev).add(key));
        setLookupFeedback({ msg: `Loaded live details for Order ${key}.`, isError: false });
        showToast(`Order ${key} loaded`);
        scrollToOrderCard(key);
        return;
      }
      setLookupFeedback({
        msg: data.error || 'No matching order found for that Order ID and 10-digit mobile number.',
        isError: true,
      });
    } catch {
      setLookupFeedback({
        msg: 'Could not check order status right now. Please try again.',
        isError: true,
      });
    } finally {
      setLookupSubmitting(false);
    }
  };

  const handleCopyText = async (text: string, label: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const clean = String(text || '').trim();
    if (!clean) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(clean);
      } else {
        const ta = document.createElement('textarea');
        ta.value = clean;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(`${label} copied: ${clean}`);
    } catch {
      showToast(`Could not copy ${label}`);
    }
  };

  const handleConfirmRemove = () => {
    if (!removeTarget) return;
    const target = removeTarget.trim().toUpperCase();
    manualLookupSetRef.current.delete(target);
    const next = ordersRef.current.filter(
      (o) => String(o?.orderNumber || '').trim().toUpperCase() !== target
    );
    setOrders(next);
    writeStoredOrders(next, customerIdRef.current);
    setRemoveTarget(null);
    showToast(`Removed ${target} from this view`);
  };

  const handleDownloadPdf = async (
    order: CustomerOrderRecord,
    docType: 'tax_invoice' | 'credit_note',
    pdfUrl: string,
    fileName: string,
    e: React.MouseEvent<HTMLAnchorElement>
  ) => {
    e.preventDefault();
    const busyKey = `${order.orderNumber || order.id || ''}:${docType}`;
    if (downloadingPdfKey) return;
    setDownloadingPdfKey(busyKey);
    try {
      let res = await fetch(pdfUrl, { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 503) {
        const errData = (await res.clone().json().catch(() => null)) as { localFallback?: boolean } | null;
        if (errData?.localFallback) {
          res = await fetch('/api/store/orders/invoice-pdf', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order, docType }),
          });
        }
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody?.error || 'Could not download document PDF.');
      }
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/pdf')) {
        throw new Error('Server returned an unexpected response instead of PDF.');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const tmp = document.createElement('a');
      tmp.href = blobUrl;
      tmp.download = fileName;
      document.body.appendChild(tmp);
      tmp.click();
      document.body.removeChild(tmp);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not download document PDF.');
    } finally {
      setDownloadingPdfKey('');
    }
  };

  const resolveOrderItemImage = useCallback(
    (it: OrderItemRecord): string => {
      const pid = String(it.productId || it.id || '').trim();
      const sku = String(it.sku || '').trim().toUpperCase();
      const title = String(it.title || '').trim().toLowerCase();
      const matched = products.find(
        (p) =>
          (pid && p.id === pid) ||
          (sku && p.sku && p.sku.toUpperCase() === sku) ||
          (title && p.title && p.title.trim().toLowerCase() === title)
      );
      return sanitizeOrderImageUrl(
        it.image_url ||
          it.imageUrl ||
          it.image ||
          matched?.image_url ||
          (Array.isArray(matched?.images) ? matched.images[0] : '') ||
          ''
      );
    },
    [products]
  );

  const filterCounts = useMemo(
    () => ({
      ALL: orders.length,
      ACTIVE: orders.filter((o) => filterMatches(o, 'ACTIVE')).length,
      DISPATCHED: orders.filter((o) => filterMatches(o, 'DISPATCHED')).length,
      CLOSED: orders.filter((o) => filterMatches(o, 'CLOSED')).length,
    }),
    [orders]
  );

  const filteredOrders = useMemo(
    () => orders.filter((o) => filterMatches(o, filter)),
    [orders, filter]
  );

  const currentLoginNext = encodeURIComponent(`${location.pathname || '/my-orders'}${location.search || ''}`);

  const pushBtnClass = pushState.subscribed
    ? 'inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 border border-emerald-700 rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60'
    : pushState.permission === 'denied'
      ? 'inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-rose-800 bg-rose-50 border border-rose-200 rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60'
      : 'inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] border border-[#431067] rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60';

  return (
    <div>
      <NoticeMarquee />

      <section
        aria-labelledby="my-orders-heading"
        className="w-full lg:max-w-[94%] 2xl:max-w-[90%] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-20 lg:pb-16 space-y-6 sm:space-y-8"
      >
        {/* Header & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-stonewarm">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 id="my-orders-heading" className="font-display text-2xl sm:text-4xl font-semibold text-stone-900">
                My Orders
              </h1>
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-sand border border-stonewarm text-xs font-semibold text-[#431067] tabular-nums">
                {orders.length} {orders.length === 1 ? 'order' : 'orders'}
              </span>
              {isAuthenticated && customerCode && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F3ECF8] border border-[#431067]/25 font-mono text-xs font-bold text-[#431067]">
                  Customer ID: {customerCode}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              id="orders-push-toggle-btn"
              type="button"
              disabled={Boolean(pushState.busy)}
              onClick={handlePushToggle}
              className={pushBtnClass}
            >
              <i
                className={`fa-solid ${pushState.permission === 'denied' ? 'fa-bell-slash' : 'fa-bell'} text-xs`}
                aria-hidden="true"
              />
              <span>
                {pushState.subscribed
                  ? 'Order Alerts On'
                  : pushState.permission === 'denied'
                    ? 'Alerts Blocked'
                    : 'Enable Order Alerts'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void syncOrdersFromServer(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <i
                className={`fa-solid fa-arrows-rotate text-xs${isRefreshing ? ' animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh Status</span>
            </button>

            <button
              type="button"
              aria-expanded={lookupOpen}
              onClick={() => setLookupOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <i className="fa-solid fa-magnifying-glass text-xs text-gold-soft" aria-hidden="true" />
              <span>Find Order</span>
            </button>
          </div>
        </div>

        {/* Find / Track Any Order Card */}
        {lookupOpen && (
          <div className="bg-white border border-stonewarm rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5">
            <div>
              <h2 className="font-display text-base sm:text-lg font-semibold text-stone-900">
                Find or Import Order by ID &amp; Mobile
              </h2>
              <p className="text-xs text-stone-600 mt-0.5">
                Placed an order on another device? Enter your Order ID and 10-digit WhatsApp / Mobile number to load its live status.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleManualLookup(e)}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-3 items-end"
            >
              <div className="sm:col-span-5">
                <label
                  htmlFor="lookup-order-id"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-stone-600 mb-1"
                >
                  Order ID
                </label>
                <input
                  id="lookup-order-id"
                  type="text"
                  required
                  value={lookupOrderId}
                  onChange={(e) => setLookupOrderId(e.target.value)}
                  placeholder="e.g. NC-20260412-1042"
                  className="w-full px-3 py-2 text-xs sm:text-sm font-mono uppercase bg-ivory border border-stonewarm rounded-lg text-stone-900 placeholder:text-stone-400 placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="lookup-phone"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-stone-600 mb-1"
                >
                  10-Digit Mobile Number
                </label>
                <input
                  ref={lookupPhoneInputRef}
                  id="lookup-phone"
                  type="tel"
                  inputMode="numeric"
                  required
                  value={lookupPhone}
                  onChange={(e) => setLookupPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full px-3 py-2 text-xs sm:text-sm tabular-nums bg-ivory border border-stonewarm rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={lookupSubmitting}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer"
                >
                  <i className="fa-solid fa-truck-fast text-xs text-gold-soft" aria-hidden="true" />
                  <span>{lookupSubmitting ? 'Checking…' : 'Check & Save'}</span>
                </button>
              </div>
            </form>

            {lookupFeedback && (
              <p
                className={
                  lookupFeedback.isError
                    ? 'text-xs font-medium px-3 py-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200'
                    : 'text-xs font-medium px-3 py-2 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200'
                }
              >
                {lookupFeedback.msg}
              </p>
            )}
          </div>
        )}

        {/* Status Filter Tabs */}
        {orders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: 'All Orders' },
                { key: 'ACTIVE', label: 'Active' },
                { key: 'DISPATCHED', label: 'Dispatched' },
                { key: 'CLOSED', label: 'Cancelled / Refunded' },
              ] as const
            ).map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setFilter(tab.key)}
                  className={
                    active
                      ? 'px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#431067] text-white shadow-sm transition-colors cursor-pointer'
                      : 'px-3.5 py-1.5 text-xs font-medium rounded-lg bg-white text-stone-700 border border-stonewarm hover:border-[#431067]/40 transition-colors cursor-pointer'
                  }
                >
                  {tab.label} (<span className="tabular-nums">{filterCounts[tab.key]}</span>)
                </button>
              );
            })}
          </div>
        )}

        {/* Orders List */}
        {filteredOrders.length > 0 ? (
          <div className="space-y-5 2xl:grid 2xl:grid-cols-2 2xl:gap-6 2xl:space-y-0 2xl:items-start">
            {filteredOrders.map((order) => {
              const orderKey = String(order.orderNumber || '').trim().toUpperCase();
              const isExpanded = expandedKeys.has(orderKey);
              const isHighlighted = highlightedKey === orderKey;
              const bodyId = `order-body-${orderKey.replace(/[^A-Z0-9_-]/g, '_')}`;
              const st = getNormalizedOrderStatus(order);
              const isPaid = isOrderPaidFlag(order);
              const statusLabel = getOrderStatusLabel(order);
              const tone = getOrderStatusTone(st, isPaid);
              const createdLabel = formatOrderTimestamp(order.createdAt || order.savedAt);
              const items = Array.isArray(order.items) ? order.items : [];
              const itemsCount =
                Number(order.totalUnits) ||
                items.reduce((s, it) => s + (Number(it?.quantity) || 0), 0);
              const addressText =
                order.deliveryAddress ||
                [
                  order.doorNumber,
                  order.streetName,
                  order.townVillage,
                  order.cityName,
                  order.deliveryState,
                  order.pincode,
                ]
                  .filter(Boolean)
                  .join(', ');

              const dispatch =
                order.dispatchDetails && typeof order.dispatchDetails === 'object'
                  ? order.dispatchDetails
                  : null;
              const dispatchAwb = String(dispatch?.awbNumber || '').trim();
              const hasStAwb = /^\d{8,15}$/.test(dispatchAwb);
              const explicitTrackingMode = String(dispatch?.trackingMode || '').trim().toUpperCase();
              const explicitCourierCode = String(dispatch?.courierCode || '').trim().toUpperCase();
              const dispatchCourierName = String(dispatch?.courierName || '').trim();
              const dispatchRawTrackingLink = String(dispatch?.trackingLink || '').trim();
              const isStCourierPartner =
                explicitTrackingMode !== 'PORTAL_LINK' &&
                (explicitCourierCode === 'ST_COURIER' ||
                  explicitTrackingMode === 'ST_COURIER' ||
                  dispatchCourierName.toUpperCase() === 'ST_COURIER' ||
                  /\bst[\s_-]*courier\b/i.test(dispatchCourierName) ||
                  /stcourier\.com/i.test(dispatchRawTrackingLink));
              const isStCourier = Boolean(hasStAwb && dispatch && isStCourierPartner);
              const hasDispatchInfo = Boolean(
                st === 'Dispatched' ||
                  order.dispatchedAt ||
                  (dispatch &&
                    (dispatch.dispatchedAt ||
                      dispatch.courierName ||
                      dispatch.awbNumber ||
                      dispatch.trackingLink))
              );
              const safeTrackHref = (() => {
                const raw =
                  dispatchRawTrackingLink ||
                  (isStCourier ? 'https://stcourier.com/track/shipment' : '');
                if (!raw) return '';
                const replaced = dispatchAwb
                  ? raw.replace(
                      /\{\{\s*(awb|awbnumber|trackingnumber)\s*\}\}|\{\s*(awb|awbnumber|trackingnumber)\s*\}/gi,
                      () => encodeURIComponent(dispatchAwb)
                    )
                  : raw;
                return sanitizeSafeHttpUrl(replaced);
              })();

              const refund =
                order.refundDetails && typeof order.refundDetails === 'object'
                  ? order.refundDetails
                  : null;
              const hasCancelOrRefund = Boolean(
                isOrderClosedStatus(order) ||
                  order.cancellationReason ||
                  (refund && (refund.amount || refund.refNumber))
              );
              const cn =
                order.creditNote && typeof order.creditNote === 'object' ? order.creditNote : null;
              const isOrderRefunded = order.refundStatus === 'Refunded' || st === 'Refunded';
              const cnNumber =
                cn?.creditNoteNumber ||
                refund?.creditNoteNumber ||
                (isOrderRefunded ? (order.orderNumber ? `CN-${order.orderNumber}` : `CN-${order.id || ''}`) : '');
              const cnReason =
                cn?.reason ||
                refund?.creditNoteReason ||
                refund?.notes ||
                order.cancellationReason ||
                '';
              const cnDamaged = Boolean(
                cn?.isDamagedReturn || refund?.isDamagedReturn || /damag/i.test(cnReason)
              );
              const cnReversedGst = Number(cn?.breakdown?.totals?.totalGst || 0);

              const headerThumbItems = items.slice(0, 2);
              const extraHeaderThumbCount = Math.max(0, items.length - 2);
              const primaryItem = items[0] || null;
              const primaryTitle =
                primaryItem && primaryItem.title
                  ? String(primaryItem.title).trim()
                  : 'Neydhal Atelier Order';
              const extraItemTitlesCount = Math.max(0, items.length - 1);
              const primarySku = primaryItem && primaryItem.sku ? String(primaryItem.sku).trim() : '';
              const primarySize =
                primaryItem && primaryItem.size ? String(primaryItem.size).trim() : '';
              const totalAmountValue = Number(
                order.subtotal != null ? order.subtotal : order.itemsSubtotal || 0
              );
              const savingsValue = Number(order.totalSavings) || 0;
              const deliveryHint = String(order.cityName || order.deliveryState || '').trim();
              const paymentModeShort = String(order.paymentMode || '').trim();
              const paymentRefId = String(order.razorpayPaymentId || order.paymentUtr || '').trim();
              const cardAccentClass =
                st === 'Dispatched'
                  ? 'border-t-emerald-600'
                  : isOrderClosedStatus(order)
                    ? 'border-t-rose-500'
                    : 'border-t-[#431067]';

              const ps = String(order.paymentStatus || '').trim();
              const stepIndex =
                st === 'Dispatched'
                  ? 4
                  : st === 'Paid' || ps === 'Paid'
                    ? 3
                    : st === 'Confirmed' || st === 'Payment Sent' || ps === 'Link Sent'
                      ? 2
                      : 1;

              const summaryChipNodes: React.ReactNode[] = [
                <span key="pieces" className="inline-flex items-center gap-1 font-medium text-stone-700 tabular-nums">
                  <i className="fa-solid fa-bag-shopping text-[10px] text-[#431067]" aria-hidden="true" />
                  {itemsCount} {itemsCount === 1 ? 'piece' : 'pieces'}
                </span>,
              ];
              if (primarySku && extraItemTitlesCount === 0) {
                summaryChipNodes.push(
                  <span key="sku" className="font-mono font-semibold text-[#431067]">
                    {primarySku}
                  </span>
                );
              }
              if (primarySize && extraItemTitlesCount === 0) {
                summaryChipNodes.push(
                  <span key="size" className="text-stone-600">
                    Size: <strong className="font-semibold text-stone-800">{primarySize}</strong>
                  </span>
                );
              }
              if (paymentModeShort) {
                summaryChipNodes.push(
                  <span key="pay" className="inline-flex items-center gap-1 text-stone-600">
                    <i className="fa-solid fa-credit-card text-[10px] text-stone-400" aria-hidden="true" />
                    {paymentModeShort}
                  </span>
                );
              }
              if (deliveryHint) {
                summaryChipNodes.push(
                  <span key="loc" className="inline-flex items-center gap-1 text-stone-600">
                    <i className="fa-solid fa-location-dot text-[10px] text-stone-400" aria-hidden="true" />
                    {deliveryHint}
                  </span>
                );
              }
              if (hasDispatchInfo && dispatchAwb) {
                summaryChipNodes.push(
                  <span key="awb" className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                    <i className="fa-solid fa-truck-fast text-[10px]" aria-hidden="true" />
                    AWB: <code className="font-mono font-semibold">{dispatchAwb}</code>
                  </span>
                );
              }

              const docKey = String(order.id || order.orderNumber || '');
              const tokenQs = order.invoiceToken
                ? `&token=${encodeURIComponent(order.invoiceToken)}`
                : '';
              const invPdfUrl = `/api/store/orders/${encodeURIComponent(docKey)}/invoice?format=pdf${tokenQs}`;
              const invPdfName = `${
                (
                  order.invoiceNumber ||
                  (order.orderNumber ? `INV-${order.orderNumber}` : `INV-${order.id || 'ORDER'}`)
                ).replace(/[^A-Za-z0-9_-]/g, '_') || 'Tax_Invoice'
              }.pdf`;
              const cnPdfUrl = `/api/store/orders/${encodeURIComponent(docKey)}/invoice?format=pdf&doc=credit_note${tokenQs}`;
              const cnPdfName = `${(cnNumber || `CN-${order.orderNumber || order.id || 'ORDER'}`).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
              const invBusy = downloadingPdfKey === `${docKey}:tax_invoice`;
              const cnBusy = downloadingPdfKey === `${docKey}:credit_note`;

              const toggleExpanded = () => {
                setExpandedKeys((prev) => {
                  const next = new Set(prev);
                  if (next.has(orderKey)) next.delete(orderKey);
                  else next.add(orderKey);
                  return next;
                });
              };

              return (
                <article
                  key={orderKey || docKey}
                  data-order-number={orderKey}
                  className={`bg-white border border-stonewarm border-t-[3px] ${cardAccentClass} rounded-2xl shadow-sm hover:shadow-md transition-all overflow-hidden${
                    isHighlighted ? ' ring-2 ring-[#431067] ring-offset-2' : ''
                  }`}
                >
                  {/* Collapsible Card Header */}
                  <div
                    onClick={toggleExpanded}
                    className={`bg-white ${isExpanded ? 'border-b border-stonewarm ' : ''}cursor-pointer select-none transition-colors group`}
                  >
                    <div className="px-4 sm:px-5 py-2.5 bg-sand/65 group-hover:bg-sand/85 border-b border-stonewarm/70 flex flex-wrap items-center justify-between gap-2 transition-colors">
                      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#431067] text-white shadow-xs">
                          <code className="font-mono text-[11px] sm:text-xs font-bold tracking-wide">
                            {order.orderNumber}
                          </code>
                          <button
                            type="button"
                            onClick={(e) => void handleCopyText(order.orderNumber || '', 'Order ID', e)}
                            aria-label={`Copy Order ID ${order.orderNumber}`}
                            className="text-gold-soft hover:text-white pl-0.5 cursor-pointer"
                          >
                            <i className="fa-regular fa-copy text-[11px]" aria-hidden="true" />
                          </button>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs text-stone-600 font-medium">
                          <i className="fa-regular fa-calendar text-[11px] text-stone-400" aria-hidden="true" />
                          <span>{createdLabel}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${tone.cls}`}
                        >
                          <i className={`fa-solid ${tone.icon} text-[10px]`} aria-hidden="true" />
                          <span>{statusLabel}</span>
                        </span>
                        <PaymentBadge order={order} />
                      </div>
                    </div>

                    <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-white group-hover:bg-ivory/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 transition-colors">
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        {headerThumbItems.length > 0 ? (
                          <div className="flex items-center -space-x-2 shrink-0" aria-label="Ordered item previews">
                            {headerThumbItems.map((it, idx) => (
                              <OrderItemThumbnail
                                key={`${orderKey}-thumb-${idx}`}
                                src={resolveOrderItemImage(it)}
                                alt={it?.title || it?.sku || 'Product'}
                                category={it?.category}
                                iconClassName="text-base"
                                className={`${
                                  idx === 0
                                    ? 'w-14 h-14 sm:w-16 sm:h-16 z-10'
                                    : 'w-12 h-12 sm:w-14 sm:h-14 z-0 opacity-95'
                                } rounded-xl bg-ivory border-2 border-white ring-1 ring-stonewarm overflow-hidden shrink-0 flex items-center justify-center shadow-xs`}
                              />
                            ))}
                            {extraHeaderThumbCount > 0 && (
                              <span className="w-9 h-9 rounded-xl bg-sand border-2 border-white ring-1 ring-stonewarm text-[11px] font-bold text-[#431067] inline-flex items-center justify-center shrink-0 z-20 shadow-xs">
                                +{extraHeaderThumbCount}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-ivory border border-stonewarm overflow-hidden shrink-0 flex items-center justify-center">
                            <i className="fa-solid fa-box-open text-[#431067] text-base" aria-hidden="true" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                            <h3 className="font-display text-base sm:text-[17px] font-semibold text-stone-900 truncate leading-snug">
                              {primaryTitle}
                            </h3>
                            {extraItemTitlesCount > 0 && (
                              <span className="text-[11px] font-semibold text-[#431067] shrink-0">
                                +{extraItemTitlesCount} more{' '}
                                {extraItemTitlesCount === 1 ? 'item' : 'items'}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs leading-relaxed">
                            {summaryChipNodes.map((node, idx) => (
                              <React.Fragment key={idx}>
                                {idx > 0 && (
                                  <span className="text-stone-300" aria-hidden="true">
                                    •
                                  </span>
                                )}
                                {node}
                              </React.Fragment>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-stonewarm/60 shrink-0">
                        <div className="text-left sm:text-right leading-tight">
                          <p className="text-[10px] uppercase tracking-[0.14em] font-semibold text-stone-500">
                            Order Total
                          </p>
                          <p className="text-lg sm:text-xl font-bold text-[#431067] tabular-nums">
                            ₹{formatInr(totalAmountValue)}
                          </p>
                          {savingsValue > 0 && (
                            <p className="text-[10px] font-semibold text-emerald-700 tabular-nums">
                              Saved ₹{formatInr(savingsValue)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-controls={bodyId}
                          aria-label={`${isExpanded ? 'Collapse' : 'Open'} order ${order.orderNumber} details`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleExpanded();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold text-[#431067] bg-sand/70 group-hover:bg-sand border border-[#431067]/20 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067]"
                        >
                          <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                          <i
                            className={`fa-solid fa-chevron-down text-[10px] transition-transform duration-200${
                              isExpanded ? ' rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Body */}
                  {isExpanded && (
                    <div id={bodyId} className="p-4 sm:p-5 space-y-4">
                      {/* 4-Step Progress Stepper + Animated Storytelling Scene */}
                      {!isOrderClosedStatus(order) && (
                        <div className="bg-ivory/80 border border-stonewarm/80 rounded-xl p-3 sm:px-5 sm:py-3.5">
                          <div className="grid grid-cols-4 gap-2">
                            {(
                              [
                                { num: 1, label: 'Placed' },
                                { num: 2, label: 'Confirmed' },
                                { num: 3, label: 'Paid' },
                                { num: 4, label: 'Dispatched' },
                              ] as const
                            ).map((s) => {
                              const reached = stepIndex >= s.num;
                              const current = stepIndex === s.num;
                              return (
                                <div key={s.num} className="flex flex-col items-center text-center gap-1">
                                  <span
                                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[11px] font-bold border ${
                                      reached
                                        ? 'bg-[#431067] text-white border-[#431067]'
                                        : 'bg-white text-stone-400 border-stonewarm'
                                    } ${current ? 'ring-2 ring-gold-soft ring-offset-1' : ''}`}
                                  >
                                    {reached ? (
                                      <i className="fa-solid fa-check text-[10px]" aria-hidden="true" />
                                    ) : (
                                      s.num
                                    )}
                                  </span>
                                  <span
                                    className={`text-[10px] sm:text-xs font-semibold ${
                                      reached ? 'text-[#431067]' : 'text-stone-400'
                                    }`}
                                  >
                                    {s.label}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                          <OrderStageStoryScene stepIndex={stepIndex} />
                        </div>
                      )}

                      {/* Courier Dispatch Details & ST Courier Live Tracker */}
                      {hasDispatchInfo && (
                        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 sm:p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-900">
                                  <i className="fa-solid fa-truck-fast text-emerald-700" aria-hidden="true" />
                                  <span>Courier Dispatch Details</span>
                                </span>
                                {(order.dispatchedAt || dispatch?.dispatchedAt) && (
                                  <span className="text-[11px] text-emerald-800/80">
                                    {formatOrderTimestamp(order.dispatchedAt || dispatch?.dispatchedAt)}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs sm:text-sm text-stone-800 flex flex-wrap items-center gap-x-4 gap-y-1">
                                {dispatch?.courierName && (
                                  <span>
                                    <strong>Partner:</strong> {dispatch.courierName}
                                  </span>
                                )}
                                {dispatch?.awbNumber && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <strong>AWB:</strong>{' '}
                                    <code className="font-mono font-semibold text-[#431067]">
                                      {dispatch.awbNumber}
                                    </code>
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        void handleCopyText(dispatch.awbNumber || '', 'AWB', e)
                                      }
                                      className="text-[11px] text-[#431067] hover:underline font-medium cursor-pointer"
                                    >
                                      Copy
                                    </button>
                                  </span>
                                )}
                                {dispatch?.customerCarePhone && (
                                  <span>
                                    <strong>Care:</strong> {dispatch.customerCarePhone}
                                  </span>
                                )}
                                {dispatch?.supportEmail && (
                                  <span>
                                    <strong>Support Email:</strong>{' '}
                                    <a
                                      href={`mailto:${dispatch.supportEmail}`}
                                      className="text-[#431067] underline underline-offset-2"
                                    >
                                      {dispatch.supportEmail}
                                    </a>
                                  </span>
                                )}
                              </div>
                            </div>
                            {isStCourier && safeTrackHref && (
                              <a
                                href={safeTrackHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                              >
                                <i className="fa-solid fa-arrow-up-right-from-square text-[11px]" aria-hidden="true" />
                                <span>Courier Portal</span>
                              </a>
                            )}
                          </div>

                          {isStCourier ? (
                            <ShipmentTracker
                              awb={dispatchAwb}
                              orderNumber={order.orderNumber}
                              courierName={dispatchCourierName || 'ST Courier'}
                            />
                          ) : (
                            <div className="rounded-xl border border-[#E2D6EC] bg-white px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <p className="text-xs font-semibold text-[#431067] flex items-center gap-1.5">
                                  <i className="fa-solid fa-arrow-up-right-from-square text-[11px]" aria-hidden="true" />
                                  <span>Track via {dispatchCourierName || 'Courier'} Portal</span>
                                </p>
                                <p className="text-[11px] text-stone-600 leading-relaxed">
                                  {safeTrackHref ? (
                                    <>
                                      Use your AWB number
                                      {dispatchAwb ? (
                                        <>
                                          {' '}
                                          (
                                          <code className="font-mono font-semibold text-[#431067]">
                                            {dispatchAwb}
                                          </code>
                                          )
                                        </>
                                      ) : null}{' '}
                                      on the official courier tracking portal for live scan updates.
                                    </>
                                  ) : (
                                    <>
                                      Contact {dispatchCourierName || 'the courier partner'} with your
                                      AWB number{dispatchAwb ? ` (${dispatchAwb})` : ''} for live
                                      shipment updates.
                                    </>
                                  )}
                                </p>
                                {safeTrackHref && (
                                  <p className="text-[11px] text-stone-500 break-all">
                                    <a
                                      href={safeTrackHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="underline hover:text-[#431067]"
                                    >
                                      {safeTrackHref}
                                    </a>
                                  </p>
                                )}
                              </div>
                              {safeTrackHref && (
                                <a
                                  href={safeTrackHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
                                >
                                  <i className="fa-solid fa-truck-fast text-[11px] text-gold-soft" aria-hidden="true" />
                                  <span>Open Courier Portal</span>
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Cancellation / Refund / GST Credit Note */}
                      {hasCancelOrRefund && (
                        <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 sm:p-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
                              <i className="fa-solid fa-circle-info" aria-hidden="true" />
                              <span>
                                {isOrderRefunded
                                  ? 'Cancellation, Refund & GST Credit Note'
                                  : 'Order Cancellation Note'}
                              </span>
                            </p>
                            {isOrderRefunded && cnNumber && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-white text-rose-800 border border-rose-200">
                                {cnNumber}
                              </span>
                            )}
                          </div>
                          {cnReason && (
                            <p className="text-xs sm:text-sm text-stone-800">
                              <strong>Reason:</strong> {cnReason}
                              {cnDamaged && (
                                <span className="text-rose-700 font-semibold">
                                  {' '}
                                  (Damaged Product Return)
                                </span>
                              )}
                            </p>
                          )}
                          {refund && (refund.amount || refund.mode || refund.refNumber) && (
                            <p className="text-xs text-stone-700 flex flex-wrap gap-x-4 gap-y-1">
                              {refund.amount && (
                                <span>
                                  <strong>Refunded:</strong> ₹{formatInr(refund.amount)}
                                </span>
                              )}
                              {cnReversedGst > 0 && (
                                <span>
                                  <strong>GST Reversed:</strong> ₹
                                  {cnReversedGst.toLocaleString('en-IN', {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </span>
                              )}
                              {refund.mode && (
                                <span>
                                  <strong>Mode:</strong> {refund.mode}
                                </span>
                              )}
                              {refund.refNumber && (
                                <span>
                                  <strong>Ref No:</strong>{' '}
                                  <code className="font-mono">{refund.refNumber}</code>
                                </span>
                              )}
                              {(order.refundedAt || refund.refundedAt) && (
                                <span>
                                  <strong>Date:</strong>{' '}
                                  {formatOrderTimestamp(order.refundedAt || refund.refundedAt)}
                                </span>
                              )}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Line Items */}
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#431067] mb-1">
                          Items ({itemsCount} {itemsCount === 1 ? 'piece' : 'pieces'})
                        </p>
                        <div className="divide-y divide-stonewarm/50">
                          {items.length > 0 ? (
                            items.map((it, idx) => {
                              const title = it.title || 'Neydhal Piece';
                              const sku = it.sku || '';
                              const size = it.size || 'Standard';
                              const qty = Math.max(1, parseInt(String(it.quantity), 10) || 1);
                              const unitPrice = Number(it.unitPrice) || 0;
                              const lineTotal = Number(it.lineTotal) || unitPrice * qty;
                              const pid = String(it.productId || it.id || '').trim();
                              const itemTo = pid
                                ? `/product?id=${encodeURIComponent(pid)}&size=${encodeURIComponent(size)}`
                                : '';
                              const thumbSrc = resolveOrderItemImage(it);
                              const thumbBoxClass =
                                'w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-ivory border border-stonewarm overflow-hidden shrink-0 flex items-center justify-center hover:border-[#431067]/50 transition-colors';

                              return (
                                <div
                                  key={`${orderKey}-item-${idx}`}
                                  className="flex items-start sm:items-center justify-between gap-3 py-2.5"
                                >
                                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                                    {itemTo ? (
                                      <Link to={itemTo} className="shrink-0">
                                        <OrderItemThumbnail
                                          src={thumbSrc}
                                          alt={title}
                                          category={it.category}
                                          className={thumbBoxClass}
                                        />
                                      </Link>
                                    ) : (
                                      <OrderItemThumbnail
                                        src={thumbSrc}
                                        alt={title}
                                        category={it.category}
                                        className={thumbBoxClass}
                                      />
                                    )}
                                    <div className="min-w-0 flex-1">
                                      {itemTo ? (
                                        <Link
                                          to={itemTo}
                                          className="font-display text-sm sm:text-base font-semibold text-stone-900 hover:text-[#431067] transition-colors"
                                        >
                                          {title}
                                        </Link>
                                      ) : (
                                        <span className="font-display text-sm sm:text-base font-semibold text-stone-900">
                                          {title}
                                        </span>
                                      )}
                                      <p className="text-[11px] sm:text-xs text-stone-600 mt-0.5 flex flex-wrap items-center gap-x-2">
                                        {sku && (
                                          <>
                                            <span className="font-mono font-semibold text-[#431067]">
                                              {sku}
                                            </span>
                                            <span>·</span>
                                          </>
                                        )}
                                        <span>Size: {size}</span>
                                        <span>·</span>
                                        <span className="tabular-nums">Qty: {qty}</span>
                                        {unitPrice > 0 && <span>× ₹{formatInr(unitPrice)}</span>}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="text-right shrink-0 tabular-nums font-bold text-sm text-stone-900">
                                    ₹{formatInr(lineTotal)}
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <p className="text-xs text-stone-500 py-2">Item details unavailable</p>
                          )}
                        </div>
                      </div>

                      {/* Delivery & Totals Grid */}
                      <div className="pt-3 border-t border-stonewarm/70 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
                        {order.trackingOnly ? (
                          <div className="space-y-2 text-stone-600">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                              Order Tracking Summary
                            </p>
                            {order.deliveryState && (
                              <p className="text-xs text-stone-700 font-medium">
                                Delivery State:{' '}
                                <span className="text-stone-900 font-semibold">
                                  {order.deliveryState}
                                </span>
                              </p>
                            )}
                            {paymentModeShort && (
                              <p className="text-xs text-stone-700 font-medium">
                                Payment Method:{' '}
                                <span className="text-stone-900 font-semibold">
                                  {paymentModeShort}
                                </span>
                              </p>
                            )}
                            <p className="text-[11px] text-stone-500 pt-1">
                              Need your full delivery address or GST invoice?
                              <Link
                                to={`/customer-login?next=${currentLoginNext}`}
                                className="font-semibold text-[#431067] hover:underline ml-1"
                              >
                                Sign in to view
                              </Link>
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-1 text-stone-600">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                              Delivery &amp; Tax Invoice Details
                            </p>
                            <p className="font-semibold text-stone-900">
                              {order.customerName || 'Customer'}
                              {order.customerPhone && (
                                <>
                                  {' '}
                                  ·{' '}
                                  <span className="tabular-nums font-normal text-stone-600">
                                    {order.customerPhone}
                                  </span>
                                </>
                              )}
                            </p>
                            {order.customerEmail && (
                              <p className="text-xs text-stone-600 break-all">{order.customerEmail}</p>
                            )}
                            {addressText && (
                              <p className="text-xs text-stone-600 leading-relaxed">{addressText}</p>
                            )}
                            <p className="text-[11px] text-stone-600 font-medium">
                              Invoice Type:{' '}
                              {order.customerGstin ? (
                                <>
                                  <span className="font-semibold text-emerald-700">
                                    B2B Tax Invoice
                                  </span>
                                  {order.customerBusinessName
                                    ? ` · ${order.customerBusinessName}`
                                    : ''}{' '}
                                  (
                                  <code className="font-mono text-[#431067]">
                                    {order.customerGstin}
                                  </code>
                                  )
                                </>
                              ) : (
                                <span className="font-semibold text-stone-800">
                                  B2C Tax Invoice
                                </span>
                              )}
                            </p>
                            {paymentModeShort && (
                              <p className="text-[11px] text-stone-600 font-medium">
                                Payment Method:{' '}
                                <span className="text-stone-900 font-semibold">
                                  {paymentModeShort}
                                </span>
                              </p>
                            )}
                            {paymentRefId && (
                              <p className="text-[11px] text-emerald-700 font-medium">
                                Payment ID / Ref: <code className="font-mono">{paymentRefId}</code>{' '}
                                <button
                                  type="button"
                                  onClick={(e) => void handleCopyText(paymentRefId, 'Payment ID', e)}
                                  className="text-[11px] text-[#431067] hover:underline font-medium cursor-pointer ml-1"
                                >
                                  Copy
                                </button>
                              </p>
                            )}
                          </div>
                        )}

                        <div className="bg-ivory border border-stonewarm/80 rounded-xl p-3.5 space-y-1.5 tabular-nums">
                          {Number(order.itemsSubtotal) > 0 && (
                            <div className="flex justify-between text-xs text-stone-600">
                              <span>Items Subtotal (Incl. GST)</span>
                              <span>₹{formatInr(order.itemsSubtotal)}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-xs text-stone-600">
                            <span>
                              {Number(order.packagingCharge) > 0
                                ? 'Shipping & Packaging (Incl. GST)'
                                : 'Delivery Charge (Incl. GST)'}
                            </span>
                            <span>
                              {Number(order.deliveryCharge) > 0
                                ? `₹${formatInr(order.deliveryCharge)}`
                                : 'Free'}
                            </span>
                          </div>
                          {Number(order.packagingCharge) > 0 && (
                            <div className="flex justify-between text-[11px] text-stone-500">
                              <span>
                                (Shipping ₹
                                {formatInr(
                                  Math.max(
                                    0,
                                    Number(
                                      order.shippingCharge != null
                                        ? order.shippingCharge
                                        : (Number(order.deliveryCharge) || 0) -
                                            (Number(order.packagingCharge) || 0)
                                    )
                                  )
                                )}{' '}
                                + Packaging ₹{formatInr(order.packagingCharge)})
                              </span>
                              <span />
                            </div>
                          )}
                          {Number(order.totalSavings) > 0 && (
                            <div className="flex justify-between text-xs text-emerald-700 font-medium">
                              <span>Discount Savings</span>
                              <span>-₹{formatInr(order.totalSavings)}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-sm sm:text-base font-bold text-[#431067] pt-1.5 border-t border-stonewarm/70">
                            <span>Order Total</span>
                            <span>₹{formatInr(order.subtotal)}</span>
                          </div>
                        </div>
                      </div>

                      {/* Invoice / Credit Note Actions + Remove */}
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {hasDispatchInfo && !order.trackingOnly && (
                            <>
                              <a
                                href={invPdfUrl}
                                download={invPdfName}
                                onClick={(e) =>
                                  void handleDownloadPdf(order, 'tax_invoice', invPdfUrl, invPdfName, e)
                                }
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[#431067] bg-sand/70 hover:bg-sand border border-[#431067]/25 rounded-lg transition-colors${
                                  invBusy ? ' opacity-60 pointer-events-none' : ''
                                }`}
                              >
                                <i
                                  className={`fa-solid ${invBusy ? 'fa-spinner fa-spin' : 'fa-file-pdf'} text-[11px]`}
                                  aria-hidden="true"
                                />
                                <span>
                                  {invBusy ? 'Generating PDF…' : 'Download Tax Invoice (PDF)'}
                                </span>
                              </a>

                              <Link
                                to={`/tax-invoice?orderId=${encodeURIComponent(docKey)}${tokenQs}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 bg-white hover:bg-sand/40 border border-stonewarm rounded-lg transition-colors"
                              >
                                <i className="fa-solid fa-file-invoice text-[11px]" aria-hidden="true" />
                                <span>View Tax Invoice</span>
                              </Link>

                              {isOrderRefunded && (
                                <>
                                  <a
                                    href={cnPdfUrl}
                                    download={cnPdfName}
                                    onClick={(e) =>
                                      void handleDownloadPdf(
                                        order,
                                        'credit_note',
                                        cnPdfUrl,
                                        cnPdfName,
                                        e
                                      )
                                    }
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors${
                                      cnBusy ? ' opacity-60 pointer-events-none' : ''
                                    }`}
                                  >
                                    <i
                                      className={`fa-solid ${
                                        cnBusy ? 'fa-spinner fa-spin' : 'fa-file-circle-minus'
                                      } text-[11px]`}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {cnBusy ? 'Generating PDF…' : 'Download Credit Note (PDF)'}
                                    </span>
                                  </a>

                                  <Link
                                    to={`/tax-invoice?orderId=${encodeURIComponent(docKey)}&doc=credit_note${tokenQs}`}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-rose-800 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors"
                                  >
                                    <i className="fa-solid fa-receipt text-[11px]" aria-hidden="true" />
                                    <span>View Credit Note</span>
                                  </Link>
                                </>
                              )}
                            </>
                          )}
                        </div>

                        {order.trackingOnly ? (
                          <span className="text-[11px] text-stone-500 italic">
                            Showing live order status from tracking link
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              removeTriggerRef.current = e.currentTarget;
                              setRemoveTarget(orderKey);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-stone-500 hover:text-rose-700 rounded-lg transition-colors cursor-pointer"
                          >
                            <i className="fa-regular fa-trash-can text-[11px]" aria-hidden="true" />
                            <span>Remove from Device</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          /* Empty State */
          <div className="text-center py-14 px-4 bg-white border border-stonewarm rounded-2xl shadow-sm">
            <div className="w-14 h-14 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-4 border border-stonewarm">
              <i className="fa-solid fa-box-open text-2xl" aria-hidden="true" />
            </div>
            <h2 className="font-display text-2xl font-semibold text-stone-900">
              {orders.length > 0
                ? 'No orders match this filter'
                : authChecked && isAuthenticated
                  ? 'No orders on your account yet'
                  : 'No orders saved on this device yet'}
            </h2>
            <p className="mt-2 text-sm text-stone-600 max-w-md mx-auto">
              {orders.length > 0
                ? 'Try switching to All Orders to view your full history.'
                : authChecked && isAuthenticated
                  ? 'Orders placed while signed in will appear here automatically. You can also load an older order using Find Order above.'
                  : 'Orders you place here appear automatically with live courier & payment updates. You can also load an existing order above using its Order ID and 10-digit mobile number.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {orders.length === 0 && authChecked && !isAuthenticated && (
                <Link
                  to={`/customer-login?next=${currentLoginNext}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors"
                >
                  <i className="fa-regular fa-user text-xs text-gold-soft" aria-hidden="true" />
                  <span>Sign In to My Account</span>
                </Link>
              )}
              <Link
                to="/search"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg shadow-sm transition-colors"
              >
                <i className="fa-solid fa-magnifying-glass text-xs" aria-hidden="true" />
                <span>Search Collection</span>
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* Remove Order Confirmation Modal */}
      {removeTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-order-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRemoveTarget(null);
          }}
        >
          <div className="w-full max-w-md bg-white border border-stonewarm rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-sand/70 border-b border-stonewarm flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <i className="fa-regular fa-trash-can text-sm" aria-hidden="true" />
              </div>
              <h2
                id="remove-order-modal-title"
                className="font-display text-lg font-semibold text-stone-900"
              >
                Remove Order from Device?
              </h2>
            </div>
            <div className="p-5 space-y-2 text-sm text-stone-600">
              <p>
                Remove Order{' '}
                <code className="font-mono font-bold text-[#431067]">{removeTarget}</code> from this
                device&apos;s saved order list?
              </p>
              <p className="text-xs text-stone-500">
                This does not cancel or delete your order on our server. You can import it again
                anytime using Find Order.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-ivory border-t border-stonewarm flex items-center justify-end gap-2">
              <button
                ref={cancelRemoveBtnRef}
                type="button"
                onClick={() => setRemoveTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-stone-700 bg-white hover:bg-stone-100 border border-stonewarm rounded-lg transition-colors cursor-pointer"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={handleConfirmRemove}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MyOrdersPage;
