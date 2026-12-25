import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  hasAnyFooterInfo,
  hasAnyFooterSocialLink,
  normalizeFooterInfo,
  normalizeFooterSocialLinks,
  readLocalFooterInfo,
  readLocalSocialLinks,
  writeLocalFooterInfo,
  writeLocalSocialLinks,
} from '../lib/footerInfo';
import type {
  CustomerNotificationItem,
  StoreBootstrapResponse,
  StoreCategories,
  StoreHomeBanner,
  StoreProduct,
  StoreSettings,
  StoreYoutubeShort,
} from '../types/store';

const DEFAULT_SETTINGS: StoreSettings = {
  whatsappNumber: '919876543210',
  socialLinks: {
    facebook: '',
    instagram: '',
    youtube: '',
    gmail: '',
    whatsapp: '',
  },
  storeFooterInfo: {
    address: '',
    phone: '',
    supportEmail: '',
    gstNumber: '',
    googleMapsUrl: '',
  },
  youtubeShorts: [],
  homeBanners: [],
  hiddenCategories: [],
  deliveryCharges: {
    defaultPrice: 0,
    statePrices: {},
  },
};

interface StoreContextValue {
  loading: boolean;
  dbConfigured: boolean;
  error: string;
  version: number;
  products: StoreProduct[];
  visibleProducts: StoreProduct[];
  categories: StoreCategories;
  categoryImages: Record<string, string>;
  hiddenCategories: string[];
  bestSellerIds: string[];
  notices: string[];
  customerNotifications: CustomerNotificationItem[];
  settings: StoreSettings;
  banners: StoreHomeBanner[];
  shorts: StoreYoutubeShort[];
  refresh: (forceFresh?: boolean) => Promise<void>;
  getProductByIdOrSku: (idOrSku: string) => StoreProduct | undefined;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [dbConfigured, setDbConfigured] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [categories, setCategories] = useState<StoreCategories>({ saree: [], blouse: [] });
  const [categoryImages, setCategoryImages] = useState<Record<string, string>>({});
  const [hiddenCategories, setHiddenCategories] = useState<string[]>([]);
  const [bestSellerIds, setBestSellerIds] = useState<string[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [customerNotifications, setCustomerNotifications] = useState<CustomerNotificationItem[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(() => ({
    ...DEFAULT_SETTINGS,
    socialLinks: readLocalSocialLinks(),
    storeFooterInfo: readLocalFooterInfo(),
  }));
  const fetchingRef = useRef(false);

  const loadBootstrap = useCallback(async (forceFresh = false) => {
    if (fetchingRef.current && !forceFresh) return;
    fetchingRef.current = true;
    try {
      const data = await apiFetch<StoreBootstrapResponse>(
        `/api/store/bootstrap${forceFresh ? '?fresh=1' : ''}`
      );
      if (!data || typeof data !== 'object') {
        setError('Could not load store catalog.');
        return;
      }
      setDbConfigured(data.supabaseConfigured !== false);
      setVersion(Number(data.version) || 0);
      setProducts(Array.isArray(data.products) ? data.products : []);
      setCategories(
        data.categories && typeof data.categories === 'object'
          ? {
              saree: Array.isArray(data.categories.saree) ? data.categories.saree : [],
              blouse: Array.isArray(data.categories.blouse) ? data.categories.blouse : [],
            }
          : { saree: [], blouse: [] }
      );
      setCategoryImages(
        data.categoryImages && typeof data.categoryImages === 'object' ? data.categoryImages : {}
      );
      setHiddenCategories(
        Array.isArray(data.hiddenCategories)
          ? data.hiddenCategories
          : Array.isArray(data.settings?.hiddenCategories)
            ? data.settings.hiddenCategories
            : []
      );
      setBestSellerIds(Array.isArray(data.bestSellerIds) ? data.bestSellerIds : []);
      setNotices(Array.isArray(data.notices) ? data.notices : []);
      setCustomerNotifications(
        Array.isArray(data.customerNotifications) ? data.customerNotifications : []
      );
      const isAuthoritative = data.supabaseConfigured !== false;
      const incomingFooterRaw =
        data.settings && typeof data.settings === 'object'
          ? data.settings.storeFooterInfo
          : undefined;
      const normalizedFooter = normalizeFooterInfo(incomingFooterRaw);
      const cachedFooter = readLocalFooterInfo();
      const resolvedFooter =
        isAuthoritative || hasAnyFooterInfo(normalizedFooter)
          ? writeLocalFooterInfo(normalizedFooter)
          : cachedFooter;

      const incomingSocialRaw =
        data.settings && typeof data.settings === 'object'
          ? data.settings.socialLinks
          : undefined;
      const incomingWa =
        data.settings && typeof data.settings === 'object'
          ? data.settings.whatsappNumber
          : '';
      const cachedSocial = readLocalSocialLinks();
      const normalizedSocial = normalizeFooterSocialLinks(incomingSocialRaw, incomingWa);
      const resolvedSocial =
        isAuthoritative && incomingSocialRaw && typeof incomingSocialRaw === 'object'
          ? writeLocalSocialLinks(incomingSocialRaw, true)
          : hasAnyFooterSocialLink(normalizedSocial)
            ? writeLocalSocialLinks(normalizedSocial, false)
            : cachedSocial;

      setSettings(
        data.settings && typeof data.settings === 'object'
          ? {
              ...DEFAULT_SETTINGS,
              ...data.settings,
              socialLinks: resolvedSocial,
              storeFooterInfo: resolvedFooter,
              youtubeShorts: Array.isArray(data.settings.youtubeShorts)
                ? data.settings.youtubeShorts
                : [],
              homeBanners: Array.isArray(data.settings.homeBanners)
                ? data.settings.homeBanners
                : [],
              hiddenCategories: Array.isArray(data.settings.hiddenCategories)
                ? data.settings.hiddenCategories
                : [],
            }
          : {
              ...DEFAULT_SETTINGS,
              socialLinks: resolvedSocial,
              storeFooterInfo: resolvedFooter,
            }
      );
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect to the store right now.');
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap(false);
  }, [loadBootstrap]);

  // Subscribe to SSE live storefront updates (version bumps when admin edits catalog/notices)
  useEffect(() => {
    if (typeof window === 'undefined' || !('EventSource' in window)) return;
    let closed = false;
    let source: EventSource | null = null;
    try {
      source = new EventSource('/api/store/events');
      const handleUpdate = () => {
        if (!closed) {
          void loadBootstrap(true);
        }
      };
      source.addEventListener('store-update', handleUpdate);
      source.addEventListener('update', handleUpdate);
      source.onmessage = (ev) => {
        if (!closed && ev.data && ev.data !== 'ping') {
          void loadBootstrap(false);
        }
      };
      source.onerror = () => {
        // Browser EventSource retries automatically; avoid noisy logs.
      };
    } catch {
      source = null;
    }
    return () => {
      closed = true;
      source?.close();
    };
  }, [loadBootstrap]);

  const hiddenCategorySet = useMemo(
    () => new Set(hiddenCategories.map((k) => k.trim().toLowerCase())),
    [hiddenCategories]
  );

  const visibleProducts = useMemo(
    () =>
      products.filter((p) => {
        if (p.hidden) return false;
        const catKey = `${p.category}::${p.subcategory}`.toLowerCase();
        return !hiddenCategorySet.has(catKey);
      }),
    [products, hiddenCategorySet]
  );

  const productIndex = useMemo(() => {
    const byId = new Map<string, StoreProduct>();
    const bySku = new Map<string, StoreProduct>();
    products.forEach((p) => {
      if (p.id) byId.set(p.id.toLowerCase(), p);
      if (p.sku) bySku.set(p.sku.toLowerCase(), p);
    });
    return { byId, bySku };
  }, [products]);

  const getProductByIdOrSku = useCallback(
    (idOrSku: string): StoreProduct | undefined => {
      const clean = String(idOrSku || '').trim().toLowerCase();
      if (!clean) return undefined;
      return productIndex.byId.get(clean) || productIndex.bySku.get(clean);
    },
    [productIndex]
  );

  const value = useMemo<StoreContextValue>(
    () => ({
      loading,
      dbConfigured,
      error,
      version,
      products,
      visibleProducts,
      categories,
      categoryImages,
      hiddenCategories,
      bestSellerIds,
      notices,
      customerNotifications,
      settings,
      banners: settings.homeBanners,
      shorts: settings.youtubeShorts,
      refresh: loadBootstrap,
      getProductByIdOrSku,
    }),
    [
      loading,
      dbConfigured,
      error,
      version,
      products,
      visibleProducts,
      categories,
      categoryImages,
      hiddenCategories,
      bestSellerIds,
      notices,
      customerNotifications,
      settings,
      loadBootstrap,
      getProductByIdOrSku,
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
};

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used within StoreProvider');
  }
  return ctx;
}
