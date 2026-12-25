import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { safeImageUrl } from '../lib/api';
import type { ProductCategory } from '../types/store';

export const CategoryPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { categories, categoryImages, hiddenCategories, visibleProducts } = useStore();

  const rawType = (searchParams.get('type') || '').toLowerCase();
  const activeType: 'all' | ProductCategory =
    rawType === 'saree' || rawType === 'blouse' ? rawType : 'all';

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const hiddenSet = useMemo(
    () => new Set(hiddenCategories.map((k) => k.trim().toLowerCase())),
    [hiddenCategories]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const cards = useMemo(() => {
    const types: ProductCategory[] = activeType === 'all' ? ['saree', 'blouse'] : [activeType];
    const out: Array<{ type: ProductCategory; name: string; image: string; count: number }> = [];
    types.forEach((type) => {
      (categories[type] || []).forEach((name) => {
        const key = `${type}::${name}`;
        if (hiddenSet.has(key.toLowerCase())) return;
        if (normalizedQuery && !name.toLowerCase().includes(normalizedQuery)) return;
        const matched = visibleProducts.filter((p) => p.category === type && p.subcategory === name);
        const image =
          safeImageUrl(categoryImages[key]) ||
          safeImageUrl(matched[0]?.image_url || matched[0]?.images?.[0]);
        out.push({ type, name, image, count: matched.length });
      });
    });
    return out;
  }, [activeType, categories, categoryImages, hiddenSet, visibleProducts, normalizedQuery]);

  const skuMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return visibleProducts.filter(
      (p) =>
        (activeType === 'all' || p.category === activeType) &&
        (p.sku.toLowerCase().includes(normalizedQuery) ||
          p.title.toLowerCase().includes(normalizedQuery))
    );
  }, [normalizedQuery, visibleProducts, activeType]);

  const setFilter = (type: 'all' | ProductCategory) => {
    if (type === 'all') setSearchParams({});
    else setSearchParams({ type });
  };

  return (
    <section
      id="categories-home"
      className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-3.5 sm:px-6 lg:px-8 pt-3 pb-16 sm:pt-4 sm:pb-14 flex flex-col gap-3 sm:gap-6"
    >
      {/* Heading & Type Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 lg:gap-5">
        <div className="flex items-center justify-between lg:justify-start gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="hidden sm:inline-block w-6 h-[1.5px] rounded-full bg-gold shrink-0" aria-hidden="true" />
            <h1 className="font-display text-lg sm:text-3xl lg:text-4xl font-semibold text-rosewood-dark leading-tight">
              {activeType === 'saree'
                ? 'Sarees'
                : activeType === 'blouse'
                  ? 'Blouses'
                  : 'All Categories'}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            aria-expanded={searchOpen}
            aria-label="Search categories or SKU code"
            title="Search categories or SKU"
            className="w-9 h-9 rounded-full bg-white border border-stonewarm text-[#431067] hover:bg-sand hover:border-[#431067]/40 inline-flex items-center justify-center shadow-xs transition-colors shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-magnifying-glass text-sm" aria-hidden="true" />
          </button>
        </div>

        <div
          className="inline-flex items-center p-0.5 sm:p-1 bg-sand border border-stonewarm rounded-lg shrink-0 self-start"
          role="tablist"
          aria-label="Filter categories by type"
        >
          {(
            [
              { key: 'all', mobileLabel: 'All', desktopLabel: 'All Categories' },
              { key: 'saree', mobileLabel: 'Sarees', desktopLabel: 'Sarees' },
              { key: 'blouse', mobileLabel: 'Blouses', desktopLabel: 'Blouses' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeType === tab.key}
              onClick={() => setFilter(tab.key)}
              className={`px-2.5 sm:px-3.5 py-1 sm:py-1.5 text-[11px] sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeType === tab.key
                  ? 'bg-[#431067] text-white shadow-sm'
                  : 'text-stone-700 hover:text-[#431067]'
              }`}
            >
              <span className="sm:hidden">{tab.mobileLabel}</span>
              <span className="hidden sm:inline">{tab.desktopLabel}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Collapsible Category / SKU Search Bar */}
      {searchOpen && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <i
              className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 text-xs sm:text-sm pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search category or SKU (e.g. Kanjivaram, SAR001)…"
              className="w-full pl-9 sm:pl-10 pr-9 py-2 sm:py-2.5 text-xs sm:text-sm bg-white border border-stonewarm rounded-lg text-stone-900 placeholder:text-stone-400 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-xs" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSearchOpen(false);
            }}
            aria-label="Close search bar"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg bg-white border border-stonewarm text-stone-600 hover:text-[#431067] hover:bg-sand inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Matching SKU Quick Results */}
      {skuMatches.length > 0 && (
        <div className="space-y-3 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-stonewarm">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-xl font-semibold text-[#431067]">
                Matching SKU Pieces
              </h2>
              <span className="text-xs font-medium text-stone-500 tabular-nums">
                ({skuMatches.length})
              </span>
            </div>
            <Link
              to={`/search?q=${encodeURIComponent(query.trim())}`}
              className="text-xs font-semibold text-[#431067] hover:underline underline-offset-4"
            >
              Filter SKUs on Collection Page →
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 xl:gap-5">
            {skuMatches.slice(0, 12).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}

      {/* Category Cards Grid */}
      {cards.length > 0 ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 xl:gap-5">
          {cards.map((cat) => (
            <Link
              key={`${cat.type}::${cat.name}`}
              to={`/products?type=${encodeURIComponent(cat.type)}&category=${encodeURIComponent(cat.name)}`}
              className="group flex flex-col rounded-2xl bg-white border border-stonewarm hover:border-gold/70 overflow-hidden shadow-xs hover:shadow-md transition-all"
            >
              <div className="aspect-square bg-sand overflow-hidden">
                {cat.image ? (
                  <img
                    src={cat.image}
                    alt={cat.name}
                    loading="lazy"
                    className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-rosewood/30">
                    <i className={`fa-solid ${cat.type === 'saree' ? 'fa-rug' : 'fa-vest-patches'} text-3xl`} aria-hidden="true" />
                  </div>
                )}
              </div>
              <div className="p-3 sm:p-3.5">
                <h2 className="font-display text-sm sm:text-base font-semibold text-stone-900 group-hover:text-[#431067] line-clamp-1">
                  {cat.name}
                </h2>
                <p className="mt-0.5 text-[11px] text-stone-500 capitalize tabular-nums">
                  {cat.type}
                  {cat.count > 0 ? ` · ${cat.count}` : ''}
                </p>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        normalizedQuery &&
        skuMatches.length === 0 && (
          <div className="text-center py-14 px-4 bg-white border border-stonewarm rounded-xl">
            <div className="w-12 h-12 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-4">
              <i className="fa-solid fa-magnifying-glass text-lg" aria-hidden="true" />
            </div>
            <h3 className="font-display text-xl font-semibold text-stone-900">
              No categories or SKU codes match your search
            </h3>
            <p className="mt-1.5 text-sm text-stone-600 max-w-md mx-auto">
              Try searching another category name (e.g. Kanjivaram, Banarasi) or SKU code (e.g. SAR001, BLO001).
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSearchParams({});
              }}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors cursor-pointer"
            >
              Show All Categories
            </button>
          </div>
        )
      )}
    </section>
  );
};
