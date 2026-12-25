export const CUST_BEARER_KEY = 'nc_cust_bearer_v1';
export const CUST_PENDING_KEY = 'nc_cust_pending_google_v1';
export const LOGIN_NEXT_KEY = 'nc_customer_login_next_v1';
export const BAG_STORAGE_KEY = 'ananta_couture_bag_v1';
export const PENDING_CHECKOUT_KEY = 'ananta_couture_pending_checkout_v1';
export const BAG_SYNCED_CUSTOMER_KEY = 'nc_bag_synced_customer_v1';
export const GUEST_BAG_DIRTY_KEY = 'nc_guest_bag_dirty_v1';
export const CUSTOMER_ORDERS_KEY = 'neydhal_customer_orders_v1';

export const INDIA_STATES_AND_UTS: ReadonlyArray<{ name: string; type: 'State' | 'UT' }> = [
  { name: 'Andhra Pradesh', type: 'State' },
  { name: 'Arunachal Pradesh', type: 'State' },
  { name: 'Assam', type: 'State' },
  { name: 'Bihar', type: 'State' },
  { name: 'Chhattisgarh', type: 'State' },
  { name: 'Goa', type: 'State' },
  { name: 'Gujarat', type: 'State' },
  { name: 'Haryana', type: 'State' },
  { name: 'Himachal Pradesh', type: 'State' },
  { name: 'Jharkhand', type: 'State' },
  { name: 'Karnataka', type: 'State' },
  { name: 'Kerala', type: 'State' },
  { name: 'Madhya Pradesh', type: 'State' },
  { name: 'Maharashtra', type: 'State' },
  { name: 'Manipur', type: 'State' },
  { name: 'Meghalaya', type: 'State' },
  { name: 'Mizoram', type: 'State' },
  { name: 'Nagaland', type: 'State' },
  { name: 'Odisha', type: 'State' },
  { name: 'Punjab', type: 'State' },
  { name: 'Rajasthan', type: 'State' },
  { name: 'Sikkim', type: 'State' },
  { name: 'Tamil Nadu', type: 'State' },
  { name: 'Telangana', type: 'State' },
  { name: 'Tripura', type: 'State' },
  { name: 'Uttar Pradesh', type: 'State' },
  { name: 'Uttarakhand', type: 'State' },
  { name: 'West Bengal', type: 'State' },
  { name: 'Andaman and Nicobar Islands', type: 'UT' },
  { name: 'Chandigarh', type: 'UT' },
  { name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'UT' },
  { name: 'Delhi', type: 'UT' },
  { name: 'Jammu and Kashmir', type: 'UT' },
  { name: 'Ladakh', type: 'UT' },
  { name: 'Lakshadweep', type: 'UT' },
  { name: 'Puducherry', type: 'UT' },
];

export const ALLOWED_POST_LOGIN_PATHS = new Set([
  '/',
  '/index.html',
  '/place-order',
  '/place-order.html',
  '/my-account',
  '/my-account.html',
  '/my-orders',
  '/my-orders.html',
  '/search',
  '/search.html',
  '/wishlist',
  '/wishlist.html',
  '/category',
  '/category.html',
  '/products',
  '/products.html',
  '/product',
  '/product.html',
  '/offer-zone',
  '/offer-zone.html',
  '/new-arrivals',
  '/new-arrivals.html',
  '/best-sellers',
  '/best-sellers.html',
  '/banner',
  '/banner.html',
  '/short',
  '/short.html',
]);

export const LEGACY_UNMIGRATED_PATHS: string[] = [];

const memoryCustTokens: Record<string, string> = {};

export function readCustToken(key: string): string {
  try {
    const stored = window.sessionStorage.getItem(key);
    if (stored) {
      memoryCustTokens[key] = stored;
      return stored;
    }
  } catch {
    // ignore storage errors in restricted iframes
  }
  return memoryCustTokens[key] || '';
}

export function writeCustToken(key: string, value: string): void {
  if (value) memoryCustTokens[key] = value;
  else delete memoryCustTokens[key];
  try {
    if (value) window.sessionStorage.setItem(key, value);
    else window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors in restricted iframes
  }
}

export function getCustomerAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const bearer = readCustToken(CUST_BEARER_KEY);
  const pendingToken = readCustToken(CUST_PENDING_KEY);
  return {
    ...(extra || {}),
    ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    ...(pendingToken ? { 'X-Customer-Pending-Google': pendingToken } : {}),
  };
}

export interface CustomerApiError extends Error {
  code?: string;
  status?: number;
  registeredEmail?: string;
  data?: Record<string, unknown>;
}

export async function customerApiRequest<T = Record<string, unknown>>(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
  body?: unknown
): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    cache: method === 'GET' ? 'no-store' : undefined,
    headers: getCustomerAuthHeaders({
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      'X-Requested-With': 'XMLHttpRequest',
    }),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(
      typeof data.error === 'string' && data.error ? data.error : 'Request failed'
    ) as CustomerApiError;
    err.code = typeof data.code === 'string' ? data.code : '';
    err.status = res.status;
    err.registeredEmail = typeof data.registeredEmail === 'string' ? data.registeredEmail : '';
    err.data = data;
    throw err;
  }
  return data as T;
}

export function sanitizeNextTarget(raw: string): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.startsWith('//')) return '';
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.origin !== window.location.origin) return '';
    if (!ALLOWED_POST_LOGIN_PATHS.has(parsed.pathname)) return '';
    return `${parsed.pathname}${parsed.search}${parsed.hash || ''}`;
  } catch {
    return '';
  }
}

export function formatCustomerDisplayCode(whatsappNumber?: string, explicitCode?: string): string {
  const explicit = String(explicitCode || '').trim().toUpperCase();
  if (/^NC\d{3}$/.test(explicit)) return explicit;
  let digits = String(whatsappNumber || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  const firstThree = digits.slice(0, 3);
  return firstThree ? `NC${firstThree}` : '';
}

export function readLocalGuestBag(): Array<{ productId: string; size: string; quantity: number }> {
  try {
    const raw = window.localStorage.getItem(BAG_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((it) => it && (it.productId || it.id) && Number(it.quantity) > 0)
      .map((it) => ({
        productId: String(it.productId || it.id).trim(),
        size: String(it.size || 'Standard').trim() || 'Standard',
        quantity: Math.min(50, Math.max(1, parseInt(String(it.quantity), 10) || 1)),
      }));
  } catch {
    return [];
  }
}
