import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShippingPackagingSummaryRow } from '../components/ShippingPackagingSummaryRow';
import { useAuth } from '../context/AuthContext';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { getSizeStock, getUnitPricing, safeImageUrl } from '../lib/api';
import {
  calculateShippingAndPackaging,
  parseRupeesToPaise,
  toInclusiveRupeeSplit,
  type ShippingCalculationResult,
  type ShippingPackagingRules,
} from '../lib/shippingPackaging';
import { readLocalShippingRules, writeLocalShippingRules } from '../lib/shippingPackagingRepo';
import {
  BAG_STORAGE_KEY,
  CUSTOMER_ORDERS_KEY,
  INDIA_STATES_AND_UTS,
  PENDING_CHECKOUT_KEY,
  formatCustomerDisplayCode,
  getCustomerAuthHeaders,
} from '../lib/customerAuth';
import type { BagItem, CustomerProfile, CustomerSavedAddress, StoreProduct } from '../types/store';

const DELIVERY_CHARGES_KEY = 'ananta_couture_delivery_charges_v1';
const PACKAGING_CHARGES_KEY = 'neydhal_packaging_charges_v1';
const SYNC_CHANNEL_NAME = 'ananta_couture_sync';
const RAZORPAY_SDK_URL = 'https://checkout.razorpay.com/v1/checkout.js';

interface PackagingChargesConfig {
  enabled: boolean;
  amount: number;
  mode: 'per_order' | 'per_item';
}

interface DeliveryChargesConfig {
  defaultPrice: number;
  statePrices: Record<string, number>;
}

interface CheckoutItem {
  productId: string;
  sku: string;
  title: string;
  category: string;
  size: string;
  saree_length: string;
  with_blouse: boolean;
  quantity: number;
  unitPrice: number;
  originalPrice: number;
  lineTotal: number;
  savings: number;
  gstCategoryId: string;
  hsnCode: string;
  weight_grams: number;
  image_url: string;
}

interface PendingCheckoutResolved {
  source: string;
  items: CheckoutItem[];
  subtotal: number;
  totalSavings: number;
  totalUnits: number;
  totalWeightGrams: number;
  totalWeightKg: number;
}

interface AddressDraft {
  doorNumber: string;
  streetName: string;
  streetName2: string;
  landmark: string;
  townVillage: string;
  cityName: string;
  deliveryState: string;
  pincode: string;
}

interface PostalOffice {
  name: string;
  district?: string;
  state?: string;
  pincode?: string;
}

interface PostalLookupResponse {
  ok?: boolean;
  notFound?: boolean;
  offices?: PostalOffice[];
  fallbackStates?: string[];
}

interface PincodeStatusState {
  tone: 'hidden' | 'info' | 'success' | 'warn';
  message: string;
  actionLabel?: string;
  targetState?: string;
}

interface GstBreakdown {
  supplyType?: string;
  shippingState?: string;
  sellerTaxProfile?: { state?: string; [key: string]: unknown };
  shippingGstRule?: Record<string, unknown>;
  packagingCharges?: PackagingChargesConfig;
  shippingPackagingRules?: ShippingPackagingRules;
  totalWeightGrams?: number;
  shippingCalculation?: ShippingCalculationResult | null;
  shipping?: {
    shippingCharge?: number;
    packagingCharge?: number;
    gstRate?: number;
  };
  totals?: {
    itemsInclusive?: number;
    packagingInclusive?: number;
    shippingOnlyInclusive?: number;
    deliveryInclusive?: number;
    taxableTotal?: number;
    cgstTotal?: number;
    sgstTotal?: number;
    igstTotal?: number;
    totalGst?: number;
    grandTotal?: number;
  };
}

interface ConfirmedOrderRecord {
  id?: string;
  orderNumber?: string;
  customerId?: string;
  customerEmail?: string;
  invoiceNumber?: string;
  invoiceToken?: string;
  orderStatus?: string;
  dispatchedAt?: string;
  dispatchDetails?: {
    dispatchedAt?: string;
    awbNumber?: string;
    courierName?: string;
    trackingLink?: string;
  };
  paymentMode?: string;
  razorpayPaymentId?: string;
  paymentUtr?: string;
  itemsSubtotal?: number;
  deliveryCharge?: number;
  subtotal?: number;
  totalUnits?: number;
  gstBreakdown?: GstBreakdown;
  [key: string]: unknown;
}

interface ConfirmedOrderView {
  orderRecord: ConfirmedOrderRecord;
  finalOrderNumber: string;
  finalTotalPayable: number;
  finalItemsSubtotal: number;
  finalDeliveryCharge: number;
  name: string;
  rawPhone: string;
  customerEmail: string;
  customerPhoneWa: string;
  formattedAddress: string;
  notes: string;
  deliveryState: string;
  gstBreakdown: GstBreakdown | null;
}

interface RazorpayConfig {
  checked: boolean;
  configured: boolean;
  mode: string;
  keyId: string;
}

interface RazorpayResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (payload: { error?: { description?: string; reason?: string } }) => void) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

const EMPTY_ADDRESS: AddressDraft = {
  doorNumber: '',
  streetName: '',
  streetName2: '',
  landmark: '',
  townVillage: '',
  cityName: '',
  deliveryState: '',
  pincode: '',
};

const INDIAN_STATES = INDIA_STATES_AND_UTS.filter((entry) => entry.type === 'State');
const INDIAN_UTS = INDIA_STATES_AND_UTS.filter((entry) => entry.type === 'UT');

function formatInrPlain(value: number): string {
  const num = Number(value) || 0;
  return Math.round(num).toLocaleString('en-IN');
}

function formatInrTwo(value: number): string {
  const num = Number(value) || 0;
  return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function normalizeReturnPath(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.toLowerCase().startsWith('javascript:') || trimmed.startsWith('//')) {
    return '/search';
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.origin !== window.location.origin) return '/search';
      return `${parsed.pathname}${parsed.search}${parsed.hash || ''}`;
    } catch {
      return '/search';
    }
  }
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  // Convert legacy relative .html paths returned by older links
  return withSlash.replace(/^\/(index|search|category|products|product|wishlist|offer-zone|new-arrivals|best-sellers|banner|short|my-account|my-orders|policies|account-deletion|place-order)\.html(\b|$)/i, (_m, page, end) =>
    page.toLowerCase() === 'index' ? `/${end}` : `/${page.toLowerCase()}${end}`
  );
}

function readLocalBag(): BagItem[] {
  try {
    const raw = window.localStorage.getItem(BAG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it): it is BagItem => Boolean(it && typeof it === 'object' && it.productId))
      .map((it) => ({
        productId: String(it.productId).trim(),
        size: String(it.size || 'Standard').trim() || 'Standard',
        quantity: Math.max(1, Math.min(50, Math.floor(Number(it.quantity) || 1))),
      }));
  } catch {
    return [];
  }
}

function readLocalDeliveryCharges(): DeliveryChargesConfig {
  try {
    const raw = window.localStorage.getItem(DELIVERY_CHARGES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { defaultPrice?: unknown; statePrices?: Record<string, unknown> };
      const defNum = Number(parsed?.defaultPrice);
      const defaultPrice = Number.isFinite(defNum) && defNum >= 0 ? Math.round(defNum) : 0;
      const statePrices: Record<string, number> = {};
      if (parsed?.statePrices && typeof parsed.statePrices === 'object') {
        Object.keys(parsed.statePrices).forEach((k) => {
          const v = Number(parsed.statePrices?.[k]);
          if (Number.isFinite(v) && v >= 0) statePrices[k] = Math.round(v);
        });
      }
      return { defaultPrice, statePrices };
    }
  } catch {
    // ignore storage errors
  }
  return { defaultPrice: 0, statePrices: {} };
}

function normalizePackagingConfig(raw: unknown): PackagingChargesConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { enabled?: unknown; amount?: unknown; mode?: unknown };
  const amt = Number(obj.amount);
  return {
    enabled: Boolean(obj.enabled),
    amount: Number.isFinite(amt) && amt >= 0 ? Math.min(50000, Number(amt.toFixed(2))) : 0,
    mode: String(obj.mode || '').toLowerCase() === 'per_item' ? 'per_item' : 'per_order',
  };
}

function readLocalPackagingCharges(): PackagingChargesConfig {
  try {
    const raw = window.localStorage.getItem(PACKAGING_CHARGES_KEY);
    if (raw) {
      const normalized = normalizePackagingConfig(JSON.parse(raw));
      if (normalized) return normalized;
    }
  } catch {
    // ignore storage errors
  }
  return { enabled: false, amount: 0, mode: 'per_order' };
}

