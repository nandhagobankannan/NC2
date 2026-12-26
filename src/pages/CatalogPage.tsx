import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  FilterDrawer,
  type CatalogFiltersState,
  type StockFilter,
} from '../components/FilterDrawer';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import {
  apiFetch,
  getSizeStock,
  getUnitPricing,
  isWithinRestockWindow,
  safeImageUrl,
} from '../lib/api';
import type { ProductCategory, StoreProduct, StoreProductsResponse } from '../types/store';

export type CatalogMode =
  | 'products'
  | 'search'
  | 'offer-zone'
  | 'new-arrivals'
  | 'best-sellers'
  | 'banner';

const MODE_META: Record<
  CatalogMode,
  {
    eyebrow: string;
    title: string;
    subtitle: string;
    drawerTitle: string;
    typeLabel: string;
    categoryLabel: string;
    showQuickOfferToggle: boolean;
    showTypeTabs: boolean;
  }
> = {
  products: {
    eyebrow: 'Neydhal Collection',
    title: 'All Products',
    subtitle: 'Browse pieces crafted under this collection with live per-size availability.',
    drawerTitle: 'Filter & Category',
    typeLabel: 'Collection Type',
    categoryLabel: 'Switch Category',
    showQuickOfferToggle: false,
    showTypeTabs: false,
  },
  search: {
    eyebrow: 'Curated Ready-to-Ship',
    title: 'Sarees & Signature Blouses',
    subtitle: 'Find sarees, blouses, fabrics, subcategories, or exact product SKUs.',
    drawerTitle: 'Filter Collection',
    typeLabel: 'Product Type',
    categoryLabel: 'Category',
    showQuickOfferToggle: true,
    showTypeTabs: true,
  },
  'offer-zone': {
    eyebrow: 'Limited Savings',
    title: 'Offer Zone',
    subtitle: 'Curated special-price weaves and festive blouse picks.',
    drawerTitle: 'Filter Offer Zone',
    typeLabel: 'Product Type',
    categoryLabel: 'Category',
    showQuickOfferToggle: false,
    showTypeTabs: true,
  },
  'new-arrivals': {
    eyebrow: 'Fresh From The Loom',
    title: 'New Arrivals',
    subtitle: 'The latest additions across Kanjivaram, Banarasi, Organza, and silk blouses.',
    drawerTitle: 'Filter New Arrivals',
    typeLabel: 'Product Type',
    categoryLabel: 'Category',
    showQuickOfferToggle: true,
    showTypeTabs: true,
  },
  'best-sellers': {
    eyebrow: 'Customer Favorites',
    title: 'Best Sellers',
    subtitle: 'Most-loved sarees and blouses ordered by Neydhal patrons.',
    drawerTitle: 'Filter Best Sellers',
    typeLabel: 'Product Type',
    categoryLabel: 'Category',
    showQuickOfferToggle: true,
    showTypeTabs: true,
  },
  banner: {
    eyebrow: 'Featured Edit',
    title: 'Curated Banner Collection',
    subtitle: 'Shop the handpicked pieces featured in this campaign.',
    drawerTitle: 'Filter Banner Items',
    typeLabel: 'Product Type',
    categoryLabel: 'Category',
    showQuickOfferToggle: false,
    showTypeTabs: true,
  },
};

function isWithinTwoDayRestockWindow(rawDate: string | null | undefined): boolean {
  return isWithinRestockWindow(rawDate);
}

