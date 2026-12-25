import React, { useEffect, useMemo, useState } from 'react';
import type { ProductCategory, StoreCategories, StoreProduct } from '../types/store';

export type StockFilter = 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK' | 'RESTOCKED';

export interface CatalogFiltersState {
  type: 'ALL' | ProductCategory;
  subcategory: string; // 'ALL' or subcategory name
  sku: string; // 'ALL' or exact SKU
  size: string; // 'ALL' | 'S' | 'M' | 'L' | 'XL' | 'XXL'
  stock: StockFilter;
  offerOnly: boolean;
  discountOnly: boolean;
}

export const DEFAULT_BLOUSE_SIZES = ['S', 'M', 'L', 'XL', 'XXL'] as const;

interface FilterDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  typeLabel?: string;
  categoryLabel?: string;
  isOfferZonePage?: boolean;
  appliedFilters: CatalogFiltersState;
  categories: StoreCategories;
  hiddenCategories: string[];
  /** Candidate products BEFORE sidebar filters (e.g. offer-zone pool, banner pool, search query pool). */
  sourceProducts: StoreProduct[];
  /** Helper to compute exact matching count for any draft filter combination. */
  countMatches: (draft: CatalogFiltersState) => number;
  onApply: (next: CatalogFiltersState) => void;
}