function writeLocalPackagingCharges(cfg: PackagingChargesConfig): void {
  try {
    window.localStorage.setItem(PACKAGING_CHARGES_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

function ensureRazorpaySdkLoaded(): Promise<void> {
  if (typeof window.Razorpay === 'function') return Promise.resolve();
  return new Promise((resolve, reject) => {
    let existing = document.querySelector<HTMLScriptElement>(
      'script[src*="checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing && (existing.dataset.rzpFailed === '1' || existing.dataset.rzpLoaded === '1')) {
      existing.remove();
      existing = null;
    }
    const script = existing || document.createElement('script');
    const timer = window.setTimeout(() => {
      script.dataset.rzpFailed = '1';
      reject(new Error('Razorpay checkout failed to load. Please check your connection.'));
    }, 12000);
    const onReady = () => {
      window.clearTimeout(timer);
      script.dataset.rzpLoaded = '1';
      if (typeof window.Razorpay === 'function') resolve();
      else reject(new Error('Razorpay checkout SDK is unavailable.'));
    };
    const onErr = () => {
      window.clearTimeout(timer);
      script.dataset.rzpFailed = '1';
      reject(new Error('Could not load Razorpay checkout. Please check your network.'));
    };
    script.addEventListener('load', onReady, { once: true });
    script.addEventListener('error', onErr, { once: true });
    if (!existing) {
      script.src = RAZORPAY_SDK_URL;
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

function isOrderDispatched(orderRecord: ConfirmedOrderRecord | null): boolean {
  if (!orderRecord) return false;
  return Boolean(
    orderRecord.orderStatus === 'Dispatched' ||
      orderRecord.dispatchedAt ||
      (orderRecord.dispatchDetails &&
        (orderRecord.dispatchDetails.dispatchedAt ||
          orderRecord.dispatchDetails.awbNumber ||
          orderRecord.dispatchDetails.courierName ||
          orderRecord.dispatchDetails.trackingLink))
  );
}

const CheckoutItemThumb: React.FC<{ item: CheckoutItem }> = ({ item }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const src = safeImageUrl(item.image_url);
  if (!src || imgFailed) {
    return (
      <div className="w-14 h-12 rounded-lg bg-[#FAF7F2] border border-stonewarm overflow-hidden shrink-0 flex items-center justify-center">
        <i
          className={`fa-solid ${item.category === 'saree' ? 'fa-rug' : 'fa-vest-patches'} text-[#431067]`}
          aria-hidden="true"
        />
      </div>
    );
  }
  return (
    <div className="w-14 h-12 rounded-lg bg-[#FAF7F2] border border-stonewarm overflow-hidden shrink-0 flex items-center justify-center">
      <img
        src={src}
        alt={item.title}
        className="w-full h-full object-contain object-center"
        onError={() => setImgFailed(true)}
      />
    </div>
  );
};

export const PlaceOrderPage: React.FC = () => {
  const location = useLocation();
  const {
    products: storeProducts,
    hiddenCategories,
    settings,
    loading: storeLoading,
    refresh: refreshStore,
  } = useStore();
  const { bag, clearBag } = useBagWishlist();
  const { refreshAuth } = useAuth();
  const { showToast } = useToast();

  // Keep a local supplement of backfilled products missing from initial bootstrap page
  const [extraProducts, setExtraProducts] = useState<StoreProduct[]>([]);
  const [backfillDone, setBackfillDone] = useState(false);

  // Authoritative auth check on checkout page
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticatedCustomer, setAuthenticatedCustomer] = useState<CustomerProfile | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<CustomerSavedAddress[]>([]);

  // Razorpay config & submission state
  const [razorpayConfig, setRazorpayConfig] = useState<RazorpayConfig>({
    checked: false,
    configured: true,
    mode: 'unknown',
    keyId: '',
  });
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [submitLabel, setSubmitLabel] = useState('Opening Razorpay…');
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrderView | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Form fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  // Address mode & draft state
  const [addressMode, setAddressMode] = useState<'saved' | 'manual'>('manual');
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<string>('');
  const [address, setAddress] = useState<AddressDraft>(EMPTY_ADDRESS);
  const manualDraftRef = useRef<AddressDraft>(EMPTY_ADDRESS);

  // Postal lookup state
  const [pincodeStatus, setPincodeStatus] = useState<PincodeStatusState>({
    tone: 'hidden',
    message: '',
  });
  const [townDropdownOpen, setTownDropdownOpen] = useState(false);
  const [townDropdownMode, setTownDropdownMode] = useState<'pincode' | 'search'>('pincode');
  const [townDropdownOffices, setTownDropdownOffices] = useState<PostalOffice[]>([]);
  const postalPincodeCacheRef = useRef<Map<string, PostalLookupResponse>>(new Map());
  const postalSearchCacheRef = useRef<Map<string, PostalLookupResponse>>(new Map());
  const postalLookupSeqRef = useRef(0);
  const postalSearchSeqRef = useRef(0);
  const lastPostalMetaRef = useRef<{
    pincode: string;
    offices: PostalOffice[];
    fallbackStates: string[];
  }>({ pincode: '', offices: [], fallbackStates: [] });
  const townTimerRef = useRef<number | null>(null);
  const townWrapperRef = useRef<HTMLDivElement | null>(null);

  // GST & packaging state
  const [packagingCharges, setPackagingCharges] = useState<PackagingChargesConfig>(() =>
    readLocalPackagingCharges()
  );
  const [shippingRules, setShippingRules] = useState<ShippingPackagingRules>(() =>
    readLocalShippingRules()
  );
  const [sellerState, setSellerState] = useState<string>('Tamil Nadu');
  const [gstBreakdown, setGstBreakdown] = useState<GstBreakdown | null>(null);
  const gstCalcSeqRef = useRef(0);

  // Refs for focus validation
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const doorInputRef = useRef<HTMLInputElement | null>(null);
  const streetInputRef = useRef<HTMLInputElement | null>(null);
  const townInputRef = useRef<HTMLInputElement | null>(null);
  const cityInputRef = useRef<HTMLInputElement | null>(null);
  const stateSelectRef = useRef<HTMLSelectElement | null>(null);
  const pincodeInputRef = useRef<HTMLInputElement | null>(null);

  const syncChannelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    document.title = 'Place Order — Neydhal Clothing';
  }, []);

  // Sync packagingCharges & sellerTaxProfile from StoreContext settings when available
  useEffect(() => {
    if (settings.packagingCharges) {
      const normalized = normalizePackagingConfig(settings.packagingCharges);
      if (normalized) {
        setPackagingCharges(normalized);
        writeLocalPackagingCharges(normalized);
      }
    }
    if (settings.sellerTaxProfile?.state) {
      setSellerState(String(settings.sellerTaxProfile.state).trim() || 'Tamil Nadu');
    }
    if (settings.shippingPackagingRules) {
      setShippingRules(settings.shippingPackagingRules);
      writeLocalShippingRules(settings.shippingPackagingRules);
    }
  }, [settings.packagingCharges, settings.sellerTaxProfile, settings.shippingPackagingRules]);

  // BroadcastChannel setup for cross-tab catalog/order updates
  useEffect(() => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      syncChannelRef.current = ch;
      return () => {
        ch.close();
        syncChannelRef.current = null;
      };
    } catch {
      return undefined;
    }
  }, []);

  // Close town dropdown on outside click or Escape
  useEffect(() => {
    if (!townDropdownOpen) return;
    const onClick = (ev: MouseEvent) => {
      if (townWrapperRef.current && !townWrapperRef.current.contains(ev.target as Node)) {
        setTownDropdownOpen(false);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setTownDropdownOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [townDropdownOpen]);

  // Clean up debounce timer
  useEffect(() => {
    return () => {
      if (townTimerRef.current !== null) {
        window.clearTimeout(townTimerRef.current);
      }
    };
  }, []);

  const allProducts = useMemo(() => {
    const map = new Map<string, StoreProduct>();
    storeProducts.forEach((p) => {
      if (p?.id) map.set(p.id, p);
    });
    extraProducts.forEach((p) => {
      if (p?.id && !map.has(p.id)) map.set(p.id, p);
    });
    return Array.from(map.values());
  }, [storeProducts, extraProducts]);

  const hiddenCategorySet = useMemo(
    () => new Set(hiddenCategories.map((c) => c.trim().toLowerCase())),
    [hiddenCategories]
  );

  // Determine returnUrl and raw checkout request items
  const checkoutSpec = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const urlReturn = (params.get('return') || '').trim();
    const urlSource = (params.get('source') || '').trim();
    const urlProductId = (params.get('productId') || '').trim();
    const urlSize = (params.get('size') || '').trim();
    const urlQty = Math.max(1, parseInt(params.get('qty') || '1', 10) || 1);

    let draft: { returnUrl?: string; source?: string; items?: BagItem[] } | null = null;
    try {
      const raw = window.localStorage.getItem(PENDING_CHECKOUT_KEY);
      if (raw) draft = JSON.parse(raw) as { returnUrl?: string; source?: string; items?: BagItem[] };
    } catch {
      draft = null;
    }

    const safeReturn = normalizeReturnPath(urlReturn || draft?.returnUrl || '/search');

    let source = urlSource || draft?.source || '';
    let rawItems: BagItem[] = [];

    if (source === 'bag') {
      rawItems = bag.length > 0 ? bag : readLocalBag();
    } else if (urlProductId) {
      source = source || 'product';
      rawItems = [{ productId: urlProductId, size: urlSize || 'Standard', quantity: urlQty }];
    } else if (draft && Array.isArray(draft.items) && draft.items.length > 0) {
      rawItems = draft.items;
    } else {
      const bagItems = bag.length > 0 ? bag : readLocalBag();
      if (bagItems.length > 0) {
        source = 'bag';
        rawItems = bagItems;
      }
    }

    return { safeReturn, source: source || 'product', rawItems };
  }, [location.search, bag]);

  // Backfill any requested checkout products missing from initial bootstrap payload
  useEffect(() => {
    if (storeLoading) return;
    const existingIds = new Set(allProducts.map((p) => p.id));
    const missingIds = Array.from(
      new Set(checkoutSpec.rawItems.map((it) => String(it.productId || '').trim()).filter(Boolean))
    )
      .filter((id) => !existingIds.has(id))
      .slice(0, 24);

    if (missingIds.length === 0) {
      setBackfillDone(true);
      return;
    }

    let cancelled = false;
    const run = async () => {
      const fetched: StoreProduct[] = [];
      await Promise.all(
        missingIds.map(async (id) => {
          try {
            const resp = await fetch(`/api/store/products/${encodeURIComponent(id)}`, {
              cache: 'no-cache',
            });
            if (!resp.ok) return;
            const data = (await resp.json().catch(() => null)) as { product?: StoreProduct } | null;
            if (data?.product?.id) {
              fetched.push(data.product);
            }
          } catch {
            // ignore missing product fetch errors
          }
        })
      );
      if (!cancelled) {
        if (fetched.length > 0) {
          setExtraProducts((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const additions = fetched.filter((p) => !seen.has(p.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        }
        setBackfillDone(true);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [storeLoading, checkoutSpec.rawItems, allProducts]);

  // Resolve live pricing/stock/visibility for checkout items
  const pendingCheckout = useMemo<PendingCheckoutResolved | null>(() => {
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const resolvedItems: CheckoutItem[] = [];

    checkoutSpec.rawItems.forEach((entry) => {
      const prod = prodMap.get(entry.productId);
      if (!prod || prod.out_of_stock || prod.hidden) return;
      if (hiddenCategorySet.has(`${prod.category}::${prod.subcategory}`.toLowerCase())) return;
      const effectiveSize = prod.category === 'saree' ? 'Standard' : entry.size || 'Standard';
      const maxStock = getSizeStock(prod, effectiveSize);
      if (maxStock <= 0) return;
      const qty = Math.min(Math.max(1, parseInt(String(entry.quantity), 10) || 1), maxStock);
      const pricing = getUnitPricing(prod, effectiveSize);
      if (pricing.salePrice <= 0) return;
      const savingsPerUnit = Math.max(0, pricing.listPrice - pricing.salePrice);

      resolvedItems.push({
        productId: prod.id,
        sku: prod.sku,
        title: prod.title,
        category: prod.category,
        size: effectiveSize,
        saree_length: prod.saree_length || '',
        with_blouse: prod.with_blouse !== false,
        quantity: qty,
        unitPrice: pricing.salePrice,
        originalPrice: pricing.listPrice,
        lineTotal: pricing.salePrice * qty,
        savings: savingsPerUnit * qty,
        gstCategoryId: prod.gst_category_id || '',
        hsnCode: prod.hsn_code || '',
        weight_grams: Math.max(0, Math.round(Number(prod.weight_grams) || 0)),
        image_url: prod.image_url || '',
      });
    });

    if (resolvedItems.length === 0) return null;

    const subtotal = resolvedItems.reduce((sum, it) => sum + it.lineTotal, 0);
    const totalSavings = resolvedItems.reduce((sum, it) => sum + it.savings, 0);
    const totalUnits = resolvedItems.reduce((sum, it) => sum + it.quantity, 0);
    const totalWeightGrams = resolvedItems.reduce(
      (sum, it) => sum + Math.max(0, Math.round(Number(it.weight_grams) || 0)) * it.quantity,
      0
    );
    return {
      source: checkoutSpec.source,
      items: resolvedItems,
      subtotal,
      totalSavings,
      totalUnits,
      totalWeightGrams,
      totalWeightKg: totalWeightGrams / 1000,
    };
  }, [allProducts, checkoutSpec, hiddenCategorySet]);

  const getDeliveryChargeForState = useCallback(
    (stateName: string): number => {
      const cfg =
        settings.deliveryCharges &&
        (settings.deliveryCharges.defaultPrice > 0 ||
          Object.keys(settings.deliveryCharges.statePrices || {}).length > 0)
          ? settings.deliveryCharges
          : readLocalDeliveryCharges();
      if (
        stateName &&
        cfg.statePrices &&
        Object.prototype.hasOwnProperty.call(cfg.statePrices, stateName)
      ) {
        return Number(cfg.statePrices[stateName]) || 0;
      }
      return Number(cfg.defaultPrice) || 0;
    },
    [settings.deliveryCharges]
  );

  const computePackagingCharge = useCallback(
    (totalUnits: number): number => {
      if (!packagingCharges.enabled) return 0;
      const amt = Number(packagingCharges.amount);
      if (!Number.isFinite(amt) || amt <= 0) return 0;
      if (packagingCharges.mode === 'per_item') {
        return Number((amt * Math.max(1, Math.floor(Number(totalUnits) || 1))).toFixed(2));
      }
      return Number(amt.toFixed(2));
    },
    [packagingCharges]
  );

  // Optimistic local summary calculations (weight-slab rules when items carry weights, flat state fallback otherwise)
  const selectedDeliveryState = address.deliveryState.trim();
  const hasSelectedState = Boolean(selectedDeliveryState);
  const optimisticState = hasSelectedState ? selectedDeliveryState : sellerState;
  const optimisticWeightCalc = useMemo<ShippingCalculationResult | null>(() => {
    if (!pendingCheckout || !shippingRules.isActive || pendingCheckout.totalWeightGrams <= 0) {
      return null;
    }
    return calculateShippingAndPackaging(shippingRules, {
      destinationState: optimisticState,
      totalWeightKg: pendingCheckout.totalWeightKg,
      cartSubtotalPaise: parseRupeesToPaise(pendingCheckout.subtotal),
      totalItemsCount: pendingCheckout.totalUnits,
    });
  }, [pendingCheckout, shippingRules, optimisticState]);

  const optimisticSplit = optimisticWeightCalc ? toInclusiveRupeeSplit(optimisticWeightCalc) : null;
  const optimisticDelivery = optimisticSplit
    ? optimisticSplit.deliveryCharge
    : getDeliveryChargeForState(optimisticState);
  const optimisticPackaging = optimisticSplit
    ? optimisticSplit.packagingCharge
    : pendingCheckout
      ? computePackagingCharge(pendingCheckout.totalUnits)
      : 0;
  const optimisticCombined = Number((optimisticDelivery + optimisticPackaging).toFixed(2));
  const optimisticSubtotal = pendingCheckout ? pendingCheckout.subtotal : 0;
  const optimisticGrandTotal = Number((optimisticSubtotal + optimisticCombined).toFixed(2));

  // Server GST breakdown sync whenever items or selected state change
  useEffect(() => {
    if (!pendingCheckout || pendingCheckout.items.length === 0 || confirmedOrder) return;
    const reqSeq = ++gstCalcSeqRef.current;
    const effectiveState = selectedDeliveryState || sellerState;
    const localDelivery = optimisticSplit
      ? optimisticSplit.deliveryCharge
      : getDeliveryChargeForState(effectiveState);
    const localPackaging = optimisticSplit
      ? optimisticSplit.packagingCharge
      : computePackagingCharge(pendingCheckout.totalUnits);

    const run = async () => {
      try {
        const resp = await fetch('/api/store/gst/calculate', {
          method: 'POST',
          credentials: 'include',
          headers: getCustomerAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            deliveryState: selectedDeliveryState,
            customerGstin: '',
            customerBusinessName: '',
            customerBillingAddress: '',
            deliveryCharge: localDelivery,
            packagingCharge: localPackaging,
            items: pendingCheckout.items.map((it) => ({
              id: it.productId,
              sku: it.sku,
              title: it.title,
              category: it.category,
              size: it.size,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              gstCategoryId: it.gstCategoryId || '',
              hsnCode: it.hsnCode || '',
              weight_grams: it.weight_grams || 0,
            })),
          }),
        });
        const data = (await resp.json().catch(() => null)) as GstBreakdown | null;
        if (reqSeq !== gstCalcSeqRef.current) return;
        if (!resp.ok || !data?.totals) return;
        setGstBreakdown(data);
        if (data.sellerTaxProfile?.state) {
          setSellerState(String(data.sellerTaxProfile.state).trim() || 'Tamil Nadu');
        }
        if (data.shippingPackagingRules) {
          setShippingRules(data.shippingPackagingRules);
          writeLocalShippingRules(data.shippingPackagingRules);
        }
        if (data.packagingCharges) {
          const norm = normalizePackagingConfig(data.packagingCharges);
          if (norm) {
            setPackagingCharges(norm);
            writeLocalPackagingCharges(norm);
          }
        }
      } catch {
        // Keep optimistic totals on transient network errors
      }
    };
    void run();
  }, [
    pendingCheckout,
    selectedDeliveryState,
    sellerState,
    confirmedOrder,
    optimisticSplit,
    getDeliveryChargeForState,
    computePackagingCharge,
  ]);

  // Display values preferring server GST breakdown when present
  const summaryValues = useMemo(() => {
    const srv = gstBreakdown?.totals;
    if (srv) {
      const srvPack = Math.max(
        0,
        Number(srv.packagingInclusive ?? gstBreakdown?.shipping?.packagingCharge ?? 0) || 0
      );
      const srvShip = Math.max(
        0,
        Number(
          srv.shippingOnlyInclusive ??
            gstBreakdown?.shipping?.shippingCharge ??
            Math.max(0, Number(srv.deliveryInclusive || 0) - srvPack)
        ) || 0
      );
      const srvCombined = Number(
        (srv.deliveryInclusive != null ? srv.deliveryInclusive : srvShip + srvPack) || 0
      );
      const refState = selectedDeliveryState || gstBreakdown?.shippingState || sellerState;
      return {
        itemsSubtotal: Number(srv.itemsInclusive ?? optimisticSubtotal),
        packagingCharge: srvPack,
        shippingCharge: srvShip,
        combinedCharge: srvCombined,
        grandTotal: Number(srv.grandTotal ?? optimisticGrandTotal),
        deliveryLabel: hasSelectedState
          ? `Shipping & Packaging (${refState}) · Incl. GST`
          : `Est. Shipping & Packaging (${refState}) · Incl. GST`,
        refState,
      };
    }
    return {
      itemsSubtotal: optimisticSubtotal,
      packagingCharge: optimisticPackaging,
      shippingCharge: optimisticDelivery,
      combinedCharge: optimisticCombined,
      grandTotal: optimisticGrandTotal,
      deliveryLabel: hasSelectedState
        ? `Shipping & Packaging (${selectedDeliveryState}) · Incl. GST`
        : `Est. Shipping & Packaging (${sellerState}) · Incl. GST`,
      refState: hasSelectedState ? selectedDeliveryState : sellerState,
    };
  }, [
    gstBreakdown,
    selectedDeliveryState,
    hasSelectedState,
    sellerState,
    optimisticSubtotal,
    optimisticPackaging,
    optimisticDelivery,
    optimisticCombined,
    optimisticGrandTotal,
  ]);

  // Helper to apply a saved address into form fields
  const applyAddressFields = useCallback((addr: Partial<AddressDraft>) => {
    setAddress({
      doorNumber: addr.doorNumber || '',
      streetName: addr.streetName || '',
      streetName2: addr.streetName2 || '',
      landmark: addr.landmark || '',
      townVillage: addr.townVillage || '',
      cityName: addr.cityName || '',
      deliveryState: addr.deliveryState || '',
      pincode: addr.pincode || '',
    });
    setTownDropdownOpen(false);
    setPincodeStatus({ tone: 'hidden', message: '' });
  }, []);

  const switchAddressMode = useCallback(
    (nextMode: 'saved' | 'manual', addressesOverride?: CustomerSavedAddress[]) => {
      const list = addressesOverride ?? savedAddresses;
      if (addressMode === 'manual' && nextMode === 'saved') {
        manualDraftRef.current = { ...address };
      }
      setAddressMode(nextMode);
      if (nextMode === 'saved') {
        if (list.length > 0) {
          const selected =
            list.find((a) => a.id === selectedSavedAddressId) ||
            list.find((a) => a.isDefault) ||
            list[0];
          setSelectedSavedAddressId(selected.id);
          if (selected.recipientName && !customerName.trim()) {
            setCustomerName(selected.recipientName);
          }
          if (selected.phone && !customerPhone.trim()) {
            setCustomerPhone(selected.phone);
          }
          applyAddressFields(selected);
        } else {
          applyAddressFields(EMPTY_ADDRESS);
        }
      } else {
        applyAddressFields(manualDraftRef.current);
      }
    },
    [addressMode, address, savedAddresses, selectedSavedAddressId, customerName, customerPhone, applyAddressFields]
  );

  // Fetch Razorpay configuration on mount
  useEffect(() => {
    let active = true;
    const loadConfig = async () => {
      try {
        const resp = await fetch('/api/store/payments/razorpay/config', { cache: 'no-store' });
        if (!resp.ok) {
          if (active) {
            setRazorpayConfig((prev) => ({ ...prev, checked: true, configured: false }));
          }
          return;
        }
        const cfg = (await resp.json().catch(() => null)) as {
          configured?: boolean;
          mode?: string;
          keyId?: string;
        } | null;
        if (active) {
          setRazorpayConfig({
            checked: true,
            configured: Boolean(cfg?.configured),
            mode: cfg?.mode || 'unconfigured',
            keyId: cfg?.keyId || '',
          });
        }
      } catch {
        if (active) {
          setRazorpayConfig({
            checked: true,
            configured: false,
            mode: 'unconfigured',
            keyId: '',
          });
        }
      }
    };
    void loadConfig();
    return () => {
      active = false;
    };
  }, []);

  // Verify customer auth status & prefill account details / saved addresses
  useEffect(() => {
    let active = true;
    const loadCustomerStatus = async () => {
      try {
        const resp = await fetch('/api/customer/auth/status', {
          credentials: 'include',
          cache: 'no-store',
          headers: getCustomerAuthHeaders(),
        });
        if (!active) return;
        if (!resp.ok) {
          setAuthenticatedCustomer(null);
          setSavedAddresses([]);
          setAuthChecked(true);
          return;
        }
        const data = (await resp.json().catch(() => null)) as {
          authenticated?: boolean;
          customer?: CustomerProfile;
        } | null;
        if (!active) return;
        const cust = data?.authenticated && data.customer ? data.customer : null;
        setAuthChecked(true);
        if (!cust) {
          setAuthenticatedCustomer(null);
          setSavedAddresses([]);
          return;
        }
        setAuthenticatedCustomer(cust);
        const addrs = Array.isArray(cust.savedAddresses) ? cust.savedAddresses : [];
        setSavedAddresses(addrs);
        const accountEmail = cust.googleEmail || cust.email || '';
        setCustomerName((prev) => (prev.trim() ? prev : cust.fullName || ''));
        setCustomerPhone((prev) => (prev.trim() ? prev : cust.whatsappNumber || ''));
        setCustomerEmail((prev) => (prev.trim() ? prev : accountEmail));

        if (addrs.length > 0) {
          const defAddr = addrs.find((a) => a.isDefault) || addrs[0];
          setSelectedSavedAddressId(defAddr.id);
          setAddressMode('saved');
          setAddress({
            doorNumber: defAddr.doorNumber || '',
            streetName: defAddr.streetName || '',
            streetName2: defAddr.streetName2 || '',
            landmark: defAddr.landmark || '',
            townVillage: defAddr.townVillage || '',
            cityName: defAddr.cityName || '',
            deliveryState: defAddr.deliveryState || '',
            pincode: defAddr.pincode || '',
          });
          if (defAddr.recipientName) {
            setCustomerName((prev) => (prev.trim() ? prev : defAddr.recipientName || ''));
          }
          if (defAddr.phone) {
            setCustomerPhone((prev) => (prev.trim() ? prev : defAddr.phone || ''));
          }
        }
      } catch {
        if (!active) return;
        setAuthChecked(true);
        setAuthenticatedCustomer(null);
      }
    };
    void loadCustomerStatus();
    return () => {
      active = false;
    };
  }, []);

  // Postal helpers
  const checkStatePincodeConsistency = useCallback(
    (pinRaw: string, stateVal: string) => {
      const pin = pinRaw.replace(/\D/g, '');
      const selected = stateVal.trim();
      if (pin.length !== 6 || !selected) return;
      const meta = lastPostalMetaRef.current;
      const validStates =
        meta.pincode === pin && meta.offices.length > 0
          ? Array.from(new Set(meta.offices.map((o) => o.state).filter((s): s is string => Boolean(s))))
          : meta.pincode === pin
            ? meta.fallbackStates
            : [];
      if (validStates.length === 0) return;
      if (!validStates.some((s) => s.toLowerCase() === selected.toLowerCase())) {
        const targetState = validStates[0];
        setPincodeStatus({
          tone: 'warn',
          message: `Pincode ${pin} belongs to ${validStates.join(' / ')}, not ${selected}.`,
          actionLabel: `Switch to ${targetState}`,
          targetState,
        });
      }
    },
    []
  );

  const lookupPostalByPincode = useCallback(
    async (pinInput: string) => {
      const cleanPin = pinInput.replace(/\D/g, '').slice(0, 6);
      if (cleanPin.length !== 6) return;
      const seq = ++postalLookupSeqRef.current;
      setPincodeStatus({
        tone: 'info',
        message: `Looking up Town / Village, District & State for ${cleanPin}…`,
      });
      try {
        let data = postalPincodeCacheRef.current.get(cleanPin);
        if (!data) {
          const resp = await fetch(`/api/store/postal/pincode/${cleanPin}`);
          data = ((await resp.json().catch(() => null)) || undefined) as PostalLookupResponse | undefined;
          if (data?.ok) {
            postalPincodeCacheRef.current.set(cleanPin, data);
          }
        }
        if (seq !== postalLookupSeqRef.current) return;
        if (!data) {
          setPincodeStatus({
            tone: 'warn',
            message: 'Could not reach pincode lookup. You can enter District & State manually.',
          });
          return;
        }
        const offices = Array.isArray(data.offices) ? data.offices : [];
        const fallbackStates = Array.isArray(data.fallbackStates) ? data.fallbackStates : [];
        lastPostalMetaRef.current = { pincode: cleanPin, offices, fallbackStates };

        if (offices.length > 0) {
          const first = offices[0];
          const matchedState = first.state
            ? INDIA_STATES_AND_UTS.find(
                (s) => s.name.toLowerCase() === String(first.state).toLowerCase()
              )?.name
            : undefined;
          const exactTownMatch =
            offices.length > 1 && address.townVillage.trim()
              ? offices.find(
                  (o) => o.name.toLowerCase() === address.townVillage.trim().toLowerCase()
                )
              : undefined;

          setAddress((prev) => {
            const next: AddressDraft = {
              ...prev,
              cityName: first.district || prev.cityName,
              deliveryState: matchedState || prev.deliveryState,
              townVillage: offices.length === 1 ? first.name : prev.townVillage,
            };
            manualDraftRef.current = next;
            return next;
          });

          if (offices.length === 1) {
            setTownDropdownOpen(false);
            setPincodeStatus({
              tone: 'success',
              message: `Mapped: ${first.name}, ${first.district || ''}, ${first.state || ''} - ${cleanPin}`,
            });
          } else if (exactTownMatch) {
            setTownDropdownOpen(false);
            setPincodeStatus({
              tone: 'success',
              message: `Verified: ${exactTownMatch.name}, ${exactTownMatch.district || ''}, ${exactTownMatch.state || ''} - ${cleanPin}`,
            });
          } else {
            setPincodeStatus({
              tone: 'success',
              message: `Found ${offices.length} localities in ${first.district || ''}, ${first.state || ''}. Select your Town / Village.`,
            });
            setTownDropdownMode('pincode');
            setTownDropdownOffices(offices);
            setTownDropdownOpen(true);
          }
        } else if (fallbackStates.length > 0) {
          const currentState = address.deliveryState.trim();
          if (!currentState && fallbackStates.length === 1) {
            const matched = INDIA_STATES_AND_UTS.find(
              (s) => s.name.toLowerCase() === fallbackStates[0].toLowerCase()
            );
            if (matched) {
              setAddress((prev) => {
                const next = { ...prev, deliveryState: matched.name };
                manualDraftRef.current = next;
                return next;
              });
              setPincodeStatus({
                tone: 'info',
                message: `PIN ${cleanPin} mapped to ${matched.name}. Enter your Town / Village and District manually.`,
              });
              return;
            }
          }
          if (
            currentState &&
            !fallbackStates.some((s) => s.toLowerCase() === currentState.toLowerCase())
          ) {
            checkStatePincodeConsistency(cleanPin, currentState);
          } else {
            setPincodeStatus({
              tone: 'warn',
              message: data.notFound
                ? `No postal branch found for ${cleanPin}. Please verify the pincode or enter address manually.`
                : `Live town lookup unavailable. Suggested state: ${fallbackStates.join(' / ')}.`,
            });
          }
        } else {
          setPincodeStatus({
            tone: 'warn',
            message: data.notFound
              ? `Pincode ${cleanPin} was not found. Please check and try again.`
              : 'Live pincode lookup is unavailable right now. Please enter Town / Village, District & State manually.',
          });
        }
      } catch {
        if (seq !== postalLookupSeqRef.current) return;
        setPincodeStatus({
          tone: 'warn',
          message: 'Live pincode lookup unavailable. Please enter District & State manually.',
        });
      }
    },
    [address.deliveryState, address.townVillage, checkStatePincodeConsistency]
  );

  const lookupPostalByTown = useCallback(
    async (query: string) => {
      const q = query.trim();
      if (q.length < 3) return;
      const st = address.deliveryState.trim();
      const dist = address.cityName.trim();
      const cacheKey = `${q.toLowerCase()}|${st.toLowerCase()}|${dist.toLowerCase()}`;
      const seq = ++postalSearchSeqRef.current;
      try {
        let data = postalSearchCacheRef.current.get(cacheKey);
        if (!data) {
          const params = new URLSearchParams({ q });
          if (st) params.set('state', st);
          if (dist) params.set('district', dist);
          const resp = await fetch(`/api/store/postal/search?${params.toString()}`);
          data = ((await resp.json().catch(() => null)) || undefined) as PostalLookupResponse | undefined;
          if (data?.ok) {
            postalSearchCacheRef.current.set(cacheKey, data);
          }
        }
        if (seq !== postalSearchSeqRef.current) return;
        const offices = Array.isArray(data?.offices) ? data.offices : [];
        if (offices.length > 0) {
          setTownDropdownMode('search');
          setTownDropdownOffices(offices);
          setTownDropdownOpen(true);
        } else {
          setTownDropdownOpen(false);
        }
      } catch {
        if (seq === postalSearchSeqRef.current) setTownDropdownOpen(false);
      }
    },
    [address.deliveryState, address.cityName]
  );

  const updateManualField = useCallback(
    (field: keyof AddressDraft, rawVal: string) => {
      const nextVal = field === 'pincode' ? rawVal.replace(/\D/g, '').slice(0, 6) : rawVal;
      setAddress((prev) => {
        const next = { ...prev, [field]: nextVal };
        if (addressMode === 'manual') manualDraftRef.current = next;
        return next;
      });
      if (field === 'pincode') {
        if (nextVal.length === 6) {
          void lookupPostalByPincode(nextVal);
        } else {
          setPincodeStatus({ tone: 'hidden', message: '' });
          if (townDropdownMode === 'pincode') setTownDropdownOpen(false);
        }
      } else if (field === 'deliveryState') {
        checkStatePincodeConsistency(address.pincode, nextVal);
      } else if (field === 'townVillage') {
        if (townTimerRef.current !== null) window.clearTimeout(townTimerRef.current);
        const trimmed = nextVal.trim();
        if (trimmed.length >= 3) {
          // If local pincode offices already exist, filter locally first
          const pin = address.pincode.replace(/\D/g, '');
          if (
            pin.length === 6 &&
            lastPostalMetaRef.current.pincode === pin &&
            lastPostalMetaRef.current.offices.length > 0
          ) {
            const matched = lastPostalMetaRef.current.offices.filter((o) =>
              o.name.toLowerCase().includes(trimmed.toLowerCase())
            );
            if (matched.length > 0) {
              setTownDropdownMode('pincode');
              setTownDropdownOffices(matched);
              setTownDropdownOpen(true);
              return;
            }
          }
          townTimerRef.current = window.setTimeout(() => {
            void lookupPostalByTown(trimmed);
          }, 320);
        } else {
          setTownDropdownOpen(false);
        }
      }
    },
    [
      addressMode,
      address.pincode,
      townDropdownMode,
      lookupPostalByPincode,
      lookupPostalByTown,
      checkStatePincodeConsistency,
    ]
  );

  const handleSelectPostalOffice = (office: PostalOffice) => {
    const matchedState = office.state
      ? INDIA_STATES_AND_UTS.find(
          (s) => s.name.toLowerCase() === String(office.state).toLowerCase()
        )?.name || office.state
      : '';
    setAddress((prev) => {
      const next: AddressDraft = {
        ...prev,
        townVillage: office.name || prev.townVillage,
        cityName: office.district || prev.cityName,
        deliveryState: matchedState || prev.deliveryState,
        pincode: office.pincode || prev.pincode,
      };
      if (addressMode === 'manual') manualDraftRef.current = next;
      return next;
    });
    setTownDropdownOpen(false);
    setPincodeStatus({
      tone: 'success',
      message: `Verified: ${office.name}, ${office.district || ''}, ${matchedState || office.state || ''}${office.pincode ? ` - ${office.pincode}` : ''}`,
    });
  };

  const persistConfirmedOrderLocally = useCallback(
    (
      orderRecord: ConfirmedOrderRecord,
      orderDbToken: string | null,
      details: Omit<ConfirmedOrderView, 'orderRecord' | 'gstBreakdown'>
    ) => {
      try {
        const custId = String(authenticatedCustomer?.id || orderRecord.customerId || '').trim();
        if (custId) {
          const rawMyOrders = window.localStorage.getItem(CUSTOMER_ORDERS_KEY);
          const parsed = rawMyOrders ? (JSON.parse(rawMyOrders) as unknown) : null;
          let prevList: ConfirmedOrderRecord[] = [];
          if (Array.isArray(parsed)) {
            prevList = parsed.filter(
              (o): o is ConfirmedOrderRecord =>
                Boolean(o && typeof o === 'object' && String((o as ConfirmedOrderRecord).customerId || '').trim() === custId)
            );
          } else if (
            parsed &&
            typeof parsed === 'object' &&
            String((parsed as { customerId?: string }).customerId || '').trim() === custId &&
            Array.isArray((parsed as { orders?: unknown[] }).orders)
          ) {
            prevList = (parsed as { orders: ConfirmedOrderRecord[] }).orders;
          }
          const cleaned = prevList.filter((o) => o && o.orderNumber !== orderRecord.orderNumber);
          cleaned.unshift({
            ...orderRecord,
            customerId: custId,
            savedAt: new Date().toISOString(),
          });
          window.localStorage.setItem(
            CUSTOMER_ORDERS_KEY,
            JSON.stringify({
              customerId: custId,
              orders: cleaned.slice(0, 50),
            })
          );
          const orderTruck = (
            window as Window & {
              NeydhalOrderTruck?: {
                trigger?: () => void;
                refresh?: (force?: boolean) => void;
              };
            }
          ).NeydhalOrderTruck;
          if (orderTruck?.trigger) {
            orderTruck.trigger();
          } else if (orderTruck?.refresh) {
            orderTruck.refresh(false);
          }
        }
      } catch {
        // ignore storage errors
      }

      if (pendingCheckout?.source === 'bag') {
        clearBag();
      }
      try {
        window.localStorage.removeItem(PENDING_CHECKOUT_KEY);
      } catch {
        // ignore storage errors
      }

      if (syncChannelRef.current) {
        try {
          syncChannelRef.current.postMessage({
            type: 'ORDERS_UPDATED',
            order: orderRecord || null,
            dbToken: orderDbToken || null,
            timestamp: Date.now(),
          });
          syncChannelRef.current.postMessage({
            type: 'CATALOG_UPDATED',
            timestamp: Date.now(),
          });
        } catch {
          // ignore broadcast errors
        }
      }

      setConfirmedOrder({
        ...details,
        orderRecord,
        gstBreakdown: orderRecord.gstBreakdown || gstBreakdown,
      });
      void refreshStore(true);
      void refreshAuth();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(`Payment verified! Order ${details.finalOrderNumber} confirmed.`, 'success');
    },
    [authenticatedCustomer, pendingCheckout, clearBag, gstBreakdown, refreshStore, refreshAuth, showToast]
  );

  const handleSubmitOrder = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!authenticatedCustomer) {
      showToast('Please sign in to your account before placing an order.', 'error');
      return;
    }
    if (!pendingCheckout || isSubmittingOrder) return;

    if (razorpayConfig.checked && !razorpayConfig.configured) {
      showToast('Razorpay online payment is not configured yet.', 'error');
      return;
    }

    const name = customerName.trim();
    const rawPhone = customerPhone.trim();
    const digits = rawPhone.replace(/\D/g, '');
    const email = customerEmail.trim().toLowerCase();
    const doorNumber = address.doorNumber.trim();
    const streetName = address.streetName.trim();
    const streetName2 = address.streetName2.trim();
    const landmark = address.landmark.trim();
    const townVillage = address.townVillage.trim();
    const cityName = address.cityName.trim();
    const deliveryState = address.deliveryState.trim();
    const pincode = address.pincode.replace(/\D/g, '');
    const notes = deliveryNotes.trim();

    if (!name) {
      showToast('Please enter your full name', 'error');
      nameInputRef.current?.focus();
      return;
    }
    if (digits.length < 10) {
      showToast('Please enter a valid 10-digit mobile number', 'error');
      phoneInputRef.current?.focus();
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showToast('Please enter a valid email address', 'error');
      emailInputRef.current?.focus();
      return;
    }
    if (
      addressMode === 'saved' &&
      (!doorNumber || !streetName || !townVillage || !cityName || !deliveryState || pincode.length !== 6)
    ) {
      switchAddressMode('manual');
      showToast('Please select a saved address or enter your delivery address manually', 'error');
      window.setTimeout(() => doorInputRef.current?.focus(), 0);
      return;
    }
    if (!doorNumber) {
      showToast('Please enter your door / flat / house number', 'error');
      doorInputRef.current?.focus();
      return;
    }
    if (!streetName) {
      showToast('Please enter your street name / colony name', 'error');
      streetInputRef.current?.focus();
      return;
    }
    if (!townVillage) {
      showToast('Please enter your town / village name', 'error');
      townInputRef.current?.focus();
      return;
    }
    if (!cityName) {
      showToast('Please enter your district name', 'error');
      cityInputRef.current?.focus();
      return;
    }
    if (!deliveryState) {
      showToast('Please select your Delivery State / Union Territory', 'error');
      stateSelectRef.current?.focus();
      return;
    }
    if (pincode.length !== 6) {
      showToast('Please enter a valid 6-digit pincode', 'error');
      pincodeInputRef.current?.focus();
      return;
    }

    const customerPhoneWa = digits.length === 10 ? `91${digits}` : digits;
    const combinedStreet = [streetName, streetName2].filter(Boolean).join(', ');
    const landmarkSeg = landmark ? `, Landmark: ${landmark}` : '';
    const formattedAddress = `Door/Flat: ${doorNumber}, ${combinedStreet}${landmarkSeg}, ${townVillage}, ${cityName}, ${deliveryState} - ${pincode}`;

    setIsSubmittingOrder(true);
    setSubmitLabel('Creating Order…');

    let createdPayload: {
      order?: ConfirmedOrderRecord & { id: string; orderNumber: string; totalUnits?: number };
      razorpayOrder?: { id: string; amount: number; currency?: string };
      keyId?: string;
      dbToken?: string | null;
      code?: string;
      error?: string;
      updatedProducts?: StoreProduct[];
    } | null = null;

    try {
      await ensureRazorpaySdkLoaded();
      const resp = await fetch('/api/store/payments/razorpay/create-order', {
        method: 'POST',
        credentials: 'include',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify({
          customerName: name,
          customerPhone: rawPhone,
          customerEmail: email,
          doorNumber,
          streetName,
          streetName2,
          landmark,
          townVillage,
          cityName,
          deliveryState,
          pincode,
          customerGstin: '',
          customerBusinessName: '',
          customerBillingAddress: '',
          deliveryNotes: notes,
          items: pendingCheckout.items,
        }),
      });
      const rawText = await resp.text().catch(() => '');
      if (rawText) {
        try {
          createdPayload = JSON.parse(rawText) as typeof createdPayload;
        } catch {
          createdPayload = {};
        }
      } else {
        createdPayload = {};
      }

      if (
        !resp.ok ||
        !createdPayload?.order ||
        !createdPayload?.razorpayOrder ||
        !createdPayload?.keyId
      ) {
        if (resp.status === 401 || createdPayload?.code === 'CUSTOMER_SIGNIN_REQUIRED') {
          setAuthenticatedCustomer(null);
          setAuthChecked(true);
        } else if (resp.status === 409) {
          void refreshStore(true);
        }
        let fallbackErr = 'Could not start Razorpay checkout. Please try again.';
        if (!createdPayload?.error) {
          if (resp.status === 401) {
            fallbackErr = 'Please sign in to your account before placing an order.';
          } else if (resp.status === 403) {
            fallbackErr = 'Checkout request was blocked (403). Please refresh the page and try again.';
          } else if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
            fallbackErr = 'Payment service is temporarily unavailable. Please try again shortly.';
          } else if (!resp.ok) {
            fallbackErr = `Could not start Razorpay checkout (HTTP ${resp.status}). Please try again.`;
          } else {
            fallbackErr = 'Unexpected server response during checkout. Please refresh and try again.';
          }
        }
        showToast(createdPayload?.error || fallbackErr, 'error');
        setIsSubmittingOrder(false);
        return;
      }

      if (Array.isArray(createdPayload.updatedProducts) && createdPayload.updatedProducts.length > 0) {
        void refreshStore(true);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Network error starting checkout. Please try again.',
        'error'
      );
      setIsSubmittingOrder(false);
      return;
    }

    const pendingOrder = createdPayload.order;
    const rzpOrder = createdPayload.razorpayOrder;
    let paymentVerified = false;
    let verifyingInFlight = false;

    const releasePendingCheckout = async () => {
      try {
        const cancelResp = await fetch('/api/store/payments/razorpay/cancel-pending', {
          method: 'POST',
          credentials: 'include',
          headers: getCustomerAuthHeaders({
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          }),
          body: JSON.stringify({
            orderId: pendingOrder.id,
            razorpayOrderId: rzpOrder.id,
          }),
        });
        const cancelData = (await cancelResp.json().catch(() => ({}))) as {
          restoredProducts?: StoreProduct[];
        };
        if (cancelResp.ok && Array.isArray(cancelData.restoredProducts) && cancelData.restoredProducts.length > 0) {
          void refreshStore(true);
        }
      } catch {
        // ignore release error
      }
    };

    const rzpOptions: Record<string, unknown> = {
      key: createdPayload.keyId,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency || 'INR',
      name: 'Neydhal Clothing',
      description: `Order ${pendingOrder.orderNumber} · ${pendingOrder.totalUnits || pendingCheckout.totalUnits} ${(pendingOrder.totalUnits || pendingCheckout.totalUnits) === 1 ? 'piece' : 'pieces'}`,
      order_id: rzpOrder.id,
      prefill: {
        name,
        contact: digits.length === 10 ? digits : customerPhoneWa,
        ...(email ? { email } : {}),
      },
      notes: {
        order_id: pendingOrder.id,
        order_number: pendingOrder.orderNumber,
        ...(email ? { customer_email: email } : {}),
      },
      theme: {
        color: '#431067',
      },
      modal: {
        ondismiss: async () => {
          if (paymentVerified || verifyingInFlight) return;
          setSubmitLabel('Releasing reservation…');
          await releasePendingCheckout();
          setIsSubmittingOrder(false);
          showToast('Payment cancelled. Your bag is saved if you want to try again.', 'info');
        },
      },
      handler: async (rzpResponse: RazorpayResponse) => {
        verifyingInFlight = true;
        setSubmitLabel('Verifying Payment…');
        try {
          const verifyResp = await fetch('/api/store/payments/razorpay/verify', {
            method: 'POST',
            credentials: 'include',
            headers: getCustomerAuthHeaders({
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            }),
            body: JSON.stringify({
              orderId: pendingOrder.id,
              razorpay_order_id: rzpResponse.razorpay_order_id,
              razorpay_payment_id: rzpResponse.razorpay_payment_id,
              razorpay_signature: rzpResponse.razorpay_signature,
            }),
          });
          const rawVerifyText = await verifyResp.text().catch(() => '');
          let verifyData: {
            order?: ConfirmedOrderRecord;
            dbToken?: string | null;
            error?: string;
          } = {};
          if (rawVerifyText) {
            try {
              verifyData = JSON.parse(rawVerifyText) as typeof verifyData;
            } catch {
              verifyData = {};
            }
          }
          if (!verifyResp.ok || !verifyData.order) {
            showToast(
              verifyData.error ||
                (verifyResp.ok
                  ? 'Payment verification returned an unexpected response. Check My Orders shortly.'
                  : `Payment verification failed (HTTP ${verifyResp.status}). Contact support with your payment ID.`),
              'error'
            );
            setIsSubmittingOrder(false);
            return;
          }
          paymentVerified = true;
          const verified = verifyData.order;
          persistConfirmedOrderLocally(
            verified,
            verifyData.dbToken || createdPayload?.dbToken || null,
            {
              name,
              rawPhone,
              customerEmail: String(verified.customerEmail || email || ''),
              customerPhoneWa,
              formattedAddress,
              notes,
              deliveryState,
              finalItemsSubtotal: Number(verified.itemsSubtotal ?? summaryValues.itemsSubtotal),
              finalDeliveryCharge: Number(verified.deliveryCharge ?? summaryValues.combinedCharge),
              finalTotalPayable: Number(verified.subtotal ?? summaryValues.grandTotal),
              finalOrderNumber: String(verified.orderNumber || pendingOrder.orderNumber),
            }
          );
        } catch {
          showToast('Could not verify payment due to network error. Check My Orders shortly.', 'error');
        } finally {
          verifyingInFlight = false;
          setIsSubmittingOrder(false);
        }
      },
    };

    try {
      const RazorpayCtor = window.Razorpay;
      if (typeof RazorpayCtor !== 'function') {
        throw new Error('Razorpay checkout SDK is unavailable.');
      }
      const rzp = new RazorpayCtor(rzpOptions);
      rzp.on('payment.failed', (failResp) => {
        const reason =
          failResp?.error?.description ||
          failResp?.error?.reason ||
          'Payment attempt failed. Please try again.';
        showToast(reason, 'error');
      });
      setSubmitLabel('Waiting for Razorpay…');
      rzp.open();
    } catch (openErr) {
      await releasePendingCheckout();
      showToast(
        openErr instanceof Error ? openErr.message : 'Could not open Razorpay checkout.',
        'error'
      );
      setIsSubmittingOrder(false);
    }
  };

  const handleDownloadConfirmedPdf = async () => {
    if (!confirmedOrder || downloadingPdf) return;
    const ord = confirmedOrder.orderRecord;
    const ordId = String(ord.id || confirmedOrder.finalOrderNumber || '');
    const invTok = String(ord.invoiceToken || '');
    const invNo = String(ord.invoiceNumber || `INV-${confirmedOrder.finalOrderNumber || ordId}`);
    const pdfFileName = `${invNo.replace(/[^A-Za-z0-9_-]/g, '_') || 'Tax_Invoice'}.pdf`;
    const pdfHref = `/api/store/orders/${encodeURIComponent(ordId)}/invoice?format=pdf${invTok ? `&token=${encodeURIComponent(invTok)}` : ''}`;

    setDownloadingPdf(true);
    try {
      let res = await fetch(pdfHref, { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 503) {
        const errData = (await res.clone().json().catch(() => null)) as { localFallback?: boolean } | null;
        if (errData?.localFallback) {
          res = await fetch('/api/store/orders/invoice-pdf', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: ord }),
          });
        }
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || 'Could not download tax invoice PDF.');
      }
      const contentType = String(res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/pdf')) {
        throw new Error('Server did not return a PDF document.');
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
      showToast(`Downloaded ${pdfFileName}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not download Tax Invoice PDF.', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const currentCheckoutTarget = `${location.pathname}${location.search}${location.hash || ''}` || '/place-order';
  const signInHref = `/customer-login?reason=checkout&next=${encodeURIComponent(currentCheckoutTarget)}`;
  const registerHref = `/customer-login?tab=register&reason=checkout&next=${encodeURIComponent(currentCheckoutTarget)}`;
  const submitDisabled =
    isSubmittingOrder || (razorpayConfig.checked && !razorpayConfig.configured);

  const isLoadingView = !confirmedOrder && (!authChecked || (storeLoading && allProducts.length === 0));
  const isResolvingMissing = !confirmedOrder && authChecked && !storeLoading && !backfillDone && !pendingCheckout && checkoutSpec.rawItems.length > 0;
  const showLoading = isLoadingView || isResolvingMissing;
  const showSignInGate = !confirmedOrder && !showLoading && !authenticatedCustomer;
  const showEmptyState = !confirmedOrder && !showLoading && authenticatedCustomer && !pendingCheckout;
  const showCheckoutForm = !confirmedOrder && !showLoading && authenticatedCustomer && Boolean(pendingCheckout);

  const accountPrefillSummary = useMemo(() => {
    if (!authenticatedCustomer) return '';
    const custCode = formatCustomerDisplayCode(
      authenticatedCustomer.whatsappNumber,
      authenticatedCustomer.customerCode
    );
    const accountEmail = authenticatedCustomer.googleEmail || authenticatedCustomer.email || '';
    const contactSummary = [
      custCode ? `Customer ID: ${custCode}` : '',
      authenticatedCustomer.whatsappNumber ? `WhatsApp ${authenticatedCustomer.whatsappNumber}` : '',
      accountEmail,
      savedAddresses.length > 0
        ? `${savedAddresses.length} saved address${savedAddresses.length > 1 ? 'es' : ''}`
        : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return `Signed in as ${authenticatedCustomer.fullName || 'Customer'}${contactSummary ? ` (${contactSummary})` : ''}.`;
  }, [authenticatedCustomer, savedAddresses.length]);

  const confirmedInvoiceInfo = useMemo(() => {
    if (!confirmedOrder) return null;
    const ord = confirmedOrder.orderRecord;
    const dispatched = isOrderDispatched(ord);
    if (!dispatched) return null;
    const ordId = String(ord.id || confirmedOrder.finalOrderNumber || '');
    if (!ordId) return null;
    const invTok = String(ord.invoiceToken || '');
    return {
      viewHref: `/tax-invoice?orderId=${encodeURIComponent(ordId)}${invTok ? `&token=${encodeURIComponent(invTok)}` : ''}`,
    };
  }, [confirmedOrder]);

  return (
    <>
      {/* Breadcrumb Strip */}
      <section className="border-b border-stonewarm bg-sand/50">
        <div className="w-full lg:max-w-[94%] 2xl:max-w-[90%] mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-stone-600 flex-wrap">
            <Link to="/" className="hover:text-[#431067] font-medium transition-colors">
              Home
            </Link>
            <i className="fa-solid fa-chevron-right text-[9px] text-gold" aria-hidden="true" />
            <Link to="/search" className="hover:text-[#431067] font-medium transition-colors">
              Collection
            </Link>
            <i className="fa-solid fa-chevron-right text-[9px] text-gold" aria-hidden="true" />
            <span className="text-[#431067] font-semibold">Buy</span>
          </nav>

          <Link
            to={checkoutSpec.safeReturn}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <i className="fa-solid fa-arrow-left text-[11px]" aria-hidden="true" />
            <span>Back</span>
          </Link>
        </div>
      </section>

      {/* Checkout Content */}
      <section className="w-full lg:max-w-[94%] 2xl:max-w-[90%] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#431067] mb-1">
            Neydhal Clothing · Checkout Desk
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-stone-900">Buy Now</h1>
          <p className="mt-1.5 text-sm text-stone-600">
            First enter your compulsory delivery details below, then review your Order Summary at the bottom before confirming.
          </p>
        </div>

        {/* Auth Check / Catalog Loading State */}
        {showLoading && (
          <div className="text-center py-14 px-6 bg-white border border-stonewarm rounded-2xl shadow-sm">
            <div className="w-12 h-12 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-3">
              <i className="fa-solid fa-spinner fa-spin text-lg" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-stone-700">
              Verifying your account &amp; preparing checkout…
            </p>
          </div>
        )}

        {/* Sign In Required Gate */}
        {showSignInGate && (
          <div className="bg-white border border-stonewarm rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#431067] text-gold-soft flex items-center justify-center shrink-0">
                <i className="fa-solid fa-user-lock text-lg" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#431067]">
                  Customer Sign-In Required
                </p>
                <h2 className="font-display text-2xl font-semibold text-stone-900">
                  Sign In to Place Your Order
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  Please sign in or create your Neydhal Clothing account before placing your order. Your selected items and shopping bag are saved automatically and will reflect in your account.
                </p>
              </div>
            </div>

            {pendingCheckout && pendingCheckout.items.length > 0 && (
              <div className="rounded-xl border border-stonewarm bg-ivory/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#431067]">
                  <span>Saved Checkout Items</span>
                  <span className="tabular-nums font-bold">
                    ₹{formatInrPlain(pendingCheckout.subtotal)} ({pendingCheckout.totalUnits}{' '}
                    {pendingCheckout.totalUnits === 1 ? 'piece' : 'pieces'})
                  </span>
                </div>
                <div className="divide-y divide-stonewarm/60 text-xs text-stone-700">
                  {pendingCheckout.items.map((it) => (
                    <div
                      key={`${it.productId}::${it.size}`}
                      className="py-2 flex items-center justify-between gap-3"
                    >
                      <span className="truncate font-medium text-stone-800">
                        {it.title}
                        {it.category === 'saree' ? '' : ` (${it.size})`} × {it.quantity}
                      </span>
                      <span className="tabular-nums font-semibold text-stone-900 shrink-0">
                        ₹{formatInrPlain(it.lineTotal)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-1">
              <Link
                to={signInHref}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors"
              >
                <i className="fa-solid fa-right-to-bracket text-xs text-gold-soft" aria-hidden="true" />
                <span>Sign In &amp; Continue Order</span>
              </Link>
              <Link
                to={registerHref}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors"
              >
                <span>New Customer? Create Account</span>
              </Link>
              <Link
                to={checkoutSpec.safeReturn}
                className="inline-flex items-center justify-center px-4 py-3 text-xs sm:text-sm font-semibold text-stone-600 hover:text-stone-900 rounded-lg transition-colors sm:ml-auto"
              >
                Back to Store
              </Link>
            </div>
          </div>
        )}

        {/* Empty / Unavailable Order State */}
        {showEmptyState && (
          <div className="text-center py-16 px-6 bg-white border border-stonewarm rounded-2xl shadow-sm">
            <div className="w-14 h-14 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-4">
              <i className="fa-solid fa-bag-shopping text-xl" aria-hidden="true" />
            </div>
            <h2 className="font-display text-2xl font-semibold text-stone-900">
              No items selected for order
            </h2>
            <p className="mt-2 text-sm text-stone-600 max-w-md mx-auto">
              Select a saree or blouse from our catalog or add pieces to your bag before placing an order.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/category"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
              >
                Browse Categories
              </Link>
              <Link
                to="/search"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors"
              >
                Search Collection
              </Link>
            </div>
          </div>
        )}

        {/* Step 1: Delivery Details -> Step 2: Order Summary */}
        {showCheckoutForm && pendingCheckout && (
          <form
            onSubmit={handleSubmitOrder}
            noValidate
            className="grid grid-cols-1 xl:grid-cols-12 gap-6 xl:gap-8 items-start"
          >
            {/* SECTION 1: DELIVERY DETAILS */}
            <div className="xl:col-span-7 bg-white border border-stonewarm rounded-2xl p-5 sm:p-7 shadow-sm space-y-5">
              <div className="border-b border-stonewarm/70 pb-3.5">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#431067]">Step 1</p>
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-stone-900 mt-0.5">
                  Delivery Details
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  Fields marked with * are compulsory. Delivery Notes &amp; Requests is optional.
                </p>
                {accountPrefillSummary && (
                  <p className="mt-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 inline-flex items-center gap-1.5 font-medium">
                    <i className="fa-solid fa-circle-check text-emerald-600" aria-hidden="true" />
                    <span>{accountPrefillSummary}</span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="order-customer-name" className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Full Name *
                  </label>
                  <input
                    ref={nameInputRef}
                    id="order-customer-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div>
                  <label htmlFor="order-customer-phone" className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Contact Mobile Number (WhatsApp) *
                  </label>
                  <input
                    ref={phoneInputRef}
                    id="order-customer-phone"
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="order-customer-email" className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Customer Email ID{' '}
                  <span className="font-normal text-stone-500">
                    (Optional — maps orders to your account)
                  </span>
                </label>
                <input
                  ref={emailInputRef}
                  id="order-customer-email"
                  type="email"
                  autoComplete="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>

              {/* Delivery Address Mode Toggle */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="block text-xs font-semibold text-stone-700">Delivery Address *</span>
                  <Link
                    to="/my-account#saved-addresses"
                    className="text-[11px] font-semibold text-[#431067] hover:underline underline-offset-2"
                  >
                    Manage Saved Addresses
                  </Link>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Delivery Address Entry Option"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={addressMode === 'saved'}
                    onClick={() => switchAddressMode('saved')}
                    className={
                      addressMode === 'saved'
                        ? 'flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border-2 border-[#431067] bg-[#FAF5FF] text-[#431067] shadow-sm transition-colors cursor-pointer'
                        : 'flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border border-stonewarm bg-ivory/60 text-stone-700 hover:bg-sand/70 transition-colors cursor-pointer'
                    }
                  >
                    <span className="inline-flex items-center gap-2">
                      <i className="fa-solid fa-bookmark text-xs" aria-hidden="true" />
                      <span>Choose Saved Address</span>
                    </span>
                    {savedAddresses.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-white border border-stonewarm text-[10px] font-bold text-[#431067] tabular-nums">
                        {savedAddresses.length}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={addressMode === 'manual'}
                    onClick={() => switchAddressMode('manual')}
                    className={
                      addressMode === 'manual'
                        ? 'flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border-2 border-[#431067] bg-[#FAF5FF] text-[#431067] shadow-sm transition-colors cursor-pointer'
                        : 'flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl border border-stonewarm bg-ivory/60 text-stone-700 hover:bg-sand/70 transition-colors cursor-pointer'
                    }
                  >
                    <i className="fa-solid fa-pen-to-square text-xs" aria-hidden="true" />
                    <span>Enter Address Manually</span>
                  </button>
                </div>

                {addressMode === 'saved' && (
                  <div className="space-y-2.5">
                    {savedAddresses.length === 0 ? (
                      <div className="rounded-xl border border-stonewarm bg-sand/50 p-4 text-xs text-stone-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span className="font-medium text-stone-700">
                          No saved delivery address found in My Account yet.
                        </span>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <Link
                            to="/my-account#saved-addresses"
                            className="px-3 py-1.5 rounded-lg font-semibold text-white bg-[#431067] hover:bg-[#2F094B] transition-colors"
                          >
                            Add Address in My Account
                          </Link>
                          <button
                            type="button"
                            onClick={() => switchAddressMode('manual')}
                            className="px-3 py-1.5 rounded-lg font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm transition-colors cursor-pointer"
                          >
                            Enter Manually
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {savedAddresses.map((addr) => {
                          const isSelected = addr.id === selectedSavedAddressId;
                          const recName = addr.recipientName || authenticatedCustomer?.fullName || '';
                          const recPhone = addr.phone || authenticatedCustomer?.whatsappNumber || '';
                          const contactLine = [recName, recPhone].filter(Boolean).join(' · ');
                          return (
                            <label
                              key={addr.id}
                              className={
                                isSelected
                                  ? 'block rounded-xl border-2 border-[#431067] bg-[#FAF5FF] p-3.5 cursor-pointer transition-colors'
                                  : 'block rounded-xl border border-stonewarm bg-ivory/50 hover:bg-sand/50 p-3.5 cursor-pointer transition-colors'
                              }
                            >
                              <div className="flex items-start gap-3">
                                <input
                                  type="radio"
                                  name="checkout-saved-address-choice"
                                  value={addr.id}
                                  checked={isSelected}
                                  onChange={() => {
                                    setSelectedSavedAddressId(addr.id);
                                    if (addr.recipientName) setCustomerName(addr.recipientName);
                                    if (addr.phone) setCustomerPhone(addr.phone);
                                    applyAddressFields(addr);
                                  }}
                                  className="mt-1 w-4 h-4 text-[#431067] border-stonewarm focus:ring-[#431067]"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {addr.label && (
                                      <span className="px-2 py-0.5 rounded bg-white border border-stonewarm text-[11px] font-semibold text-[#431067]">
                                        {addr.label}
                                      </span>
                                    )}
                                    {addr.isDefault && (
                                      <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                                        Default
                                      </span>
                                    )}
                                    {contactLine && (
                                      <span className="text-xs font-semibold text-stone-900">
                                        {contactLine}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs sm:text-sm text-stone-700 leading-relaxed">
                                    {addr.doorNumber}, {addr.streetName}, {addr.townVillage},{' '}
                                    {addr.cityName}, {addr.deliveryState} - {addr.pincode}
                                  </p>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Manual Address Fields */}
              {addressMode === 'manual' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="order-customer-door" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Door / Flat / House Number *
                      </label>
                      <input
                        ref={doorInputRef}
                        id="order-customer-door"
                        type="text"
                        required
                        value={address.doorNumber}
                        onChange={(e) => updateManualField('doorNumber', e.target.value)}
                        placeholder="e.g. No. 12B / Flat 304"
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                    <div>
                      <label htmlFor="order-customer-street" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Street Name / Colony Name *
                      </label>
                      <input
                        ref={streetInputRef}
                        id="order-customer-street"
                        type="text"
                        required
                        value={address.streetName}
                        onChange={(e) => updateManualField('streetName', e.target.value)}
                        placeholder="e.g. Gandhi Road / Anna Nagar"
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="order-customer-street2" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Street Name 2 <span className="font-normal text-stone-500">(Optional)</span>
                      </label>
                      <input
                        id="order-customer-street2"
                        type="text"
                        value={address.streetName2}
                        onChange={(e) => updateManualField('streetName2', e.target.value)}
                        placeholder="e.g. Apartment, Block, Cross Street"
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                    <div>
                      <label htmlFor="order-customer-landmark" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Landmark <span className="font-normal text-stone-500">(Optional)</span>
                      </label>
                      <input
                        id="order-customer-landmark"
                        type="text"
                        value={address.landmark}
                        onChange={(e) => updateManualField('landmark', e.target.value)}
                        placeholder="e.g. Near Bus Stand / Temple"
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="order-customer-pincode" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Pincode *
                      </label>
                      <input
                        ref={pincodeInputRef}
                        id="order-customer-pincode"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={address.pincode}
                        onChange={(e) => updateManualField('pincode', e.target.value)}
                        placeholder="6-digit PIN (auto-fills location)"
                        className="w-full px-3.5 py-2.5 text-sm tabular-nums font-mono bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                    <div ref={townWrapperRef} className="relative">
                      <label htmlFor="order-customer-town" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Town / Village Name *
                      </label>
                      <input
                        ref={townInputRef}
                        id="order-customer-town"
                        type="text"
                        required
                        autoComplete="off"
                        value={address.townVillage}
                        onChange={(e) => updateManualField('townVillage', e.target.value)}
                        onFocus={() => {
                          if (townDropdownOffices.length > 0 && address.townVillage.trim().length >= 3) {
                            setTownDropdownOpen(true);
                          }
                        }}
                        placeholder="Enter or select town / village"
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                      {townDropdownOpen && townDropdownOffices.length > 0 && (
                        <div
                          role="listbox"
                          aria-label="Matching towns and villages"
                          className="absolute left-0 right-0 top-full mt-1 z-30 max-h-56 overflow-y-auto bg-white border border-stonewarm rounded-lg shadow-lg divide-y divide-stonewarm/50"
                        >
                          <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-stone-500 bg-ivory/70 sticky top-0">
                            {townDropdownMode === 'pincode'
                              ? `Select town / village (${townDropdownOffices.length} matched)`
                              : `Matching locations (${townDropdownOffices.length})`}
                          </div>
                          {townDropdownOffices.slice(0, 20).map((office, idx) => (
                            <button
                              key={`${office.name}-${office.pincode || idx}`}
                              type="button"
                              role="option"
                              aria-selected={false}
                              onClick={() => handleSelectPostalOffice(office)}
                              className="w-full text-left px-3 py-2 hover:bg-[#FAF5FF] transition-colors cursor-pointer flex flex-col gap-0.5"
                            >
                              <span className="text-xs font-semibold text-stone-900">
                                {office.name}
                              </span>
                              <span className="text-[11px] text-stone-600">
                                {[
                                  office.district ? `${office.district} Dist.` : '',
                                  office.state || '',
                                  office.pincode ? `PIN ${office.pincode}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {pincodeStatus.tone !== 'hidden' && (
                    <div
                      className={`text-xs rounded-lg px-3 py-2 border flex flex-wrap items-center justify-between gap-2 ${
                        pincodeStatus.tone === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : pincodeStatus.tone === 'warn'
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-sand/60 border-stonewarm text-[#431067]'
                      }`}
                    >
                      <span>{pincodeStatus.message}</span>
                      {pincodeStatus.actionLabel && pincodeStatus.targetState && (
                        <button
                          type="button"
                          onClick={() => {
                            const target = pincodeStatus.targetState || '';
                            setAddress((prev) => {
                              const next = { ...prev, deliveryState: target };
                              if (addressMode === 'manual') manualDraftRef.current = next;
                              return next;
                            });
                            setPincodeStatus({
                              tone: 'success',
                              message: `State updated to ${target} for pincode ${address.pincode}.`,
                            });
                          }}
                          className="px-2.5 py-1 rounded-md bg-white border border-amber-300 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
                        >
                          {pincodeStatus.actionLabel}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="order-customer-city" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        District *
                      </label>
                      <input
                        ref={cityInputRef}
                        id="order-customer-city"
                        type="text"
                        required
                        value={address.cityName}
                        onChange={(e) => updateManualField('cityName', e.target.value)}
                        placeholder="Enter district name"
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                    <div>
                      <label htmlFor="order-customer-state" className="block text-xs font-semibold text-stone-700 mb-1.5">
                        State / Union Territory (India) *
                      </label>
                      <select
                        ref={stateSelectRef}
                        id="order-customer-state"
                        required
                        value={address.deliveryState}
                        onChange={(e) => updateManualField('deliveryState', e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      >
                        <option value="">Select State / Union Territory…</option>
                        <optgroup label="Indian States">
                          {INDIAN_STATES.map((entry) => (
                            <option key={entry.name} value={entry.name}>
                              {entry.name}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Union Territories">
                          {INDIAN_UTS.map((entry) => (
                            <option key={entry.name} value={entry.name}>
                              {entry.name}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {hasSelectedState && (
                <p className="text-xs font-medium text-[#431067] bg-sand/70 border border-stonewarm rounded-lg px-3.5 py-2.5">
                  {summaryValues.combinedCharge > 0
                    ? `Shipping & Packaging for ${selectedDeliveryState}: ₹${formatInrPlain(summaryValues.combinedCharge)} (inclusive of GST)`
                    : `Shipping & Packaging for ${selectedDeliveryState}: Free (₹0)`}
                </p>
              )}

              <div>
                <label htmlFor="order-customer-notes" className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Delivery Notes &amp; Requests{' '}
                  <span className="font-normal text-stone-500">(Optional)</span>
                </label>
                <textarea
                  id="order-customer-notes"
                  rows={3}
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  placeholder="Landmark, preferred delivery timing, blouse tailoring or saree fall & pico requests (optional)"
                  className="w-full px-3.5 py-2.5 text-sm bg-ivory/40 border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
                <p className="mt-1.5 text-[11px] text-stone-500">
                  Your order &amp; delivery updates will be linked to your contact WhatsApp mobile number and email ID. Payment is processed securely via Razorpay below.
                </p>
              </div>
            </div>

            {/* SECTION 2: ORDER SUMMARY */}
            <div className="xl:col-span-5 xl:sticky xl:top-24 bg-white border border-stonewarm rounded-2xl p-5 sm:p-7 shadow-sm space-y-5">
              <div className="border-b border-stonewarm/70 pb-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#431067]">Step 2</p>
                  <h2 className="font-display text-xl sm:text-2xl font-semibold text-stone-900 mt-0.5">
                    Order Summary
                  </h2>
                </div>
                <span className="text-xs font-semibold text-stone-600 tabular-nums">
                  {pendingCheckout.totalUnits}{' '}
                  {pendingCheckout.totalUnits === 1 ? 'piece' : 'pieces'}
                </span>
              </div>

              <div className="divide-y divide-stonewarm/70">
                {pendingCheckout.items.map((it) => {
                  const sareeLen = it.saree_length || (it.with_blouse === false ? '5.5m' : '6.2m');
                  const metaText =
                    it.category === 'saree'
                      ? `${it.sku} · Length: ${sareeLen} · ${it.with_blouse !== false ? 'With Blouse' : 'Without Blouse'} · Qty: ${it.quantity} × ₹${formatInrPlain(it.unitPrice)}`
                      : `${it.sku} · Size ${it.size} · Qty: ${it.quantity} × ₹${formatInrPlain(it.unitPrice)}`;
                  return (
                    <div
                      key={`${it.productId}::${it.size}`}
                      className="py-3 flex items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <CheckoutItemThumb item={it} />
                        <div className="min-w-0">
                          <p className="font-display text-sm font-semibold text-stone-900 truncate">
                            {it.title}
                          </p>
                          <p className="text-stone-500 text-xs font-mono mt-0.5">{metaText}</p>
                          <p className="text-[10px] text-stone-400">Inclusive of all taxes</p>
                        </div>
                      </div>
                      <span className="text-sm font-bold text-stone-900 tabular-nums shrink-0">
                        ₹{formatInrPlain(it.lineTotal)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2.5 pt-3 border-t border-stonewarm">
                {pendingCheckout.totalSavings > 0 && (
                  <div className="flex items-center justify-between text-xs font-medium text-emerald-700 tabular-nums">
                    <span>Discount Savings</span>
                    <span>-₹{formatInrPlain(pendingCheckout.totalSavings)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between text-sm text-stone-700 tabular-nums">
                  <span>
                    Items Subtotal{' '}
                    <span className="text-[11px] text-stone-500 font-normal">(Incl. all taxes)</span>
                  </span>
                  <span className="font-semibold text-stone-900">
                    ₹{formatInrPlain(summaryValues.itemsSubtotal)}
                  </span>
                </div>
                <ShippingPackagingSummaryRow
                  combinedChargePaise={parseRupeesToPaise(summaryValues.combinedCharge)}
                  destinationState={summaryValues.refState}
                  isEstimate={!hasSelectedState}
                  gstPricingMode="inclusive"
                />
                <div className="flex items-center justify-between pt-3 border-t border-stonewarm text-base font-bold text-stone-900 tabular-nums">
                  <div>
                    <span>Final Payable Amount</span>
                    <p className="text-[11px] font-normal text-stone-500">
                      Inclusive of all taxes · No hidden fees added
                    </p>
                  </div>
                  <span className="text-2xl text-[#431067]">
                    ₹{formatInrPlain(summaryValues.grandTotal)}
                  </span>
                </div>
              </div>

              <div className="bg-sand/50 border border-stonewarm rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-[#431067] text-gold-soft flex items-center justify-center shrink-0 mt-0.5">
                    <i className="fa-solid fa-shield-halved text-sm" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs sm:text-sm font-semibold text-stone-900">
                      Razorpay Secure Online Payment
                    </p>
                    <p className="text-[11px] sm:text-xs text-stone-600">
                      Pay instantly via UPI (GPay, PhonePe, Paytm), Credit/Debit Cards, NetBanking, or Wallets.
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-stonewarm text-[11px] font-semibold text-[#431067] whitespace-nowrap self-start sm:self-center">
                  <i className="fa-solid fa-lock text-[10px] text-emerald-700" aria-hidden="true" />
                  <span>256-bit Encrypted</span>
                </span>
              </div>

              {razorpayConfig.checked && !razorpayConfig.configured && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
                  <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5" aria-hidden="true" />
                  <span>
                    Online payments via Razorpay are not configured yet on the server. Please check back shortly or contact our store on WhatsApp.
                  </span>
                </div>
              )}

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={submitDisabled}
                  className="inline-flex items-center justify-center gap-2 px-7 py-3 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 disabled:cursor-not-allowed rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] focus-visible:ring-offset-2 cursor-pointer"
                >
                  <i
                    className={`fa-solid ${isSubmittingOrder ? 'fa-spinner fa-spin' : 'fa-lock'} text-xs text-gold-soft`}
                    aria-hidden="true"
                  />
                  <span>{isSubmittingOrder ? submitLabel : 'Pay Now with Razorpay'}</span>
                </button>
              </div>
              <p className="text-[11px] text-stone-500 text-center sm:text-right leading-relaxed">
                By placing this order, you agree to our{' '}
                <Link
                  to="/policies?tab=terms"
                  className="font-medium text-[#431067] hover:underline underline-offset-2"
                >
                  Terms &amp; Conditions
                </Link>
                ,{' '}
                <Link
                  to="/policies?tab=returns"
                  className="font-medium text-[#431067] hover:underline underline-offset-2"
                >
                  Return &amp; Refund
                </Link>
                , and{' '}
                <Link
                  to="/policies?tab=shipping"
                  className="font-medium text-[#431067] hover:underline underline-offset-2"
                >
                  Shipping Policy
                </Link>
                .
              </p>
            </div>
          </form>
        )}

        {/* Order Confirmed View */}
        {confirmedOrder && (
          <div className="bg-white border border-stonewarm rounded-2xl p-6 sm:p-10 shadow-sm text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 mx-auto flex items-center justify-center">
              <i className="fa-solid fa-circle-check text-3xl" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
                Payment Verified · Order Confirmed
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900 mt-1">
                Thank You for Your Order!
              </h2>
              <p className="mt-2 text-sm text-stone-600">
                Order ID{' '}
                <span className="font-mono font-bold text-[#431067] bg-sand px-2.5 py-0.5 rounded">
                  {confirmedOrder.finalOrderNumber}
                </span>{' '}
                · Paid{' '}
                <span className="font-bold text-stone-900 tabular-nums">
                  ₹{formatInrPlain(confirmedOrder.finalTotalPayable)}
                </span>
              </p>
            </div>

            <div className="text-left bg-ivory/60 border border-stonewarm rounded-xl p-4 text-xs text-stone-700 space-y-1.5">
              <p>
                <span className="font-semibold text-stone-900">Deliver To:</span>{' '}
                {confirmedOrder.name} ({confirmedOrder.rawPhone})
                {confirmedOrder.customerEmail ? ` · ${confirmedOrder.customerEmail}` : ''}
              </p>
              <p>
                <span className="font-semibold text-stone-900">Address:</span>{' '}
                {confirmedOrder.formattedAddress}
              </p>
              <p>
                <span className="font-semibold text-stone-900">Invoice Type:</span>{' '}
                <span className="font-semibold text-[#431067]">B2C Tax Invoice (Retail Supply)</span>
              </p>
              {confirmedOrder.notes && (
                <p>
                  <span className="font-semibold text-stone-900">Notes:</span> {confirmedOrder.notes}
                </p>
              )}
              <p>
                <span className="font-semibold text-stone-900">Breakdown:</span> Items ₹
                {formatInrPlain(confirmedOrder.finalItemsSubtotal)} +{' '}
                {`Shipping & Packaging (${confirmedOrder.deliveryState}) ${
                  Number(
                    confirmedOrder.gstBreakdown?.totals?.deliveryInclusive ??
                      confirmedOrder.finalDeliveryCharge
                  ) > 0
                    ? `₹${formatInrPlain(
                        Number(
                          confirmedOrder.gstBreakdown?.totals?.deliveryInclusive ??
                            confirmedOrder.finalDeliveryCharge
                        )
                      )}`
                    : 'Free (₹0)'
                }`}
              </p>
              {confirmedOrder.gstBreakdown?.totals && (
                <p>
                  <span className="font-semibold text-stone-900">Taxable &amp; GST:</span> Taxable ₹
                  {formatInrTwo(Number(confirmedOrder.gstBreakdown.totals.taxableTotal || 0))} +{' '}
                  {confirmedOrder.gstBreakdown.supplyType === 'intra_state'
                    ? `CGST ₹${formatInrTwo(Number(confirmedOrder.gstBreakdown.totals.cgstTotal || 0))} + SGST ₹${formatInrTwo(Number(confirmedOrder.gstBreakdown.totals.sgstTotal || 0))}`
                    : `IGST ₹${formatInrTwo(Number(confirmedOrder.gstBreakdown.totals.igstTotal || 0))}`}{' '}
                  = Total ₹{formatInrTwo(Number(confirmedOrder.gstBreakdown.totals.grandTotal || 0))}{' '}
                  (Incl. GST ₹{formatInrTwo(Number(confirmedOrder.gstBreakdown.totals.totalGst || 0))})
                </p>
              )}
              <p>
                <span className="font-semibold text-stone-900">Payment:</span>{' '}
                <span className="font-semibold text-emerald-700">
                  Paid via {confirmedOrder.orderRecord.paymentMode || 'Razorpay'}
                </span>
                {(confirmedOrder.orderRecord.razorpayPaymentId || confirmedOrder.orderRecord.paymentUtr) && (
                  <>
                    {' '}
                    · ID{' '}
                    <code className="font-mono text-[#431067]">
                      {confirmedOrder.orderRecord.razorpayPaymentId ||
                        confirmedOrder.orderRecord.paymentUtr}
                    </code>
                  </>
                )}
              </p>
            </div>

            <p className="text-xs sm:text-sm text-stone-600 bg-sand/40 border border-stonewarm rounded-xl p-4 leading-relaxed">
              Your Razorpay payment is confirmed and your order is now queued for dispatch. We will share courier tracking updates for{' '}
              <span className="font-mono font-semibold text-stone-800">
                +{confirmedOrder.customerPhoneWa}
              </span>{' '}
              — you can also track live shipment status anytime in My Orders.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {confirmedInvoiceInfo && (
                <>
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => void handleDownloadConfirmedPdf()}
                    className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-70 rounded-lg transition-colors cursor-pointer"
                  >
                    <i
                      className={`fa-solid ${downloadingPdf ? 'fa-spinner fa-spin' : 'fa-file-pdf'} text-xs`}
                      aria-hidden="true"
                    />
                    <span>{downloadingPdf ? 'Generating PDF…' : 'Download Tax Invoice (PDF)'}</span>
                  </button>
                  <Link
                    to={confirmedInvoiceInfo.viewHref}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                  >
                    <i className="fa-solid fa-file-invoice text-xs" aria-hidden="true" />
                    <span>View A4 Tax Invoice</span>
                  </Link>
                </>
              )}
              <Link
                to="/my-orders"
                className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
              >
                <i className="fa-solid fa-box-open text-xs text-gold-soft" aria-hidden="true" />
                <span>View My Orders</span>
              </Link>
              <Link
                to="/category"
                className="inline-flex items-center justify-center px-6 py-2.5 text-sm font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors"
              >
                Browse Categories
              </Link>
              <Link
                to="/search"
                className="inline-flex items-center justify-center px-6 py-2.5 text-sm font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors"
              >
                Search Collection
              </Link>
            </div>
          </div>
        )}
      </section>
    </>
  );
};