export const CatalogPage: React.FC<{ mode: CatalogMode }> = ({ mode }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    loading: storeLoading,
    visibleProducts,
    categories,
    hiddenCategories,
    bestSellerIds,
    banners,
    customerNotifications,
    dbConfigured,
  } = useStore();

  const rawType = (searchParams.get('type') || '').toLowerCase();
  const selectedType: 'ALL' | ProductCategory =
    rawType === 'saree' || rawType === 'blouse' ? rawType : 'ALL';
  const selectedSubcategory = (searchParams.get('category') || '').trim() || 'ALL';
  const queryParam = (searchParams.get('q') || '').trim();
  const bannerId = (searchParams.get('id') || '').trim();
  const skuParam = (searchParams.get('sku') || '').trim() || 'ALL';
  const sizeParam = (searchParams.get('size') || '').trim() || 'ALL';
  const rawStock = (searchParams.get('stock') || '').toUpperCase();
  const stockParam: StockFilter =
    rawStock === 'IN_STOCK' || rawStock === 'OUT_OF_STOCK' || rawStock === 'RESTOCKED'
      ? rawStock
      : 'ALL';
  const offerOnlyParam = searchParams.get('offer') === '1';
  const discountOnlyParam = searchParams.get('discount') === '1';

  const [searchInput, setSearchInput] = useState(queryParam);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);

  // Server-backed paginated products for large catalogs in /products, /search, /offer-zone
  const [serverProducts, setServerProducts] = useState<StoreProduct[] | null>(null);
  const [serverPage, setServerPage] = useState(1);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [serverLoading, setServerLoading] = useState(false);

  useEffect(() => {
    setSearchInput(queryParam);
  }, [queryParam]);

  const appliedFilters = useMemo<CatalogFiltersState>(
    () => ({
      type: selectedType,
      subcategory: selectedSubcategory,
      sku: skuParam,
      size: selectedType === 'saree' ? 'ALL' : sizeParam,
      stock: stockParam,
      offerOnly: offerOnlyParam,
      discountOnly: discountOnlyParam,
    }),
    [
      selectedType,
      selectedSubcategory,
      skuParam,
      sizeParam,
      stockParam,
      offerOnlyParam,
      discountOnlyParam,
    ]
  );

  const restockedLookup = useMemo(() => {
    const ids = new Set<string>();
    const skus = new Set<string>();
    customerNotifications.forEach((n) => {
      const kind = String(n.type || '').toLowerCase();
      if (!kind.includes('restock')) return;
      if (n.productId) ids.add(String(n.productId).trim());
      if (n.productSku) skus.add(String(n.productSku).trim().toUpperCase());
    });
    return { ids, skus };
  }, [customerNotifications]);

  const isProductRestocked = useCallback(
    (product: StoreProduct): boolean => {
      if (product.out_of_stock || product.stock_quantity <= 0) return false;
      if (isWithinTwoDayRestockWindow(product.restocked_at || product.restockedAt)) return true;
      const pid = (product.id || '').trim();
      const psku = (product.sku || '').trim().toUpperCase();
      return Boolean(
        (pid && restockedLookup.ids.has(pid)) || (psku && restockedLookup.skus.has(psku))
      );
    },
    [restockedLookup]
  );

  const activeBanner = useMemo(
    () => (mode === 'banner' ? banners.find((b) => b.id === bannerId) || banners[0] || null : null),
    [mode, banners, bannerId]
  );

  // Query /api/store/products for /products, /search, and /offer-zone when DB is active.
  useEffect(() => {
    if (!dbConfigured || mode === 'best-sellers' || mode === 'new-arrivals' || mode === 'banner') {
      setServerProducts(null);
      return;
    }
    let cancelled = false;
    const loadPage = async () => {
      setServerLoading(true);
      try {
        const params = new URLSearchParams();
        params.set('page', '1');
        params.set('limit', '120');
        if (mode === 'offer-zone') params.set('offer_zone', '1');
        const res = await apiFetch<StoreProductsResponse>(`/api/store/products?${params.toString()}`);
        if (!cancelled && res && Array.isArray(res.products)) {
          const hiddenSet = new Set(hiddenCategories.map((k) => k.trim().toLowerCase()));
          setServerProducts(
            res.products.filter(
              (p) => !p.hidden && !hiddenSet.has(`${p.category}::${p.subcategory}`.toLowerCase())
            )
          );
          setServerPage(res.pagination?.page || 1);
          setServerHasMore(Boolean(res.pagination?.hasMore));
        }
      } catch {
        if (!cancelled) setServerProducts(null);
      } finally {
        if (!cancelled) setServerLoading(false);
      }
    };
    void loadPage();
    return () => {
      cancelled = true;
    };
  }, [dbConfigured, mode, hiddenCategories]);

  const handleLoadMore = async () => {
    if (!serverHasMore || serverLoading) return;
    setServerLoading(true);
    try {
      const nextPage = serverPage + 1;
      const params = new URLSearchParams();
      params.set('page', String(nextPage));
      params.set('limit', '120');
      if (mode === 'offer-zone') params.set('offer_zone', '1');
      const res = await apiFetch<StoreProductsResponse>(`/api/store/products?${params.toString()}`);
      if (res && Array.isArray(res.products)) {
        const hiddenSet = new Set(hiddenCategories.map((k) => k.trim().toLowerCase()));
        setServerProducts((prev) => {
          const existing = new Set((prev || []).map((p) => p.id));
          const fresh = res.products.filter(
            (p) =>
              !p.hidden &&
              !existing.has(p.id) &&
              !hiddenSet.has(`${p.category}::${p.subcategory}`.toLowerCase())
          );
          return [...(prev || []), ...fresh];
        });
        setServerPage(res.pagination?.page || nextPage);
        setServerHasMore(Boolean(res.pagination?.hasMore));
      }
    } finally {
      setServerLoading(false);
    }
  };

  const baseProducts = useMemo(() => {
    if (mode === 'banner') {
      if (!activeBanner) return visibleProducts;
      const idSet = new Set(activeBanner.productIds);
      return idSet.size > 0
        ? visibleProducts.filter((p) => idSet.has(p.id))
        : visibleProducts;
    }
    if (mode === 'best-sellers') {
      const byId = new Map(visibleProducts.map((p) => [p.id, p]));
      const ordered = bestSellerIds
        .map((id) => byId.get(id))
        .filter((p): p is StoreProduct => Boolean(p));
      return ordered.length > 0 ? ordered : visibleProducts;
    }
    if (mode === 'new-arrivals') {
      return [...visibleProducts].sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });
    }
    if (serverProducts !== null) return serverProducts;
    if (mode === 'offer-zone') return visibleProducts.filter((p) => p.offer_zone);
    return visibleProducts;
  }, [mode, activeBanner, visibleProducts, bestSellerIds, serverProducts]);

  const filterWith = useCallback(
    (list: StoreProduct[], f: CatalogFiltersState, searchText: string): StoreProduct[] => {
      const q = searchText.trim().toLowerCase();
      const out = list.filter((p) => {
        if (f.type !== 'ALL' && p.category !== f.type) return false;
        if (
          f.subcategory !== 'ALL' &&
          p.subcategory.toLowerCase() !== f.subcategory.toLowerCase()
        ) {
          return false;
        }
        if (f.sku !== 'ALL' && p.sku.toLowerCase() !== f.sku.toLowerCase()) return false;
        if (q) {
          const hit =
            p.title.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            p.fabric.toLowerCase().includes(q) ||
            p.subcategory.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q);
          if (!hit) return false;
        }
        const totalOut = Boolean(p.out_of_stock) || p.stock_quantity <= 0;
        if (f.size !== 'ALL' && f.type !== 'saree') {
          if (p.category !== 'blouse') return false;
          if (!(p.sizes || []).includes(f.size)) return false;
          const sizeQty = totalOut ? 0 : getSizeStock(p, f.size);
          const sizeOut = sizeQty <= 0;
          if (f.stock === 'IN_STOCK' && sizeOut) return false;
          if (f.stock === 'OUT_OF_STOCK' && !sizeOut) return false;
          if (f.stock === 'RESTOCKED' && (sizeOut || !isProductRestocked(p))) return false;
        } else {
          if (f.stock === 'IN_STOCK' && totalOut) return false;
          if (f.stock === 'OUT_OF_STOCK' && !totalOut) return false;
          if (f.stock === 'RESTOCKED' && (totalOut || !isProductRestocked(p))) return false;
        }
        if (mode === 'offer-zone') {
          if (f.discountOnly && !getUnitPricing(p).hasDiscount) return false;
        } else if (f.offerOnly && !p.offer_zone) {
          return false;
        }
        return true;
      });
      if (mode === 'offer-zone') {
        out.sort((a, b) => getUnitPricing(b).discountPercent - getUnitPricing(a).discountPercent);
      }
      return out;
    },
    [isProductRestocked, mode]
  );

  const filteredProducts = useMemo(
    () => filterWith(baseProducts, appliedFilters, searchInput),
    [baseProducts, appliedFilters, searchInput, filterWith]
  );

  const countMatches = useCallback(
    (draft: CatalogFiltersState) => filterWith(baseProducts, draft, searchInput).length,
    [baseProducts, searchInput, filterWith]
  );

  const stockCounts = useMemo(() => {
    const basePool = filterWith(baseProducts, { ...appliedFilters, stock: 'ALL' }, searchInput);
    const counts = {
      ALL: basePool.length,
      IN_STOCK: 0,
      RESTOCKED: 0,
      OUT_OF_STOCK: 0,
    };
    const sizeFilterActive = appliedFilters.size !== 'ALL' && appliedFilters.type !== 'saree';
    basePool.forEach((p) => {
      const totalOut = Boolean(p.out_of_stock) || p.stock_quantity <= 0;
      const qty = sizeFilterActive
        ? totalOut
          ? 0
          : getSizeStock(p, appliedFilters.size)
        : totalOut
          ? 0
          : p.stock_quantity;
      if (qty <= 0) {
        counts.OUT_OF_STOCK += 1;
      } else {
        counts.IN_STOCK += 1;
        if (isProductRestocked(p)) counts.RESTOCKED += 1;
      }
    });
    return counts;
  }, [baseProducts, appliedFilters, searchInput, filterWith, isProductRestocked]);

  const writeFiltersToUrl = (next: CatalogFiltersState, nextQuery?: string) => {
    const params = new URLSearchParams();
    if (mode === 'banner' && bannerId) params.set('id', bannerId);
    if (next.type !== 'ALL') params.set('type', next.type);
    if (next.subcategory !== 'ALL') params.set('category', next.subcategory);
    if (next.sku !== 'ALL') params.set('sku', next.sku);
    if (next.size !== 'ALL' && next.type !== 'saree') params.set('size', next.size);
    if (next.stock !== 'ALL') params.set('stock', next.stock);
    if (mode === 'offer-zone') {
      if (next.discountOnly) params.set('discount', '1');
    } else if (next.offerOnly) {
      params.set('offer', '1');
    }
    const q = nextQuery !== undefined ? nextQuery : queryParam;
    if (q.trim()) params.set('q', q.trim());
    setSearchParams(params);
  };

  const resetAllFilters = () => {
    setSearchInput('');
    const params = new URLSearchParams();
    if (mode === 'banner' && bannerId) params.set('id', bannerId);
    setSearchParams(params);
  };

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; remove: () => void }> = [];
    if (appliedFilters.type !== 'ALL') {
      chips.push({
        key: 'type',
        label: appliedFilters.type === 'saree' ? 'Sarees' : 'Blouses',
        remove: () =>
          writeFiltersToUrl({
            ...appliedFilters,
            type: 'ALL',
            subcategory: 'ALL',
            sku: 'ALL',
          }),
      });
    }
    if (appliedFilters.subcategory !== 'ALL') {
      chips.push({
        key: 'subcategory',
        label: appliedFilters.subcategory,
        remove: () =>
          writeFiltersToUrl({ ...appliedFilters, subcategory: 'ALL', sku: 'ALL' }),
      });
    }
    if (appliedFilters.sku !== 'ALL') {
      chips.push({
        key: 'sku',
        label: `SKU: ${appliedFilters.sku}`,
        remove: () => writeFiltersToUrl({ ...appliedFilters, sku: 'ALL' }),
      });
    }
    if (appliedFilters.size !== 'ALL') {
      chips.push({
        key: 'size',
        label: `Size: ${appliedFilters.size}`,
        remove: () => writeFiltersToUrl({ ...appliedFilters, size: 'ALL' }),
      });
    }
    if (appliedFilters.stock !== 'ALL') {
      chips.push({
        key: 'stock',
        label:
          appliedFilters.stock === 'IN_STOCK'
            ? 'In Stock'
            : appliedFilters.stock === 'OUT_OF_STOCK'
              ? 'Out of Stock'
              : 'Restocked',
        remove: () => writeFiltersToUrl({ ...appliedFilters, stock: 'ALL' }),
      });
    }
    if (mode === 'offer-zone' && appliedFilters.discountOnly) {
      chips.push({
        key: 'discount',
        label: 'Discounted Deals',
        remove: () => writeFiltersToUrl({ ...appliedFilters, discountOnly: false }),
      });
    } else if (mode !== 'offer-zone' && appliedFilters.offerOnly) {
      chips.push({
        key: 'offer',
        label: 'Offer Zone',
        remove: () => writeFiltersToUrl({ ...appliedFilters, offerOnly: false }),
      });
    }
    return chips;
  }, [appliedFilters, mode]);

  const activeFilterCount = activeFilterChips.length;
  const meta = MODE_META[mode];
  const headingTitle =
    mode === 'banner' && activeBanner?.title
      ? activeBanner.title
      : selectedSubcategory !== 'ALL'
        ? selectedSubcategory
        : selectedType === 'saree' && mode === 'products'
          ? 'Sarees'
          : selectedType === 'blouse' && mode === 'products'
            ? 'Blouses'
            : meta.title;

  const isBusy = (storeLoading && visibleProducts.length === 0) || (serverLoading && !serverProducts);

  return (
    <div className="w-full">
      {/* Banner Campaign Hero */}
      {mode === 'banner' && activeBanner && (
        <section className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-6">
          <div className="rounded-2xl overflow-hidden relative bg-rosewood-dark shadow-md aspect-[16/7] max-h-80">
            {safeImageUrl(activeBanner.imageUrl) && (
              <img
                src={safeImageUrl(activeBanner.imageUrl)}
                alt={activeBanner.title}
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#1B072C]/85 via-[#1B072C]/30 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8 text-white">
              <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-gold-soft">
                {activeBanner.eyebrow || meta.eyebrow}
              </span>
              <h1 className="mt-1 font-display text-2xl sm:text-4xl font-semibold">
                {activeBanner.title}
              </h1>
              {activeBanner.subtitle && (
                <p className="mt-1 text-xs sm:text-sm text-white/90 max-w-2xl">
                  {activeBanner.subtitle}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Products Page Purple Header Strip (matches products.html) */}
      {mode === 'products' && (
        <section className="bg-[#431067] text-white border-b border-[#5D1B8C]">
          <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-3.5 sm:px-6 lg:px-8 py-3 sm:py-5 space-y-1.5 sm:space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Link
                  to="/category"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-[#561883] hover:bg-[#67219A] border border-gold-soft/35 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <i className="fa-solid fa-arrow-left text-[10px]" aria-hidden="true" />
                  <span>Categories</span>
                </Link>
                <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-2 text-xs text-white/80 flex-wrap">
                  <Link to="/" className="hover:text-white transition-colors">Home</Link>
                  <i className="fa-solid fa-chevron-right text-[9px] text-gold-soft" aria-hidden="true" />
                  <Link
                    to={selectedType === 'ALL' ? '/category' : `/category?type=${selectedType}`}
                    className="hover:text-white transition-colors"
                  >
                    {selectedType === 'blouse' ? 'Blouses' : selectedType === 'saree' ? 'Sarees' : 'Categories'}
                  </Link>
                  {selectedSubcategory !== 'ALL' && (
                    <>
                      <i className="fa-solid fa-chevron-right text-[9px] text-gold-soft" aria-hidden="true" />
                      <span className="text-gold-soft font-semibold">{selectedSubcategory}</span>
                    </>
                  )}
                </nav>
              </div>
              <p className="text-[11px] sm:text-sm font-medium text-gold-soft tabular-nums whitespace-nowrap shrink-0">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'piece' : 'pieces'}
              </p>
            </div>

            <div className="min-w-0">
              <p className="hidden sm:block text-[11px] font-semibold uppercase tracking-[0.16em] text-gold-soft mb-0.5">
                {selectedType === 'blouse'
                  ? 'Blouses Collection'
                  : selectedType === 'saree'
                    ? 'Sarees Collection'
                    : meta.eyebrow}
              </p>
              <h1 className="font-display text-lg sm:text-3xl font-semibold text-white leading-tight truncate">
                {headingTitle}
              </h1>
              <p className="hidden sm:block mt-1 text-xs sm:text-sm text-white/85">
                {meta.subtitle}
              </p>
            </div>
          </div>
        </section>
      )}

      <section className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-3.5 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-16 space-y-3 sm:space-y-6">
        {/* Heading + Segmented Tabs for search / offer-zone / new-arrivals / best-sellers / banner */}
        {mode !== 'products' && (
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            {!(mode === 'banner' && activeBanner) && (
              <div className="min-w-0">
                <p className="hidden sm:block text-xs font-semibold uppercase tracking-[0.16em] text-[#431067]">
                  {meta.eyebrow}
                </p>
                <h1 className="font-display text-lg sm:text-3xl font-semibold text-stone-900 leading-tight">
                  {headingTitle}
                </h1>
              </div>
            )}

            <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-4 sm:ml-auto">
              {meta.showTypeTabs && (
                <div
                  className="inline-flex items-center p-0.5 sm:p-1 bg-sand border border-stonewarm rounded-lg shrink-0"
                  role="tablist"
                  aria-label="Filter by product type"
                >
                  {(
                    [
                      { key: 'ALL', mobile: 'All', desktop: 'All Items' },
                      { key: 'saree', mobile: 'Sarees', desktop: 'Sarees' },
                      { key: 'blouse', mobile: 'Blouses', desktop: 'Blouses' },
                    ] as const
                  ).map((tab) => {
                    const active = appliedFilters.type === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() =>
                          writeFiltersToUrl({
                            ...appliedFilters,
                            type: tab.key,
                            subcategory: 'ALL',
                            sku: 'ALL',
                            size: tab.key === 'saree' ? 'ALL' : appliedFilters.size,
                          })
                        }
                        className={`px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[11px] sm:text-sm rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'font-semibold bg-[#431067] text-white shadow-sm'
                            : 'font-medium text-stone-700 hover:text-[#431067]'
                        }`}
                      >
                        <span className="sm:hidden">{tab.mobile}</span>
                        <span className="hidden sm:inline">{tab.desktop}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] sm:text-sm text-stone-600 tabular-nums whitespace-nowrap">
                {filteredProducts.length} {filteredProducts.length === 1 ? 'piece' : 'pieces'}
              </p>
            </div>
          </div>
        )}

        {/* Compact Search & Left Filter Sidebar Trigger Bar (exact match to original pages) */}
        <div className="bg-white border border-stonewarm rounded-xl p-2 sm:p-3 shadow-sm space-y-2">
          <div className="flex flex-row items-center gap-2 sm:gap-3">
            {/* Left Sidebar Filter Button */}
            <button
              id="open-filter-btn"
              type="button"
              onClick={() => setFilterDrawerOpen(true)}
              aria-haspopup="dialog"
              aria-controls="filter-drawer"
              aria-expanded={filterDrawerOpen}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 py-1.5 sm:py-2.5 text-xs sm:text-sm font-semibold text-[#431067] bg-sand hover:bg-stonewarm/60 border border-stonewarm rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] cursor-pointer"
            >
              <i className="fa-solid fa-sliders text-xs" aria-hidden="true" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span
                  id="active-filter-badge"
                  className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[10px] font-bold rounded-full bg-[#431067] text-white tabular-nums"
                >
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* Quick Offer Zone Toggle (matches search/new-arrivals/best-sellers) */}
            {meta.showQuickOfferToggle && (
              <button
                id="offer-zone-toggle-btn"
                type="button"
                aria-pressed={appliedFilters.offerOnly}
                onClick={() =>
                  writeFiltersToUrl({
                    ...appliedFilters,
                    offerOnly: !appliedFilters.offerOnly,
                  })
                }
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 text-xs sm:text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] cursor-pointer ${
                  appliedFilters.offerOnly
                    ? 'bg-[#431067] text-white border-[#431067]'
                    : 'text-[#431067] bg-gold-muted hover:bg-gold-soft/45 border-gold/45'
                }`}
              >
                <i
                  className={`fa-solid fa-tag text-xs ${appliedFilters.offerOnly ? 'text-gold-soft' : 'text-[#B8863B]'}`}
                  aria-hidden="true"
                />
                <span>Offer Zone</span>
              </button>
            )}

            {/* Search Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                writeFiltersToUrl(appliedFilters, searchInput);
              }}
              className="relative flex-1 min-w-0"
            >
              <label htmlFor="search-input" className="sr-only">
                Search by title, fabric, category, or SKU code
              </label>
              <i
                className="fa-solid fa-magnifying-glass absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 text-stone-400 text-xs sm:text-sm pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="search-input"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  mode === 'products'
                    ? 'Search title, fabric, or SKU…'
                    : 'Search title, fabric, category, or SKU…'
                }
                className="w-full pl-8 sm:pl-10 pr-8 sm:pr-9 py-1.5 sm:py-2.5 text-xs sm:text-sm bg-ivory/70 border border-stonewarm rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067] transition-colors"
              />
              {searchInput && (
                <button
                  id="clear-search-btn"
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    if (queryParam) writeFiltersToUrl(appliedFilters, '');
                  }}
                  aria-label="Clear search"
                  className="absolute right-1.5 sm:right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
                >
                  <i className="fa-solid fa-xmark text-xs" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>

          {/* Quick Stock Status Filter Tags */}
          <div
            className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar pt-2 border-t border-stonewarm/60"
            role="group"
            aria-label="Filter by stock status"
          >
            {(
              [
                {
                  key: 'IN_STOCK',
                  label: 'In Stock',
                  dot: 'bg-emerald-500',
                  activeCls: 'bg-emerald-700 text-white border-emerald-700 shadow-xs',
                  idleCls:
                    'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100/80',
                  countCls: 'bg-emerald-100 text-emerald-900',
                },
                {
                  key: 'RESTOCKED',
                  label: 'Restocked',
                  dot: 'bg-sky-500',
                  activeCls: 'bg-sky-700 text-white border-sky-700 shadow-xs',
                  idleCls: 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100/80',
                  countCls: 'bg-sky-100 text-sky-900',
                },
                {
                  key: 'OUT_OF_STOCK',
                  label: 'Out of Stock',
                  dot: 'bg-rose-500',
                  activeCls: 'bg-rose-700 text-white border-rose-700 shadow-xs',
                  idleCls: 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100/80',
                  countCls: 'bg-rose-100 text-rose-900',
                },
              ] as const
            ).map((tag) => {
              const active = appliedFilters.stock === tag.key;
              return (
                <button
                  key={tag.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    writeFiltersToUrl({
                      ...appliedFilters,
                      stock: active ? 'ALL' : tag.key,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] ${
                    active ? tag.activeCls : tag.idleCls
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${active ? 'bg-white' : tag.dot}`}
                    aria-hidden="true"
                  />
                  <span>{tag.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold leading-none tabular-nums ${
                      active ? 'bg-white/20 text-white' : tag.countCls
                    }`}
                  >
                    {stockCounts[tag.key]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Applied Filter Summary Chips */}
          {activeFilterChips.length > 0 && (
            <div
              id="active-filters-strip"
              className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-stonewarm/60"
            >
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.remove}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sand text-[#431067] border border-[#431067]/20 text-[11px] font-semibold hover:bg-stonewarm/70 transition-colors cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <i className="fa-solid fa-xmark text-[10px]" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={resetAllFilters}
                className="ml-1 text-[11px] font-semibold text-stone-600 hover:text-[#431067] underline underline-offset-2 cursor-pointer"
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        {/* Product Grid */}
        {isBusy ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 xl:gap-5">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="rounded-2xl bg-white border border-stonewarm overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/5] bg-sand" />
                <div className="p-3.5 space-y-2">
                  <div className="h-3 w-1/2 rounded bg-sand" />
                  <div className="h-4 w-4/5 rounded bg-sand" />
                  <div className="h-4 w-1/3 rounded bg-sand" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="text-center py-16 px-4 bg-white border border-stonewarm rounded-xl">
            <div className="w-12 h-12 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-4">
              <i className="fa-solid fa-vest-patches text-lg" aria-hidden="true" />
            </div>
            <h2 className="font-display text-xl font-semibold text-stone-900">
              No matching products
            </h2>
            <p className="mt-1.5 text-sm text-stone-600 max-w-md mx-auto">
              Try resetting your sidebar filters or searching a different title, fabric, or SKU code.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {(activeFilterCount > 0 || searchInput) && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
              <Link
                to="/category"
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors"
              >
                Browse All Categories
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 xl:gap-5">
              {filteredProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  isRestocked={isProductRestocked(product)}
                />
              ))}
            </div>

            {serverHasMore && (
              <div className="mt-8 text-center">
                <button
                  type="button"
                  disabled={serverLoading}
                  onClick={() => void handleLoadMore()}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#431067] hover:bg-[#2F094B] text-white text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {serverLoading ? 'Loading...' : 'Load More Pieces'}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* Slide-Over Left Filter Sidebar Drawer */}
      <FilterDrawer
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        title={meta.drawerTitle}
        typeLabel={meta.typeLabel}
        categoryLabel={meta.categoryLabel}
        isOfferZonePage={mode === 'offer-zone'}
        appliedFilters={appliedFilters}
        categories={categories}
        hiddenCategories={hiddenCategories}
        sourceProducts={baseProducts}
        countMatches={countMatches}
        onApply={(next) => writeFiltersToUrl(next)}
      />
    </div>
  );
};