export const FilterDrawer: React.FC<FilterDrawerProps> = ({
  open,
  onClose,
  title,
  typeLabel = 'Product Type',
  categoryLabel = 'Category',
  isOfferZonePage = false,
  appliedFilters,
  categories,
  hiddenCategories,
  sourceProducts,
  countMatches,
  onApply,
}) => {
  const [draft, setDraft] = useState<CatalogFiltersState>(appliedFilters);

  useEffect(() => {
    if (open) {
      setDraft(appliedFilters);
    }
  }, [open, appliedFilters]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const hiddenSet = useMemo(
    () => new Set(hiddenCategories.map((k) => k.trim().toLowerCase())),
    [hiddenCategories]
  );

  const subcategoryOptions = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      out.push(clean);
    };

    if (draft.type === 'saree' || draft.type === 'ALL') {
      (categories.saree || []).forEach((name) => {
        if (!hiddenSet.has(`saree::${name}`.toLowerCase())) add(name);
      });
    }
    if (draft.type === 'blouse' || draft.type === 'ALL') {
      (categories.blouse || []).forEach((name) => {
        if (!hiddenSet.has(`blouse::${name}`.toLowerCase())) add(name);
      });
    }
    sourceProducts.forEach((p) => {
      if (draft.type !== 'ALL' && p.category !== draft.type) return;
      if (p.subcategory) add(p.subcategory);
    });
    return out;
  }, [draft.type, categories, hiddenSet, sourceProducts]);

  const skuOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ sku: string; label: string }> = [];
    sourceProducts.forEach((p) => {
      if (draft.type !== 'ALL' && p.category !== draft.type) return;
      if (
        draft.subcategory !== 'ALL' &&
        p.subcategory.toLowerCase() !== draft.subcategory.toLowerCase()
      ) {
        return;
      }
      const sku = (p.sku || '').trim();
      if (!sku) return;
      const upper = sku.toUpperCase();
      if (seen.has(upper)) return;
      seen.add(upper);
      list.push({ sku, label: `${sku} — ${p.title}` });
    });
    list.sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }));
    return list;
  }, [draft.type, draft.subcategory, sourceProducts]);

  const sizeOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_BLOUSE_SIZES);
    sourceProducts.forEach((p) => {
      if (p.category === 'blouse') {
        (p.sizes || []).forEach((s) => {
          const clean = s.trim();
          if (clean && clean !== 'Standard') set.add(clean);
        });
      }
    });
    return Array.from(set);
  }, [sourceProducts]);

  const previewCount = useMemo(() => countMatches(draft), [countMatches, draft]);

  if (!open) return null;

  const setType = (nextType: 'ALL' | ProductCategory) => {
    setDraft((prev) => ({
      ...prev,
      type: nextType,
      subcategory: 'ALL',
      sku: 'ALL',
      size: nextType === 'saree' ? 'ALL' : prev.size,
    }));
  };

  const handleResetDraft = () => {
    setDraft({
      type: 'ALL',
      subcategory: 'ALL',
      sku: 'ALL',
      size: 'ALL',
      stock: 'ALL',
      offerOnly: false,
      discountOnly: false,
    });
  };

  const stockOptions: Array<{ key: StockFilter; label: string }> = [
    { key: 'ALL', label: 'All' },
    { key: 'IN_STOCK', label: 'In Stock' },
    { key: 'RESTOCKED', label: 'Restocked' },
    { key: 'OUT_OF_STOCK', label: 'Out of Stock' },
  ];

  const specialToggleActive = isOfferZonePage ? draft.discountOnly : draft.offerOnly;

  return (
    <div
      id="filter-drawer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="filter-drawer-title"
      className="fixed inset-0 z-50 flex justify-start"
    >
      <div
        className="fixed inset-0 bg-stone-950/55 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        id="filter-drawer-panel"
        className="relative z-10 w-full max-w-xs sm:max-w-sm h-full bg-ivory border-r border-stonewarm shadow-2xl flex flex-col"
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-[#431067] text-white flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="filter-drawer-title" className="font-display text-xl font-semibold">
              {title}
            </h2>
            <p className="text-xs text-ivory/80 mt-0.5 tabular-nums">
              Choose filters and apply
            </p>
          </div>
          <button
            id="close-filter-btn"
            type="button"
            onClick={onClose}
            aria-label="Close Filter Sidebar"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-lg" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Product / Collection Type */}
          <div className="space-y-2.5">
            <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]">
              {typeLabel}
            </span>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label={typeLabel}>
              {(
                [
                  { key: 'ALL', label: 'All Items' },
                  { key: 'saree', label: 'Sarees' },
                  { key: 'blouse', label: 'Blouses' },
                ] as const
              ).map((opt) => {
                const active = draft.type === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setType(opt.key)}
                    className={`px-3 py-2 text-xs rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'font-semibold bg-[#431067] text-white border-[#431067]'
                        : 'font-medium bg-white text-stone-700 border-stonewarm hover:border-[#431067]/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category / Switch Category Dropdown */}
          <div className="space-y-2 pt-4 border-t border-stonewarm/70">
            <label
              htmlFor="subcategory-filter-select"
              className="block text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]"
            >
              {categoryLabel}
            </label>
            <select
              id="subcategory-filter-select"
              aria-label="Filter by sub-category"
              value={draft.subcategory}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  subcategory: e.target.value || 'ALL',
                  sku: 'ALL',
                }))
              }
              className="w-full px-3 py-2.5 text-sm bg-white border border-stonewarm rounded-lg text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067] transition-colors"
            >
              <option value="ALL">All Categories</option>
              {subcategoryOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          {/* SKU Code Filter */}
          <div id="sku-filter-section" className="space-y-2 pt-4 border-t border-stonewarm/70">
            <label
              htmlFor="sku-filter-select"
              className="block text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]"
            >
              SKU Code
            </label>
            <select
              id="sku-filter-select"
              aria-label="Filter by SKU code"
              value={draft.sku}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  sku: e.target.value || 'ALL',
                }))
              }
              className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-stonewarm rounded-lg text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067] transition-colors"
            >
              <option value="ALL">All SKU Codes</option>
              {skuOptions.map((item) => (
                <option key={item.sku} value={item.sku}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          {/* Blouse Size Filter Chips (Hidden for Saree-only view) */}
          {draft.type !== 'saree' && (
            <div
              id="size-filter-group"
              className="space-y-2.5 pt-4 border-t border-stonewarm/70"
              role="group"
              aria-label="Filter by blouse size"
            >
              <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]">
                Blouse Size
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                {['ALL', ...sizeOptions].map((sz) => {
                  const active = draft.size === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, size: sz }))}
                      className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#431067] text-white border-[#431067]'
                          : 'bg-white text-stone-700 border-stonewarm hover:border-[#431067]/50'
                      }`}
                    >
                      {sz === 'ALL' ? 'All' : sz}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Availability Filter */}
          <div className="pt-4 border-t border-stonewarm/70">
            <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-[#431067] mb-2.5">
              Availability
            </span>
            <div
              className="grid grid-cols-2 gap-2"
              role="group"
              aria-label="Filter by stock availability"
            >
              {stockOptions.map((opt) => {
                const active = draft.stock === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, stock: opt.key }))}
                    className={`px-2.5 py-2 text-xs rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'font-semibold bg-[#431067] text-white border-[#431067]'
                        : 'font-medium bg-white text-stone-700 border-stonewarm hover:border-[#431067]/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Special Offers Filter */}
          <div className="pt-4 border-t border-stonewarm/70">
            <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-[#431067] mb-2.5">
              Special Offers
            </span>
            <button
              type="button"
              aria-pressed={specialToggleActive}
              onClick={() =>
                setDraft((prev) =>
                  isOfferZonePage
                    ? { ...prev, discountOnly: !prev.discountOnly }
                    : { ...prev, offerOnly: !prev.offerOnly }
                )
              }
              className={`w-full inline-flex items-center justify-between px-3 py-2.5 text-xs rounded-lg border transition-colors cursor-pointer ${
                specialToggleActive
                  ? 'font-semibold bg-[#431067] text-white border-[#431067]'
                  : 'font-medium bg-white text-stone-700 border-stonewarm hover:border-[#431067]/50'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <i
                  className={`fa-solid fa-tag ${specialToggleActive ? 'text-gold-soft' : 'text-[#B8863B]'}`}
                  aria-hidden="true"
                />
                <span>
                  {isOfferZonePage ? 'Discounted Deals Only' : 'Offer Zone Items Only'}
                </span>
              </span>
              <span
                className={`text-[11px] font-bold uppercase tracking-wider ${
                  specialToggleActive ? 'text-gold-soft' : 'text-stone-400'
                }`}
              >
                {specialToggleActive ? 'On' : 'Off'}
              </span>
            </button>
          </div>
        </div>

        {/* Drawer Footer */}
        <div className="border-t border-stonewarm bg-white p-4 sm:p-5 flex items-center gap-2.5 shrink-0">
          <button
            id="drawer-reset-filters-btn"
            type="button"
            onClick={handleResetDraft}
            className="px-4 py-2.5 text-xs font-semibold text-stone-700 bg-ivory hover:bg-sand border border-stonewarm rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Reset
          </button>
          <button
            id="apply-filters-btn"
            type="button"
            onClick={() => {
              onApply(draft);
              onClose();
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold rounded-lg bg-[#431067] hover:bg-[#2F094B] text-white shadow-sm transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] focus-visible:ring-offset-2 cursor-pointer"
          >
            <span>Apply Filters</span>
            <span id="apply-filters-count" className="text-xs font-medium text-gold-soft tabular-nums">
              ({previewCount})
            </span>
          </button>
        </div>
      </aside>
    </div>
  );
};
