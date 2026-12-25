import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ADMIN_BEARER_KEY, readPortalToken, STAFF_BEARER_KEY, usePortalPageMeta } from '../lib/portalAuth';

const LEGACY_CUSTOMER_ORDERS_KEY = 'nc_customer_orders_v1';
const CURRENT_CUSTOMER_ORDERS_KEY = 'neydhal_customer_orders_v1';

const INDIA_STATE_GST_CODES: Record<string, string> = {
  'Jammu & Kashmir': '01',
  'Himachal Pradesh': '02',
  Punjab: '03',
  Chandigarh: '04',
  Uttarakhand: '05',
  Haryana: '06',
  Delhi: '07',
  Rajasthan: '08',
  'Uttar Pradesh': '09',
  Bihar: '10',
  Sikkim: '11',
  'Arunachal Pradesh': '12',
  Nagaland: '13',
  Manipur: '14',
  Mizoram: '15',
  Tripura: '16',
  Meghalaya: '17',
  Assam: '18',
  'West Bengal': '19',
  Jharkhand: '20',
  Odisha: '21',
  Chhattisgarh: '22',
  'Madhya Pradesh': '23',
  Gujarat: '24',
  'Dadra & Nagar Haveli and Daman & Diu': '26',
  Maharashtra: '27',
  'Andhra Pradesh': '37',
  Karnataka: '29',
  Goa: '30',
  Lakshadweep: '31',
  Kerala: '32',
  'Tamil Nadu': '33',
  Puducherry: '34',
  'Andaman & Nicobar Islands': '35',
  Telangana: '36',
  Ladakh: '38',
};

const STATE_BY_CODE: Record<string, string> = Object.entries(INDIA_STATE_GST_CODES).reduce(
  (acc, [state, code]) => {
    acc[code] = state;
    return acc;
  },
  {} as Record<string, string>
);

interface SellerTaxProfile {
  legalName: string;
  tradeName: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  address: string;
  shipFromAddress: string;
  state: string;
  stateCode: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  bankBranch: string;
  termsAndConditions: string;
  signatureImageUrl: string;
}

const SELLER_DEFAULT_PROFILE: SellerTaxProfile = {
  legalName: 'Neydhal Clothing',
  tradeName: 'Neydhal Clothing',
  gstin: '',
  pan: '',
  phone: '',
  email: '',
  address: 'Tamil Nadu, India',
  shipFromAddress: '',
  state: 'Tamil Nadu',
  stateCode: '33',
  bankName: '',
  bankAccountNo: '',
  bankIfsc: '',
  bankBranch: '',
  termsAndConditions:
    '1. Goods once sold can only be returned or exchanged for manufacturing defects / transit damage per store policy.\n2. All disputes are subject to jurisdiction of the Seller Origin State courts.\n3. All product and shipping charges are inclusive of applicable Indian GST.',
  signatureImageUrl: '',
};

interface GstLineItem {
  lineType?: string;
  title?: string;
  sku?: string;
  size?: string;
  hsnCode?: string;
  quantity?: number;
  gstRate?: number;
  inclusiveUnitPrice?: number;
  originalInclusiveUnitPrice?: number;
  totalInclusive?: number;
  taxableValue?: number;
  totalTax?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  ruleApplied?: string;
  packagingCharge?: number;
  shippingCharge?: number;
}

interface GstRateGroup {
  rate: number;
  halfRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
}

interface GstTotals {
  itemsInclusive?: number;
  deliveryInclusive?: number;
  packagingInclusive?: number;
  shippingOnlyInclusive?: number;
  grandTotal?: number;
  taxableTotal?: number;
  cgstTotal?: number;
  sgstTotal?: number;
  igstTotal?: number;
  totalGst?: number;
  discountSavingsTotal?: number;
}

interface GstBreakdown {
  supplyType?: string;
  sellerState?: string;
  shippingState?: string;
  shippingStateCode?: string;
  customerGstin?: string;
  items?: GstLineItem[];
  shipping?: GstLineItem;
  rateGroups?: GstRateGroup[];
  totals?: GstTotals;
}

interface CreditNoteData {
  creditNoteNumber: string;
  creditNoteDate: string;
  reason: string;
  isDamagedReturn: boolean;
  originalInvoiceNumber: string;
  originalInvoiceDate: string;
  refundAmount: number;
  itemsRefunded: number;
  deliveryChargeRefunded: number;
  isPartialRefund: boolean;
  originalInvoiceTotal: number;
  refundRef: string;
  breakdown: GstBreakdown;
}

interface RefundDetails {
  amount?: number;
  deliveryChargeRefunded?: number;
  includeDeliveryCharge?: boolean;
  razorpayRefundId?: string;
  refNumber?: string;
  refundId?: string;
  utr?: string;
  creditNoteNumber?: string;
  creditNoteAt?: string;
  creditNoteReason?: string;
  notes?: string;
  isDamagedReturn?: boolean;
  refundedAt?: string;
  creditNoteBreakdown?: GstBreakdown;
}

interface InvoiceOrderRecord {
  id?: string;
  orderNumber?: string;
  invoiceNumber?: string;
  invoiceToken?: string;
  orderStatus?: string;
  paymentStatus?: string;
  paymentMode?: string;
  razorpayPaymentId?: string;
  createdAt?: string;
  paidAt?: string;
  dispatchedAt?: string;
  refundedAt?: string;
  subtotal?: number;
  totalSavings?: number;
  deliveryCharge?: number;
  shippingCharge?: number;
  packagingCharge?: number;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerGstin?: string;
  customerBusinessName?: string;
  customerBillingAddress?: string;
  deliveryAddress?: string;
  doorNumber?: string;
  streetName?: string;
  townVillage?: string;
  cityName?: string;
  deliveryState?: string;
  pincode?: string;
  dispatchDetails?: {
    dispatchedAt?: string;
    awbNumber?: string;
    courierName?: string;
    trackingLink?: string;
  } | null;
  refundDetails?: RefundDetails | null;
  creditNote?: CreditNoteData | null;
  gstBreakdown?: GstBreakdown | null;
  items?: Array<{
    productId?: string;
    id?: string;
    sku?: string;
    title?: string;
    category?: string;
    size?: string;
    quantity?: number;
    qty?: number;
    unitPrice?: number;
    price?: number;
    originalUnitPrice?: number;
    gstCategoryId?: string;
    gst_category_id?: string;
    hsnCode?: string;
    hsn_code?: string;
  }>;
}

function sanitizeSignatureUrl(raw: unknown): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(clean) ? clean : '';
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid url
  }
  return '';
}

function getStateGstCode(stateName?: string, gstin?: string): string {
  const cleanGstin = String(gstin || '').trim();
  if (cleanGstin.length >= 2 && /^\d{2}/.test(cleanGstin)) {
    return cleanGstin.slice(0, 2);
  }
  return INDIA_STATE_GST_CODES[String(stateName || '').trim()] || '33';
}

function toPaise(n: unknown): number {
  return Math.round((Number(n) || 0) * 100);
}

