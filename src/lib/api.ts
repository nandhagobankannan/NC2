import type { BagItem, StoreProduct, WishlistSnapshot } from '../types/store';

export const BRAND_LOGO_URL = '/assets/aistudio/Polished_Gold_Celtic_Knot_Emblem__1__f63ff82e.png';

export const LEGACY_STORAGE_KEYS = {
  BAG: 'ananta_couture_bag_v1',
  WISHLIST: 'ananta_couture_wishlist_v1',
  PENDING_CHECKOUT: 'ananta_couture_pending_checkout_v1',
} as const;

export const FALLBACK_HERO_BANNERS = [
  {
    id: 'fallback-kanjivaram',
    eyebrow: 'Heritage Looms',
    title: 'Royal Kanjivaram Silks',
    subtitle: 'Heirloom mulberry weaves finished with pure antique zari borders.',
    ctaLabel: 'Explore Sarees',
    imageUrl: '/src/assets/images/hero_kanjivaram_saree_banner_1796972320387.jpg',
    href: '/products?type=saree&category=Kanjivaram%20Silks',
  },
  {
    id: 'fallback-festive',
    eyebrow: 'Bridal & Festive Edit',
    title: 'Banarasi Weaves & Brocade Blouses',
    subtitle: 'Luminous brocades crafted for weddings, receptions, and celebrations.',
    ctaLabel: 'Shop Collection',
    imageUrl: '/src/assets/images/hero_festive_silk_collection_banner_1796972322723.jpg',
    href: '/search',
  },
  {
    id: 'fallback-atelier',
    eyebrow: 'Tailored Atelier',
    title: 'Ready-to-Wear Maggam & Silk Blouses',
    subtitle: 'Artisan-finished silhouettes tailored for effortless everyday and festive draping.',
    ctaLabel: 'Browse Blouses',
    imageUrl: '/src/assets/images/hero_saree_blouse_atelier_1796205351330.jpg',
    href: '/category?type=blouse',
  },
];

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const method = String(init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }

  const res = await fetch(url, {
    ...init,
    method,
    headers,
    credentials: 'same-origin',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const msg =
      (data && typeof data === 'object' && 'error' in data && String((data as { error: unknown }).error)) ||
      (res.status === 503
        ? 'Store database is currently unreachable. Please try again shortly.'
        : `Request failed (${res.status}).`);
    const code =
      data && typeof data === 'object' && 'code' in data
        ? String((data as { code: unknown }).code || '')
        : undefined;
    throw new ApiError(msg, res.status, code);
  }

  return data as T;
}