function fromPaise(p: number): number {
  return Number((Math.round(p) / 100).toFixed(2));
}

function formatInrTwo(amount: unknown): string {
  return Number(amount || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsWords(n: number): string {
  if (n < 20) return ONES[n] || '';
  const t = Math.floor(n / 10);
  const o = n % 10;
  return (TENS[t] + (o ? ` ${ONES[o]}` : '')).trim();
}

function intToIndianWords(num: number): string {
  const n = Math.floor(Math.max(0, num));
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (crore) parts.push(`${intToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitsWords(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitsWords(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigitsWords(rest));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function amountInrToWords(amount: unknown): string {
  const paiseTotal = toPaise(amount);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  const base = `${intToIndianWords(rupees)} Rupees`;
  return paise > 0 ? `${base} and ${twoDigitsWords(paise)} Paise Only` : `${base} Only`;
}

function resolveFallbackShipHsn(items?: GstLineItem[]): string {
  const itemsWithHsn = (Array.isArray(items) ? items : []).filter(
    (l) => String((l && l.hsnCode) || '').trim().length > 0
  );
  if (itemsWithHsn.length === 0) return '5007';
  let best = itemsWithHsn[0];
  for (let i = 1; i < itemsWithHsn.length; i += 1) {
    const c = itemsWithHsn[i];
    const cr = Number(c.gstRate) || 0;
    const br = Number(best.gstRate) || 0;
    if (cr > br || (cr === br && (Number(c.totalInclusive) || 0) > (Number(best.totalInclusive) || 0))) {
      best = c;
    }
  }
  return String(best.hsnCode || '').trim() || '5007';
}

function isCnBreakdownValidForAmount(
  bd: GstBreakdown | undefined,
  expectedGrand: number,
  expectedDeliv?: number
): bd is GstBreakdown {
  if (!bd || typeof bd !== 'object' || !Array.isArray(bd.items) || !bd.totals || typeof bd.totals !== 'object') {
    return false;
  }
  const g = Number(bd.totals.grandTotal);
  if (!Number.isFinite(g)) return false;
  if (expectedGrand > 0 && Math.abs(toPaise(g) - toPaise(expectedGrand)) > 1) return false;
  if (expectedDeliv !== undefined && Number.isFinite(expectedDeliv)) {
    if (Math.abs(toPaise(bd.totals.deliveryInclusive || 0) - toPaise(expectedDeliv)) > 1) return false;
  }
  return true;
}

function buildLocalCreditNote(order: InvoiceOrderRecord, origGst: GstBreakdown): CreditNoteData | null {
  const rd = order.refundDetails && typeof order.refundDetails === 'object' ? order.refundDetails : {};
  const origTotals = origGst.totals || {};
  const origGrandAmt = Number(origTotals.grandTotal || order.subtotal || 0) || 0;
  const rawRdAmt = Number(rd.amount);
  const expectedAmt =
    Number.isFinite(rawRdAmt) && rawRdAmt > 0
      ? Math.round(rawRdAmt * 100) / 100
      : order.creditNote && Number(order.creditNote.refundAmount) > 0
        ? Number(order.creditNote.refundAmount)
        : origGrandAmt;
  const expectedDeliv =
    rd.deliveryChargeRefunded != null && Number.isFinite(Number(rd.deliveryChargeRefunded))
      ? Math.max(0, Number(rd.deliveryChargeRefunded) || 0)
      : rd.includeDeliveryCharge === false
        ? 0
        : undefined;

  const refundRef = String(
    rd.razorpayRefundId ||
      rd.refNumber ||
      rd.refundId ||
      rd.utr ||
      (order.creditNote && order.creditNote.refundRef) ||
      ''
  ).trim();

  if (order.creditNote && isCnBreakdownValidForAmount(order.creditNote.breakdown, expectedAmt, expectedDeliv)) {
    return refundRef && !order.creditNote.refundRef
      ? { ...order.creditNote, refundRef }
      : order.creditNote;
  }
  if (order.orderStatus !== 'Refunded' && !order.refundDetails && !order.refundedAt) return null;

  if (isCnBreakdownValidForAmount(rd.creditNoteBreakdown, expectedAmt, expectedDeliv)) {
    const cnInvNo = order.invoiceNumber || (order.orderNumber ? `INV-${order.orderNumber}` : `INV-${order.id}`);
    const normalizedBreakdown = rd.creditNoteBreakdown;
    const gTotal = Number(normalizedBreakdown.totals?.grandTotal || 0);
    return {
      creditNoteNumber: rd.creditNoteNumber || `CN-${order.orderNumber || order.id}`,
      creditNoteDate: rd.creditNoteAt || order.refundedAt || rd.refundedAt || new Date().toISOString(),
      reason: rd.creditNoteReason || rd.notes || 'Damaged / Returned Order Refund',
      isDamagedReturn: Boolean(
        rd.isDamagedReturn || /damag/i.test(String(rd.creditNoteReason || rd.notes || ''))
      ),
      originalInvoiceNumber: cnInvNo,
      originalInvoiceDate: order.paidAt || order.createdAt || new Date().toISOString(),
      refundAmount: gTotal,
      itemsRefunded: Number(normalizedBreakdown.totals?.itemsInclusive || 0),
      deliveryChargeRefunded: Number(normalizedBreakdown.totals?.deliveryInclusive || 0),
      isPartialRefund: origGrandAmt > 0 && toPaise(gTotal) < toPaise(origGrandAmt) - 1,
      originalInvoiceTotal: origGrandAmt,
      refundRef,
      breakdown: normalizedBreakdown,
    };
  }

  const origGrandP = Math.max(1, toPaise(origGrandAmt));
  const origDelivP = toPaise(origTotals.deliveryInclusive || 0);
  const targetGrandP = Math.min(origGrandP, Math.max(0, toPaise(expectedAmt)));
  const delivRefundP =
    expectedDeliv != null
      ? Math.min(origDelivP, Math.max(0, toPaise(expectedDeliv)))
      : targetGrandP >= origGrandP
        ? origDelivP
        : 0;
  const itemsRefundP = Math.max(0, targetGrandP - delivRefundP);
  const isIntra = origGst.supplyType === 'intra_state';

  const allocLines = (lines: GstLineItem[], targetP: number): GstLineItem[] => {
    if (!lines || !lines.length || targetP <= 0) return [];
    const baseP = lines.reduce((s, l) => s + Math.max(0, toPaise(l.totalInclusive)), 0);
    if (baseP <= 0) return [];
    const alloc = lines.map((l) => Math.round((Math.max(0, toPaise(l.totalInclusive)) / baseP) * targetP));
    const diff = targetP - alloc.reduce((s, v) => s + v, 0);
    if (diff !== 0 && alloc.length > 0) alloc[0] = Math.max(0, alloc[0] + diff);
    return lines
      .map((l, i): GstLineItem | null => {
        const lp = alloc[i];
        if (lp <= 0) return null;
        const incl = fromPaise(lp);
        const taxb = Number((incl / (1 + Number(l.gstRate || 0) / 100)).toFixed(2));
        const ttax = Number((incl - taxb).toFixed(2));
        const c = isIntra ? Number((ttax / 2).toFixed(2)) : 0;
        const s = isIntra ? Number((ttax - c).toFixed(2)) : 0;
        const ig = isIntra ? 0 : ttax;
        const q = Math.max(1, Number(l.quantity) || 1);
        return {
          ...l,
          inclusiveUnitPrice: Number((incl / q).toFixed(2)),
          totalInclusive: incl,
          taxableValue: taxb,
          totalTax: ttax,
          cgst: c,
          sgst: s,
          igst: ig,
        };
      })
      .filter((x): x is GstLineItem => x !== null);
  };

  const cItems = allocLines(origGst.items || [], itemsRefundP);
  const cShipList = delivRefundP > 0 && origGst.shipping ? allocLines([origGst.shipping], delivRefundP) : [];
  const fallbackShipHsn = resolveFallbackShipHsn(origGst.items);
  const rawOrigShipHsn = origGst.shipping && String(origGst.shipping.hsnCode || '').trim();
  const resolvedOrigShip: GstLineItem = origGst.shipping
    ? {
        ...origGst.shipping,
        hsnCode: rawOrigShipHsn && rawOrigShipHsn !== '9968' ? rawOrigShipHsn : fallbackShipHsn,
      }
    : { lineType: 'shipping', title: 'Shipping', hsnCode: fallbackShipHsn, gstRate: 5, quantity: 1 };
  const cShip: GstLineItem = cShipList[0] || {
    ...resolvedOrigShip,
    totalInclusive: 0,
    inclusiveUnitPrice: 0,
    taxableValue: 0,
    totalTax: 0,
    cgst: 0,
    sgst: 0,
    igst: 0,
  };
  const active = cItems.concat(Number(cShip.totalInclusive) > 0 ? [cShip] : []);
  const grpMap: Record<
    number,
    { rate: number; halfRate: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number }
  > = {};
  let txP = 0;
  let cgP = 0;
  let sgP = 0;
  let igP = 0;
  active.forEach((l) => {
    txP += toPaise(l.taxableValue);
    cgP += toPaise(l.cgst);
    sgP += toPaise(l.sgst);
    igP += toPaise(l.igst);
    const r = Number(l.gstRate || 0);
    if (!grpMap[r]) {
      grpMap[r] = {
        rate: r,
        halfRate: Number((r / 2).toFixed(2)),
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalTax: 0,
      };
    }
    grpMap[r].taxable += toPaise(l.taxableValue);
    grpMap[r].cgst += toPaise(l.cgst);
    grpMap[r].sgst += toPaise(l.sgst);
    grpMap[r].igst += toPaise(l.igst);
    grpMap[r].totalTax += toPaise(l.totalTax);
  });
  const rateGroups: GstRateGroup[] = Object.keys(grpMap)
    .map(Number)
    .sort((a, b) => a - b)
    .map((r) => {
      const g = grpMap[r];
      return {
        rate: g.rate,
        halfRate: g.halfRate,
        taxableValue: fromPaise(g.taxable),
        cgst: fromPaise(g.cgst),
        sgst: fromPaise(g.sgst),
        igst: fromPaise(g.igst),
        totalTax: fromPaise(g.totalTax),
      };
    });
  const origInv = order.invoiceNumber || (order.orderNumber ? `INV-${order.orderNumber}` : `INV-${order.id}`);
  return {
    creditNoteNumber: rd.creditNoteNumber || `CN-${order.orderNumber || order.id}`,
    creditNoteDate: rd.creditNoteAt || order.refundedAt || rd.refundedAt || new Date().toISOString(),
    reason: rd.creditNoteReason || rd.notes || 'Order Returned / Refunded',
    isDamagedReturn: Boolean(rd.isDamagedReturn || /damag/i.test(String(rd.creditNoteReason || rd.notes || ''))),
    originalInvoiceNumber: origInv,
    originalInvoiceDate: order.paidAt || order.createdAt || new Date().toISOString(),
    refundAmount: fromPaise(targetGrandP),
    itemsRefunded: fromPaise(itemsRefundP),
    deliveryChargeRefunded: fromPaise(delivRefundP),
    isPartialRefund: origGrandP > 0 && targetGrandP < origGrandP - 1,
    originalInvoiceTotal: fromPaise(origGrandP),
    refundRef,
    breakdown: {
      ...origGst,
      items: cItems,
      shipping: cShip,
      rateGroups,
      totals: {
        itemsInclusive: fromPaise(itemsRefundP),
        deliveryInclusive: fromPaise(delivRefundP),
        grandTotal: fromPaise(targetGrandP),
        taxableTotal: fromPaise(txP),
        cgstTotal: fromPaise(cgP),
        sgstTotal: fromPaise(sgP),
        igstTotal: fromPaise(igP),
        totalGst: fromPaise(cgP + sgP + igP),
      },
    },
  };
}

function readLocalFallbackOrders(): InvoiceOrderRecord[] {
  const combined: InvoiceOrderRecord[] = [];
  const readKey = (storageKey: string) => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        combined.push(...(parsed as InvoiceOrderRecord[]));
      } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { orders?: unknown }).orders)) {
        combined.push(...((parsed as { orders: InvoiceOrderRecord[] }).orders));
      }
    } catch {
      // ignore invalid storage JSON
    }
  };
  readKey(CURRENT_CUSTOMER_ORDERS_KEY);
  readKey(LEGACY_CUSTOMER_ORDERS_KEY);
  return combined;
}

function formatShortDate(raw?: string): string {
  return new Date(raw || Date.now()).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getAdminOrStaffBearer(): string {
  return readPortalToken(ADMIN_BEARER_KEY) || readPortalToken(STAFF_BEARER_KEY);
}

interface InvoicePayload {
  order: InvoiceOrderRecord;
  sellerTaxProfile: SellerTaxProfile;
  gstBreakdown: GstBreakdown;
}

export const TaxInvoicePage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [payload, setPayload] = useState<InvoicePayload | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const errorTimerRef = useRef<number | null>(null);

  const orderIdParam = (searchParams.get('orderId') || searchParams.get('id') || '').trim();
  const orderNumberParam = (searchParams.get('orderNumber') || '').trim();
  const tokenParam = (searchParams.get('token') || '').trim();
  const consoleTokParam = (searchParams.get('ct') || searchParams.get('consoleToken') || '').trim();
  const fromAdmin = searchParams.get('from') === 'admin';
  const rawDoc = (searchParams.get('doc') || searchParams.get('type') || '').trim().toLowerCase();
  const docMode: 'tax_invoice' | 'credit_note' =
    rawDoc === 'credit_note' || rawDoc === 'credit-note' || rawDoc === 'cn' ? 'credit_note' : 'tax_invoice';
  const orderKey = orderIdParam || orderNumberParam;

  const creditNote = useMemo(() => {
    if (!payload) return null;
    return buildLocalCreditNote(payload.order, payload.gstBreakdown);
  }, [payload]);

  const isCreditNote = docMode === 'credit_note' && Boolean(creditNote);
  const activeGst = isCreditNote && creditNote ? creditNote.breakdown : payload?.gstBreakdown || null;
  const sellerProfile = payload?.sellerTaxProfile || SELLER_DEFAULT_PROFILE;
  const order = payload?.order || null;

  const cleanCustomerGstin = String(order?.customerGstin || activeGst?.customerGstin || '')
    .trim()
    .toUpperCase();
  const isB2B = Boolean(cleanCustomerGstin);
  const origInvoiceNo = order
    ? order.invoiceNumber || (order.orderNumber ? `INV-${order.orderNumber}` : `INV-${order.id || ''}`)
    : '';
  const docNumber = isCreditNote && creditNote ? creditNote.creditNoteNumber : origInvoiceNo;
  const origGrandForCn =
    Number(payload?.gstBreakdown?.totals?.grandTotal || order?.subtotal || 0) || 0;
  const isPartialCn = Boolean(
    isCreditNote &&
      creditNote &&
      (creditNote.isPartialRefund ||
        (origGrandForCn > 0 && toPaise(creditNote.refundAmount) < toPaise(origGrandForCn) - 1))
  );
  const docBadgeLabel = isCreditNote
    ? isPartialCn
      ? 'GST Credit Note · Partial'
      : 'GST Credit Note'
    : isB2B
      ? 'Tax Invoice · B2B'
      : 'Tax Invoice · B2C';

  const pageTitle = order
    ? `${docBadgeLabel} ${docNumber} — ${sellerProfile.tradeName || 'Neydhal Clothing'}`
    : 'Tax Invoice — Neydhal Clothing';
  usePortalPageMeta(pageTitle);

  const loadLocalFallbackOrder = useCallback(
    async (key: string): Promise<InvoicePayload | { error: string }> => {
      const orders = readLocalFallbackOrders();
      const matched = orders.find(
        (o) =>
          o &&
          (String(o.id || '').trim() === key ||
            String(o.orderNumber || '').trim().toUpperCase() === key.toUpperCase())
      );
      if (!matched) {
        return { error: 'Order invoice could not be found in your saved orders.' };
      }

      if (!fromAdmin) {
        const dObj =
          matched.dispatchDetails && typeof matched.dispatchDetails === 'object'
            ? matched.dispatchDetails
            : null;
        const isDispatched = Boolean(
          matched.orderStatus === 'Dispatched' ||
            matched.dispatchedAt ||
            (dObj && (dObj.dispatchedAt || dObj.awbNumber || dObj.courierName || dObj.trackingLink))
        );
        if (!isDispatched) {
          return {
            error: 'Tax invoice will be available to view and download once your order is dispatched.',
          };
        }
      }

      let gstBreakdown: GstBreakdown | null = matched.gstBreakdown || null;
      let resolvedProfile: SellerTaxProfile = { ...SELLER_DEFAULT_PROFILE };

      try {
        const res = await fetch('/api/store/gst/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deliveryState: matched.deliveryState || '',
            customerGstin: matched.customerGstin || '',
            customerBusinessName: matched.customerBusinessName || '',
            customerBillingAddress: matched.customerBillingAddress || '',
            deliveryCharge: Number(
              matched.shippingCharge != null
                ? matched.shippingCharge
                : Math.max(0, Number(matched.deliveryCharge || 0) - Number(matched.packagingCharge || 0))
            ),
            packagingCharge: Number(matched.packagingCharge || 0),
            items: (Array.isArray(matched.items) ? matched.items : []).map((it) => ({
              id: it.productId || it.id || '',
              sku: it.sku || '',
              title: it.title || 'Item',
              category: it.category || 'blouse',
              size: it.size || 'Standard',
              quantity: Number(it.quantity || it.qty || 1),
              unitPrice: Number(it.unitPrice || it.price || 0),
              originalUnitPrice: Number(it.originalUnitPrice || it.unitPrice || it.price || 0),
              gstCategoryId: it.gstCategoryId || it.gst_category_id || '',
              hsnCode: it.hsnCode || it.hsn_code || '',
            })),
          }),
        });
        const data = (await res.json().catch(() => null)) as
          | (GstBreakdown & { sellerTaxProfile?: SellerTaxProfile })
          | null;
        if (res.ok && data && data.totals) {
          gstBreakdown = data;
          if (data.sellerTaxProfile) {
            resolvedProfile = { ...SELLER_DEFAULT_PROFILE, ...data.sellerTaxProfile };
          }
        }
      } catch {
        // fall through to cached gstBreakdown check
      }

      if (!gstBreakdown) {
        return { error: 'Could not calculate GST breakdown for this local order.' };
      }

      return {
        order: matched,
        sellerTaxProfile: resolvedProfile,
        gstBreakdown,
      };
    },
    [fromAdmin]
  );

  useEffect(() => {
    let cancelled = false;

    const loadInvoice = async () => {
      if (!orderKey) {
        setErrorMsg('No order ID or order number was supplied for this invoice.');
        setPayload(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setErrorMsg('');

      try {
        const query = new URLSearchParams();
        if (tokenParam) query.set('token', tokenParam);
        if (consoleTokParam) query.set('ct', consoleTokParam);
        const qs = query.toString();
        const url = `/api/store/orders/${encodeURIComponent(orderKey)}/invoice${qs ? `?${qs}` : ''}`;
        const bearerToken = fromAdmin ? getAdminOrStaffBearer() : '';
        const headers: Record<string, string> = bearerToken
          ? { Authorization: `Bearer ${bearerToken}` }
          : {};
        const res = await fetch(url, { credentials: 'include', cache: 'no-store', headers });
        const data = (await res.json().catch(() => ({}))) as {
          localFallback?: boolean;
          error?: string;
          order?: InvoiceOrderRecord;
          sellerTaxProfile?: SellerTaxProfile;
          gstBreakdown?: GstBreakdown;
        };

        if (res.status === 503 && data?.localFallback) {
          const fallback = await loadLocalFallbackOrder(orderKey);
          if (cancelled) return;
          if ('error' in fallback) {
            setErrorMsg(fallback.error);
            setPayload(null);
          } else {
            setPayload(fallback);
          }
          setLoading(false);
          return;
        }

        if (!res.ok || !data?.order) {
          if (cancelled) return;
          setErrorMsg(data?.error || 'You are not authorized to view this tax invoice.');
          setPayload(null);
          setLoading(false);
          return;
        }

        const resolvedGst = data.gstBreakdown || data.order.gstBreakdown;
        if (!resolvedGst) {
          if (cancelled) return;
          setErrorMsg('Tax invoice GST breakdown is unavailable for this order.');
          setPayload(null);
          setLoading(false);
          return;
        }

        if (cancelled) return;
        setPayload({
          order: data.order,
          sellerTaxProfile: {
            ...SELLER_DEFAULT_PROFILE,
            ...(data.sellerTaxProfile || {}),
          },
          gstBreakdown: resolvedGst,
        });
        setLoading(false);
      } catch {
        const fallback = await loadLocalFallbackOrder(orderKey);
        if (cancelled) return;
        if ('error' in fallback) {
          setErrorMsg(fallback.error);
          setPayload(null);
        } else {
          setPayload(fallback);
        }
        setLoading(false);
      }
    };

    void loadInvoice();

    return () => {
      cancelled = true;
    };
  }, [consoleTokParam, fromAdmin, loadLocalFallbackOrder, orderKey, tokenParam]);

  useEffect(() => {
    return () => {
      if (errorTimerRef.current) {
        window.clearTimeout(errorTimerRef.current);
      }
    };
  }, []);

  const showDownloadError = (message: string) => {
    setDownloadError(message);
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => {
      setDownloadError((prev) => (prev === message ? '' : prev));
    }, 6000);
  };

  const handleToggleDocMode = () => {
    if (!creditNote) return;
    const next = new URLSearchParams(searchParams);
    if (isCreditNote) {
      next.delete('doc');
      next.delete('type');
    } else {
      next.set('doc', 'credit_note');
    }
    setSearchParams(next, { replace: true });
  };

  const pdfFileName = `${(docNumber || 'tax-invoice').replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
  const pdfToken = (order && order.invoiceToken) || tokenParam;
  const pdfOrdKey = (order && (order.id || order.orderNumber)) || orderKey;
  const pdfUrl = useMemo(() => {
    if (!pdfOrdKey) return '';
    const q = new URLSearchParams({ format: 'pdf' });
    if (isCreditNote) q.set('doc', 'credit_note');
    if (pdfToken) q.set('token', pdfToken);
    if (consoleTokParam) q.set('ct', consoleTokParam);
    return `/api/store/orders/${encodeURIComponent(pdfOrdKey)}/invoice?${q.toString()}`;
  }, [consoleTokParam, isCreditNote, pdfOrdKey, pdfToken]);

  const handleDownloadPdf = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (!order || !payload || !pdfUrl || downloadingPdf) return;
    setDownloadingPdf(true);
    setDownloadError('');
    try {
      const bearerToken = fromAdmin ? getAdminOrStaffBearer() : '';
      const getHeaders: Record<string, string> = bearerToken
        ? { Authorization: `Bearer ${bearerToken}` }
        : {};
      let res = await fetch(pdfUrl, {
        credentials: 'include',
        cache: 'no-store',
        headers: getHeaders,
      });
      if (res.status === 503) {
        const errData = (await res.clone().json().catch(() => null)) as { localFallback?: boolean } | null;
        if (errData?.localFallback) {
          const postHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          };
          if (bearerToken) postHeaders.Authorization = `Bearer ${bearerToken}`;
          res = await fetch('/api/store/orders/invoice-pdf', {
            method: 'POST',
            credentials: 'include',
            headers: postHeaders,
            body: JSON.stringify({
              order,
              sellerTaxProfile: sellerProfile,
              gstBreakdown: payload.gstBreakdown,
              docType: isCreditNote ? 'credit_note' : 'tax_invoice',
              ...(consoleTokParam ? { consoleToken: consoleTokParam } : {}),
            }),
          });
        }
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody?.error || 'Could not generate PDF');
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const tmp = document.createElement('a');
      tmp.href = blobUrl;
      tmp.download = pdfFileName;
      document.body.appendChild(tmp);
      tmp.click();
      document.body.removeChild(tmp);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    } catch (err) {
      showDownloadError(err instanceof Error ? err.message : 'Could not download PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const renderContent = () => {
    if (loading) {
      return (
        <div className="nc-invoice-status-card">
          <p className="m-0 text-[14px] font-semibold text-[#431067]">Preparing A4 Tax Invoice…</p>
          <p className="mt-1.5 mb-0 text-[12px] text-[#57534e]">
            Fetching exact GST-inclusive line breakdown.
          </p>
        </div>
      );
    }

    if (errorMsg || !order || !activeGst || !payload) {
      return (
        <div className="nc-invoice-status-card">
          <p className="m-0 text-[15px] font-bold text-[#991b1b]">Unable to open Document</p>
          <p className="mt-2 mb-[18px] text-[12px] text-[#57534e]">
            {errorMsg || 'Unable to load this invoice.'}
          </p>
          {fromAdmin ? (
            <a className="nc-invoice-btn nc-invoice-btn-primary" href="/admin.html">
              Back to Admin Console
            </a>
          ) : (
            <Link className="nc-invoice-btn nc-invoice-btn-primary" to="/my-orders">
              Go to My Orders
            </Link>
          )}
        </div>
      );
    }

    const isIntra = activeGst.supplyType === 'intra_state';
    const issueDate = formatShortDate(
      isCreditNote && creditNote ? creditNote.creditNoteDate : order.paidAt || order.createdAt
    );
    const origIssueDate = formatShortDate(order.paidAt || order.createdAt);

    const sellerState = sellerProfile.state || activeGst.sellerState || 'Tamil Nadu';
    const sellerStateCode =
      sellerProfile.stateCode || getStateGstCode(sellerState, sellerProfile.gstin);
    const shippingStateDisplay = order.deliveryState || activeGst.shippingState || sellerState;
    const shippingStateCode =
      activeGst.shippingStateCode || getStateGstCode(shippingStateDisplay, '');
    const buyerStateDisplay =
      (cleanCustomerGstin ? STATE_BY_CODE[cleanCustomerGstin.slice(0, 2)] : '') ||
      shippingStateDisplay;
    const buyerStateCode = cleanCustomerGstin ? cleanCustomerGstin.slice(0, 2) : shippingStateCode;

    const dispatchObj =
      order.dispatchDetails && typeof order.dispatchDetails === 'object' ? order.dispatchDetails : null;
    const awbNumber = String(dispatchObj?.awbNumber || '').trim();
    const courierName = String(dispatchObj?.courierName || '').trim();

    const deliveredToAddress =
      order.deliveryAddress ||
      [order.doorNumber, order.streetName, order.townVillage, order.cityName, shippingStateDisplay]
        .filter(Boolean)
        .join(', ') + (order.pincode ? ` - ${order.pincode}` : '');
    const billToAddress = order.customerBillingAddress || deliveredToAddress;
    const hasBankDetails = Boolean(
      sellerProfile.bankName || sellerProfile.bankAccountNo || sellerProfile.bankIfsc
    );

    const shippingLine =
      activeGst.shipping && Number(activeGst.shipping.totalInclusive) > 0
        ? (() => {
            const rawHsn = String(activeGst.shipping.hsnCode || '').trim();
            if (rawHsn && rawHsn !== '9968') return activeGst.shipping;
            return {
              ...activeGst.shipping,
              hsnCode: resolveFallbackShipHsn(activeGst.items),
            };
          })()
        : null;

    const activeLines = (activeGst.items || []).concat(shippingLine ? [shippingLine] : []);
    const totalItemUnits = activeLines
      .filter((l) => l.lineType !== 'shipping')
      .reduce((s, l) => s + Math.max(1, Number(l.quantity) || 1), 0);

    const totals = activeGst.totals || {};
    const reconciledCheck =
      toPaise(totals.taxableTotal) +
        toPaise(totals.cgstTotal) +
        toPaise(totals.sgstTotal) +
        toPaise(totals.igstTotal) ===
      toPaise(totals.grandTotal);
    const totalSavingsAmt = !isCreditNote
      ? Number(totals.discountSavingsTotal || order.totalSavings || 0)
      : 0;
    const accentColor = isCreditNote ? '#9f1239' : '#431067';
    const regulatoryNotice = isCreditNote
      ? 'GST Credit Note issued under Section 34 of the CGST Act, 2017'
      : isB2B
        ? 'B2B Tax Invoice · Eligible for Input Tax Credit (ITC) u/s 16 of CGST Act'
        : '* NOT VALID FOR INPUT TAX CREDIT (B2C Retail Supply) *';
    const termsLines = String(
      sellerProfile.termsAndConditions || SELLER_DEFAULT_PROFILE.termsAndConditions
    )
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    const packAmt = Math.max(
      0,
      Number(
        totals.packagingInclusive != null
          ? totals.packagingInclusive
          : activeGst.shipping?.packagingCharge || 0
      ) || 0
    );
    const shipOnlyAmt = Math.max(
      0,
      Number(
        totals.shippingOnlyInclusive != null
          ? totals.shippingOnlyInclusive
          : activeGst.shipping?.shippingCharge != null
            ? activeGst.shipping.shippingCharge
            : Math.max(0, Number(totals.deliveryInclusive || 0) - packAmt)
      ) || 0
    );
    const shipRateDisp = activeGst.shipping?.gstRate != null ? activeGst.shipping.gstRate : 5;
    const safeSignatureUrl = sanitizeSignatureUrl(sellerProfile.signatureImageUrl);

    return (
      <div
        id="printable-invoice-sheet"
        className={`nc-invoice-sheet${isCreditNote ? ' is-cn' : ''}`}
      >
        <div className="nc-invoice-header">
          <div className="nc-invoice-header-seller">
            <div className="text-[9.5px] uppercase tracking-[0.08em] text-[#78716c] font-bold mb-[5px]">
              Sold By
            </div>
            <div className="nc-invoice-brand-row">
              <img
                className="nc-invoice-brand-logo"
                src="/assets/aistudio/Polished_Gold_Celtic_Knot_Emblem__1__f63ff82e.png"
                alt={`${sellerProfile.tradeName || 'Neydhal Clothing'} logo`}
              />
              <div className="min-w-0 flex-1">
                <h1 className="nc-invoice-brand">
                  {sellerProfile.legalName || 'Neydhal Clothing'}
                </h1>
                <div>{sellerProfile.address || 'Tamil Nadu, India'}</div>
                {sellerProfile.shipFromAddress && (
                  <div className="nc-invoice-sub">
                    <strong>Ship From:</strong> {sellerProfile.shipFromAddress}
                  </div>
                )}
                <div>
                  State: <strong>{sellerState}</strong> · State Code:{' '}
                  <strong className="font-mono">{sellerStateCode}</strong>
                  {sellerProfile.gstin && (
                    <>
                      {' '}
                      · GSTIN: <strong className="font-mono">{sellerProfile.gstin}</strong>
                    </>
                  )}
                </div>
                {(sellerProfile.phone || sellerProfile.email) && (
                  <div className="nc-invoice-sub">
                    {sellerProfile.phone && (
                      <>
                        Tel: <span className="font-mono">{sellerProfile.phone}</span>
                      </>
                    )}
                    {sellerProfile.phone && sellerProfile.email && ' · '}
                    {sellerProfile.email && <>Email: {sellerProfile.email}</>}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="nc-invoice-header-meta">
            <div className="nc-invoice-doc-badge">{docBadgeLabel}</div>
            <div>
              <strong>{isCreditNote ? 'Credit Note No:' : 'Invoice No:'}</strong>{' '}
              <span className="font-mono font-bold">{docNumber}</span>
            </div>
            <div>
              <strong>{isCreditNote ? 'Credit Note Date:' : 'Invoice Date:'}</strong> {issueDate}
            </div>
            <div>
              <strong>Order No:</strong>{' '}
              <span className="font-mono">{order.orderNumber || order.id}</span>
            </div>
            <div>
              <strong>Payment:</strong> {order.paymentMode || 'Razorpay'} (
              {order.paymentStatus || 'Paid'})
            </div>
            {isCreditNote && creditNote && (
              <>
                <div>
                  <strong>Orig. Invoice No:</strong>{' '}
                  <span className="font-mono">{creditNote.originalInvoiceNumber}</span> (
                  {origIssueDate})
                </div>
                {creditNote.refundRef && (
                  <div>
                    <strong>Refund Ref ID:</strong>{' '}
                    <span className="font-mono">{creditNote.refundRef}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {isCreditNote && creditNote ? (
          <div className="nc-invoice-notice-banner is-cn">
            <div>
              <strong>
                {isPartialCn ? 'Partial Refund · Return Reason:' : 'Return / Refund Reason:'}
              </strong>{' '}
              {creditNote.reason}
              {creditNote.isDamagedReturn ? ' · Damaged Product Return' : ''}
              {isPartialCn
                ? ` · Crediting ₹${formatInrTwo(creditNote.refundAmount)} of ₹${formatInrTwo(origGrandForCn)}`
                : ''}
              {creditNote.refundRef && (
                <>
                  {' '}
                  · Refund Ref: <span className="font-mono">{creditNote.refundRef}</span>
                </>
              )}
            </div>
            <div className="font-mono font-bold">
              Credit Against {creditNote.originalInvoiceNumber}
            </div>
          </div>
        ) : creditNote ? (
          <div className="nc-invoice-notice-banner">
            <div>
              <strong>
                {isPartialCn
                  ? 'Partial Refund & GST Credit Note Issued:'
                  : 'Refund & GST Credit Note Issued:'}
              </strong>{' '}
              Credit Note <span className="font-mono font-bold">{creditNote.creditNoteNumber}</span>{' '}
              ({creditNote.reason}) for ₹{formatInrTwo(creditNote.refundAmount)}
              {isPartialCn ? ` of ₹${formatInrTwo(origGrandForCn)}` : ''}
              {creditNote.refundRef && (
                <>
                  {' '}
                  · Refund Ref: <span className="font-mono">{creditNote.refundRef}</span>
                </>
              )}
              .
            </div>
          </div>
        ) : null}

        <div className="nc-invoice-grid-2">
          <div className="nc-invoice-box">
            <h4>Bill To ({isB2B ? 'B2B Registered Buyer' : 'B2C Retail Customer'})</h4>
            {isB2B && order.customerBusinessName && (
              <div className="font-bold" style={{ color: accentColor }}>
                {order.customerBusinessName}
              </div>
            )}
            <div className="font-bold">{order.customerName || 'Valued Customer'}</div>
            <div>{billToAddress}</div>
            <div>
              Tel: <span className="font-mono">{order.customerPhone || ''}</span>
              {order.customerEmail ? ` · Email: ${order.customerEmail}` : ''}
            </div>
            <div>
              State: <strong>{buyerStateDisplay}</strong> · State Code:{' '}
              <strong className="font-mono">{buyerStateCode}</strong>
            </div>
            {isB2B ? (
              <div>
                Buyer GSTIN: <strong className="font-mono">{cleanCustomerGstin}</strong>
              </div>
            ) : (
              <div className="nc-invoice-sub">Buyer GSTIN: Unregistered / B2C Supply</div>
            )}
          </div>

          <div className="nc-invoice-box">
            <h4>Place of Supply</h4>
            <div className="font-bold">{order.customerName || 'Valued Customer'}</div>
            <div>{deliveredToAddress}</div>
            <div>
              <strong>Place of Supply:</strong> {shippingStateDisplay} (Code:{' '}
              <span className="font-mono font-bold">{shippingStateCode}</span>)
            </div>
            <div>
              <strong>Tax Regime:</strong>{' '}
              {isIntra ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'} · Supply:{' '}
              <strong>{isB2B ? 'B2B' : 'B2C'}</strong>
            </div>
            {(awbNumber || courierName) && (
              <div>
                <strong>Dispatch:</strong> {courierName || 'Courier'}
                {awbNumber && (
                  <>
                    {' '}
                    · AWB: <span className="font-mono">{awbNumber}</span>
                  </>
                )}
              </div>
            )}
            {order.razorpayPaymentId && (
              <div className="nc-invoice-sub">
                <strong>Payment Ref:</strong>{' '}
                <span className="font-mono">{order.razorpayPaymentId}</span>
              </div>
            )}
          </div>
        </div>

        <div className="nc-invoice-table-scroll">
          <table className="nc-invoice-table nc-invoice-items-table">
            <thead>
              <tr>
                <th className="center">#</th>
                <th>Description of Goods / Services</th>
                <th className="center">HSN/SAC</th>
                <th className="center">Qty</th>
                <th className="num">Incl. Rate</th>
                <th className="num">Taxable Value</th>
                {isIntra ? (
                  <>
                    <th className="num">CGST</th>
                    <th className="num">SGST</th>
                  </>
                ) : (
                  <th className="num">IGST</th>
                )}
                <th className="num">{isCreditNote ? 'Credit (Incl.)' : 'Total (Incl.)'}</th>
              </tr>
            </thead>
            <tbody>
              {activeLines.map((line, idx) => {
                const halfRate = Number((Number(line.gstRate || 0) / 2).toFixed(2));
                const subParts = [
                  line.sku ? `SKU: ${line.sku}` : '',
                  line.size && line.size !== 'Standard' ? `Size: ${line.size}` : '',
                  line.ruleApplied || '',
                ].filter(Boolean);
                const showMrpStrike =
                  !isCreditNote &&
                  line.originalInclusiveUnitPrice &&
                  Number(line.originalInclusiveUnitPrice) > Number(line.inclusiveUnitPrice);

                return (
                  <tr key={`${line.lineType || 'item'}-${line.sku || line.title || idx}-${idx}`}>
                    <td className="center">{idx + 1}</td>
                    <td>
                      <div className="font-semibold text-[#1c1917]">{line.title}</div>
                      {subParts.length > 0 && (
                        <div className="nc-invoice-sub">{subParts.join(' · ')}</div>
                      )}
                    </td>
                    <td className="center font-mono">{line.hsnCode || '-'}</td>
                    <td className="center">{Number(line.quantity || 1)}</td>
                    <td className="num">
                      ₹{formatInrTwo(line.inclusiveUnitPrice)}
                      {showMrpStrike && (
                        <div className="nc-invoice-sub line-through">
                          MRP ₹{formatInrTwo(line.originalInclusiveUnitPrice)}
                        </div>
                      )}
                    </td>
                    <td className="num">₹{formatInrTwo(line.taxableValue)}</td>
                    {isIntra ? (
                      <>
                        <td className="num">
                          {halfRate}%
                          <br />
                          <span className="nc-invoice-sub">₹{formatInrTwo(line.cgst)}</span>
                        </td>
                        <td className="num">
                          {halfRate}%
                          <br />
                          <span className="nc-invoice-sub">₹{formatInrTwo(line.sgst)}</span>
                        </td>
                      </>
                    ) : (
                      <td className="num">
                        {line.gstRate}%
                        <br />
                        <span className="nc-invoice-sub">₹{formatInrTwo(line.igst)}</span>
                      </td>
                    )}
                    <td className="num font-bold">
                      {isCreditNote ? '−' : ''}₹{formatInrTwo(line.totalInclusive)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="nc-invoice-summary-grid">
          <div>
            <div className="nc-invoice-table-scroll">
              <table className="nc-invoice-table nc-invoice-slab-table">
                <thead>
                  <tr>
                    <th>GST Rate Slab Summary</th>
                    <th className="num">Taxable</th>
                    {isIntra ? (
                      <>
                        <th className="num">CGST</th>
                        <th className="num">SGST</th>
                      </>
                    ) : (
                      <th className="num">IGST</th>
                    )}
                    <th className="num">Total Tax</th>
                  </tr>
                </thead>
                <tbody>
                  {(activeGst.rateGroups || []).map((grp) =>
                    isIntra ? (
                      <tr key={`slab-${grp.rate}`}>
                        <td>
                          GST @ {grp.rate}% (CGST {grp.halfRate}% + SGST {grp.halfRate}%)
                        </td>
                        <td className="num">₹{formatInrTwo(grp.taxableValue)}</td>
                        <td className="num">₹{formatInrTwo(grp.cgst)}</td>
                        <td className="num">₹{formatInrTwo(grp.sgst)}</td>
                        <td className="num font-bold">₹{formatInrTwo(grp.totalTax)}</td>
                      </tr>
                    ) : (
                      <tr key={`slab-${grp.rate}`}>
                        <td>IGST @ {grp.rate}%</td>
                        <td className="num">₹{formatInrTwo(grp.taxableValue)}</td>
                        <td className="num">₹{formatInrTwo(grp.igst)}</td>
                        <td className="num font-bold">₹{formatInrTwo(grp.totalTax)}</td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>

            <div className="nc-invoice-box mb-2.5">
              <h4>
                {isCreditNote
                  ? 'Credit Note Amount in Words (INR)'
                  : 'Invoice Amount in Words (INR)'}
              </h4>
              <div className="font-bold">{amountInrToWords(totals.grandTotal || 0)}</div>
              <div className="nc-invoice-sub mt-1">
                No. of Line Items: <strong>{activeLines.length}</strong> · Total Units:{' '}
                <strong>{totalItemUnits}</strong>
              </div>
            </div>

            {hasBankDetails && (
              <div className="nc-invoice-box">
                <h4>Seller Bank Details</h4>
                <div>
                  {sellerProfile.bankName && <strong>{sellerProfile.bankName}</strong>}
                  {sellerProfile.bankBranch ? ` · ${sellerProfile.bankBranch}` : ''}
                </div>
                <div className="font-mono nc-invoice-sub">
                  {sellerProfile.bankAccountNo ? `A/C: ${sellerProfile.bankAccountNo}` : ''}
                  {sellerProfile.bankAccountNo && sellerProfile.bankIfsc ? ' · ' : ''}
                  {sellerProfile.bankIfsc ? `IFSC: ${sellerProfile.bankIfsc}` : ''}
                </div>
              </div>
            )}
          </div>

          <div className="nc-invoice-box bg-white">
            <h4>
              {isCreditNote ? 'Credit Note Tax Reversal' : 'Exact-Paisa Tax Reconciliation'}
            </h4>
            <table className="nc-invoice-totals-table">
              <tbody>
                {totalSavingsAmt > 0 && (
                  <tr>
                    <td>Discount Savings (on MRP)</td>
                    <td className="num text-[#047857]">−₹{formatInrTwo(totalSavingsAmt)}</td>
                  </tr>
                )}
                <tr>
                  <td>Total Taxable Value</td>
                  <td className="num">₹{formatInrTwo(totals.taxableTotal)}</td>
                </tr>
                {isIntra ? (
                  <>
                    <tr>
                      <td>Total CGST</td>
                      <td className="num">₹{formatInrTwo(totals.cgstTotal)}</td>
                    </tr>
                    <tr>
                      <td>Total SGST</td>
                      <td className="num">₹{formatInrTwo(totals.sgstTotal)}</td>
                    </tr>
                  </>
                ) : (
                  <tr>
                    <td>Total IGST</td>
                    <td className="num">₹{formatInrTwo(totals.igstTotal)}</td>
                  </tr>
                )}
                <tr>
                  <td>Total GST (Inclusive)</td>
                  <td className="num font-bold">₹{formatInrTwo(totals.totalGst)}</td>
                </tr>
                <tr>
                  <td>Items {isCreditNote ? 'Credited' : 'Subtotal'} (Incl. GST)</td>
                  <td className="num">₹{formatInrTwo(totals.itemsInclusive)}</td>
                </tr>
                {packAmt > 0 ? (
                  <>
                    <tr>
                      <td>Shipping &amp; Packaging (Incl. {shipRateDisp}% GST)</td>
                      <td className="num font-bold">₹{formatInrTwo(totals.deliveryInclusive)}</td>
                    </tr>
                    <tr>
                      <td className="nc-invoice-sub pl-4">↳ Shipping Charge</td>
                      <td className="num nc-invoice-sub">₹{formatInrTwo(shipOnlyAmt)}</td>
                    </tr>
                    <tr>
                      <td className="nc-invoice-sub pl-4">↳ Packaging Charge</td>
                      <td className="num nc-invoice-sub">₹{formatInrTwo(packAmt)}</td>
                    </tr>
                  </>
                ) : (
                  <tr>
                    <td>Shipping &amp; Packaging (Incl. {shipRateDisp}% GST)</td>
                    <td className="num">₹{formatInrTwo(totals.deliveryInclusive)}</td>
                  </tr>
                )}
                <tr className="is-grand">
                  <td>{isCreditNote ? 'Total Credit Value' : 'Grand Total Paid'}</td>
                  <td className="num">
                    {isCreditNote ? '−' : ''}₹{formatInrTwo(totals.grandTotal)}
                  </td>
                </tr>
              </tbody>
            </table>
            {reconciledCheck && (
              <div className="nc-invoice-sub mt-1.5 text-[#047857]">
                ✓ Taxable + GST matches {isCreditNote ? 'Credit Total' : 'Grand Total'} to exact
                paisa
              </div>
            )}
          </div>
        </div>

        <div className="nc-invoice-bottom-meta">
          <div className="nc-invoice-box">
            <h4>Terms &amp; Conditions</h4>
            <div className="nc-invoice-sub">
              {termsLines.map((line, i) => (
                <div key={`term-${i}`}>{line}</div>
              ))}
            </div>
          </div>

          <div className="nc-invoice-sign-box">
            <div className="font-bold" style={{ color: accentColor }}>
              For {sellerProfile.legalName || 'Neydhal Clothing'}
            </div>
            {safeSignatureUrl ? (
              <div className="nc-invoice-sign-image-wrap">
                <img
                  className="nc-invoice-sign-image"
                  src={safeSignatureUrl}
                  alt="Authorized Signatory Signature"
                />
              </div>
            ) : (
              <div className="h-9" />
            )}
            <div className="font-bold">Authorized Signatory</div>
            <div className="nc-invoice-sub">Digital / System-Generated Signature</div>
          </div>
        </div>

        <div className="nc-invoice-footer-note">
          <div className="font-bold">{regulatoryNotice}</div>
          <div>E. &amp; O.E. · Page 1 of 1</div>
        </div>
      </div>
    );
  };

  return (
    <div className="nc-invoice-page">
      <div id="invoice-toolbar" className="nc-invoice-toolbar">
        <div className="nc-invoice-toolbar-inner">
          <div className="text-[12px] text-[#57534e]">
            <span>{order ? `A4 ${docBadgeLabel}` : 'A4 Tax Invoice'}</span> ·{' '}
            <strong className="text-[#1c1917]">
              {loading ? 'Loading...' : order ? docNumber : 'Unavailable'}
            </strong>
          </div>
          <div className="nc-invoice-toolbar-actions flex flex-wrap items-center gap-2">
            {creditNote && order && (
              <button type="button" className="nc-invoice-btn" onClick={handleToggleDocMode}>
                {isCreditNote ? 'View Original Tax Invoice' : 'View GST Credit Note'}
              </button>
            )}
            {fromAdmin ? (
              <a className="nc-invoice-btn" href="/admin.html">
                Back to Admin Console
              </a>
            ) : (
              <Link className="nc-invoice-btn" to="/my-orders">
                Back to Orders
              </Link>
            )}
            {order && pdfUrl && (
              <a
                className="nc-invoice-btn nc-invoice-btn-primary"
                href={pdfUrl}
                download={pdfFileName}
                onClick={handleDownloadPdf}
              >
                {downloadingPdf
                  ? 'Generating PDF…'
                  : isCreditNote
                    ? 'Download Credit Note PDF'
                    : 'Download PDF'}
              </a>
            )}
            {downloadError && (
              <span className="text-[#9f1239] text-[12px] font-semibold ml-1">{downloadError}</span>
            )}
            <button
              type="button"
              className="nc-invoice-btn"
              onClick={() => window.print()}
              disabled={!order || loading}
            >
              Print
            </button>
          </div>
        </div>
      </div>

      <main id="invoice-root">{renderContent()}</main>
    </div>
  );
};

export default TaxInvoicePage;