export function safeExternalUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('mailto:') || trimmed.startsWith('tel:')) {
    return trimmed;
  }
  const candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function safeImageUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  if (trimmed.startsWith('data:image/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function safeGoogleAvatarUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function formatInr(value: number): string {
  const n = Math.max(0, Math.round(Number(value) || 0));
  return `₹${n.toLocaleString('en-IN')}`;
}

export function getUnitPricing(
  product: StoreProduct,
  size?: string
): { salePrice: number; listPrice: number; hasDiscount: boolean; discountPercent: number } {
  const chosenSize = size || product.sizes[0] || 'Standard';
  const sizeOverride =
    product.category === 'blouse' && product.size_prices && Number(product.size_prices[chosenSize]) > 0
      ? Math.round(Number(product.size_prices[chosenSize]))
      : 0;
  const basePrice = Math.max(0, Math.round(sizeOverride || product.price || 0));
  const rawDisc =
    product.discount_price !== null && product.discount_price > 0 && product.discount_price < product.price
      ? Math.round(product.discount_price)
      : 0;

  if (sizeOverride > 0 && product.discount_percent > 0 && product.discount_percent < 100) {
    const computed = Math.max(1, Math.round(sizeOverride * (1 - product.discount_percent / 100)));
    return {
      salePrice: computed,
      listPrice: sizeOverride,
      hasDiscount: computed < sizeOverride,
      discountPercent: product.discount_percent,
    };
  }

  if (rawDisc > 0 && sizeOverride === 0) {
    const pct =
      product.discount_percent > 0
        ? product.discount_percent
        : product.price > 0
          ? Math.round(((product.price - rawDisc) / product.price) * 100)
          : 0;
    return {
      salePrice: rawDisc,
      listPrice: basePrice,
      hasDiscount: rawDisc < basePrice,
      discountPercent: pct,
    };
  }

  return {
    salePrice: basePrice,
    listPrice: basePrice,
    hasDiscount: false,
    discountPercent: 0,
  };
}

export function getSizeStock(product: StoreProduct, size: string): number {
  if (product.out_of_stock || product.stock_quantity <= 0) return 0;
  if (product.size_stock && typeof product.size_stock[size] === 'number') {
    return Math.max(0, Math.floor(product.size_stock[size]));
  }
  return Math.max(0, Math.floor(product.stock_quantity || 0));
}

export function getFirstAvailableSize(product: StoreProduct): string {
  const sizes = product.sizes && product.sizes.length > 0 ? product.sizes : ['Standard'];
  const inStock = sizes.find((sz) => getSizeStock(product, sz) > 0);
  return inStock || sizes[0];
}

export const RESTOCK_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

export function isWithinRestockWindow(rawDate?: string | number | null): boolean {
  if (!rawDate) return false;
  const ts = typeof rawDate === 'number' ? rawDate : Date.parse(rawDate);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  const age = Date.now() - ts;
  return age >= -60000 && age <= RESTOCK_WINDOW_MS;
}

export function isProductRestockedRecently(product: StoreProduct): boolean {
  if (product.out_of_stock || product.stock_quantity <= 0) return false;
  return isWithinRestockWindow(product.restocked_at || product.restockedAt);
}

export function productHref(product: Pick<StoreProduct, 'id' | 'sku'>): string {
  const key = (product.id || product.sku || '').trim();
  return `/product?id=${encodeURIComponent(key)}`;
}

export function buildWhatsappInquiryUrl(whatsappNumber: string, text: string): string {
  const digits = String(whatsappNumber || '').replace(/\D+/g, '') || '919876543210';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function extractYoutubeVideoId(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const shortMatch = u.pathname.match(/\/shorts\/([A-Za-z0-9_-]{11})/);
    if (shortMatch) return shortMatch[1];
    const embedMatch = u.pathname.match(/\/embed\/([A-Za-z0-9_-]{11})/);
    if (embedMatch) return embedMatch[1];
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\//, '').slice(0, 11);
      if (/^[A-Za-z0-9_-]{11}$/.test(id)) return id;
    }
    const v = u.searchParams.get('v') || '';
    if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  } catch {
    return '';
  }
  return '';
}

export function readStoredBag(): BagItem[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEYS.BAG);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is BagItem => Boolean(item && typeof item === 'object' && item.productId))
      .map((item) => ({
        productId: String(item.productId).trim(),
        size: String(item.size || 'Standard').trim() || 'Standard',
        quantity: Math.max(1, Math.min(50, Math.floor(Number(item.quantity) || 1))),
      }));
  } catch {
    return [];
  }
}

export function writeStoredBag(items: BagItem[]): void {
  try {
    window.localStorage.setItem(LEGACY_STORAGE_KEYS.BAG, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function readStoredWishlist(): WishlistSnapshot[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEYS.WISHLIST);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WishlistSnapshot => Boolean(item && typeof item === 'object' && item.id)
    );
  } catch {
    return [];
  }
}

export function writeStoredWishlist(items: WishlistSnapshot[]): void {
  try {
    window.localStorage.setItem(LEGACY_STORAGE_KEYS.WISHLIST, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function toWishlistSnapshot(product: StoreProduct, preferredSize = ''): WishlistSnapshot {
  const rawImg = safeImageUrl(product.image_url);
  return {
    id: product.id,
    sku: product.sku,
    category: product.category,
    subcategory: product.subcategory,
    title: product.title,
    fabric: product.fabric,
    price: product.price,
    discount_price: product.discount_price,
    discount_percent: product.discount_percent,
    sizes: product.sizes.slice(0, 8),
    size_stock: product.size_stock,
    size_prices: product.size_prices,
    stock_quantity: product.stock_quantity,
    out_of_stock: product.out_of_stock,
    restocked_at: product.restocked_at || product.restockedAt || null,
    image_url: rawImg.startsWith('data:image/') && rawImg.length > 6000 ? '' : rawImg,
    preferredSize: preferredSize || getFirstAvailableSize(product),
    addedAt: new Date().toISOString(),
  };
}

export function savePendingCheckoutReturnUrl(returnUrl: string): void {
  try {
    window.localStorage.setItem(
      LEGACY_STORAGE_KEYS.PENDING_CHECKOUT,
      JSON.stringify({ returnUrl, savedAt: new Date().toISOString() })
    );
  } catch {
    // ignore storage quota errors
  }
}
