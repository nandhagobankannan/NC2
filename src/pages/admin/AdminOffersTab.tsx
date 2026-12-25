import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../../context/ToastContext';
import {
  adminApiRequest,
  formatInrPlain,
  hasAdminPerm,
} from './adminApi';
import type {
  AdminConsoleSession,
  AdminProductSummary,
} from './adminTypes';

interface AdminOffersTabProps {
  session: AdminConsoleSession;
  products: AdminProductSummary[];
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
}

type OfferFilterMode = 'all' | 'live' | 'not_in_offer' | 'discounted';

interface ProductDraft {
  offerZone: boolean;
  discountPrice: string;
  discountPercent: string;
}

function getEffectiveMrp(product: AdminProductSummary): number {
  const mrp = Number(product.mrp) || 0;
  if (mrp > 0) return mrp;
  return Number(product.price) || 0;
}

function getInitialDraft(product: AdminProductSummary): ProductDraft {
  const mrp = getEffectiveMrp(product);
  const discPrice =
    product.discount_price !== null && product.discount_price !== undefined && Number(product.discount_price) > 0
      ? Number(product.discount_price)
      : null;
  let discPct =
    product.discount_percent !== null && product.discount_percent !== undefined && Number(product.discount_percent) > 0
      ? Number(product.discount_percent)
      : null;
  if (discPct === null && discPrice !== null && mrp > discPrice) {
    discPct = Math.round(((mrp - discPrice) / mrp) * 100);
  }
  return {
    offerZone: Boolean(product.offer_zone),
    discountPrice: discPrice !== null ? String(Math.round(discPrice)) : '',
    discountPercent: discPct !== null ? String(Math.round(discPct)) : '',
  };
}

export const AdminOffersTab: React.FC<AdminOffersTabProps> = ({
  session,
  products,
  onRefresh,
  onUnauthorized,
}) => {
  const { showToast } = useToast();
  const canWrite = hasAdminPerm(session, 'offers', 'write');

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'saree' | 'blouse'>('all');
  const [offerFilter, setOfferFilter] = useState<OfferFilterMode>('all');
  const [drafts, setDrafts] = useState<Record<string, ProductDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const getDraft = (product: AdminProductSummary): ProductDraft =>
    drafts[product.id] ?? getInitialDraft(product);

  const updateDraft = (product: AdminProductSummary, next: Partial<ProductDraft>) => {
    const base = getDraft(product);
    setDrafts((prev) => ({
      ...prev,
      [product.id]: { ...base, ...next },
    }));
  };

  const handlePriceChange = (product: AdminProductSummary, raw: string) => {
    const mrp = getEffectiveMrp(product);
    const num = Number(raw);
    if (!raw.trim() || !Number.isFinite(num) || num <= 0) {
      updateDraft(product, { discountPrice: raw, discountPercent: '' });
      return;
    }
    if (mrp > 0 && num < mrp) {
      const pct = Math.round(((mrp - num) / mrp) * 100);
      updateDraft(product, { discountPrice: raw, discountPercent: String(pct) });
    } else {
      updateDraft(product, { discountPrice: raw, discountPercent: '0' });
    }
  };

  const handlePercentChange = (product: AdminProductSummary, raw: string) => {
    const mrp = getEffectiveMrp(product);
    const pct = Number(raw);
    if (!raw.trim() || !Number.isFinite(pct) || pct <= 0) {
      updateDraft(product, { discountPercent: raw, discountPrice: '' });
      return;
    }
    const clampedPct = Math.min(95, Math.max(0, pct));
    if (mrp > 0) {
      const computedPrice = Math.max(1, Math.round(mrp * (1 - clampedPct / 100)));
      updateDraft(product, {
        discountPercent: raw,
        discountPrice: String(computedPrice),
      });
    } else {
      updateDraft(product, { discountPercent: raw });
    }
  };

  const isDirty = (product: AdminProductSummary): boolean => {
    if (!drafts[product.id]) return false;
    const initial = getInitialDraft(product);
    const curr = drafts[product.id];
    return (
      curr.offerZone !== initial.offerZone ||
      curr.discountPrice.trim() !== initial.discountPrice.trim() ||
      curr.discountPercent.trim() !== initial.discountPercent.trim()
    );
  };

  // Staff with offers.write (without inventory.write) may ONLY send offer_zone, discount_price, discount_percent
  const saveProductOffer = async (
    product: AdminProductSummary,
    override?: { offerZone?: boolean; discountPrice?: number | null; discountPercent?: number | null }
  ) => {
    if (!canWrite) return;
    const mrp = getEffectiveMrp(product);
    const draft = getDraft(product);

    const nextOfferZone = override?.offerZone !== undefined ? override.offerZone : draft.offerZone;
    const parsedPrice =
      override?.discountPrice !== undefined
        ? override.discountPrice
        : draft.discountPrice.trim()
          ? Math.round(Number(draft.discountPrice))
          : null;
    const parsedPct =
      override?.discountPercent !== undefined
        ? override.discountPercent
        : draft.discountPercent.trim()
          ? Math.round(Number(draft.discountPercent))
          : null;

    if (parsedPrice !== null && (!Number.isFinite(parsedPrice) || parsedPrice <= 0)) {
      showToast('Discount price must be a positive amount.', 'error');
      return;
    }
    if (parsedPrice !== null && mrp > 0 && parsedPrice >= mrp) {
      showToast(`Discount price must be below MRP (₹${formatInrPlain(mrp)}).`, 'error');
      return;
    }
    if (parsedPct !== null && (!Number.isFinite(parsedPct) || parsedPct < 0 || parsedPct > 95)) {
      showToast('Discount percent must be between 0% and 95%.', 'error');
      return;
    }

    setSavingId(product.id);
    try {
      await adminApiRequest(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: {
          offer_zone: Boolean(nextOfferZone),
          discount_price: parsedPrice,
          discount_percent: parsedPrice !== null ? parsedPct : null,
        },
      });
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      await onRefresh();
      showToast(`Updated offer settings for ${product.sku}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update offer.', 'error');
    } finally {
      setSavingId(null);
    }
  };

  const clearProductOffer = async (product: AdminProductSummary) => {
    await saveProductOffer(product, {
      offerZone: false,
      discountPrice: null,
      discountPercent: null,
    });
  };

  const saveAllDirty = async () => {
    const dirtyProducts = products.filter((p) => isDirty(p));
    if (dirtyProducts.length === 0) return;
    setBulkBusy(true);
    let okCount = 0;
    let failCount = 0;
    for (const p of dirtyProducts) {
      const mrp = getEffectiveMrp(p);
      const draft = getDraft(p);
      const parsedPrice = draft.discountPrice.trim() ? Math.round(Number(draft.discountPrice)) : null;
      const parsedPct = draft.discountPercent.trim() ? Math.round(Number(draft.discountPercent)) : null;
      if (parsedPrice !== null && (parsedPrice <= 0 || (mrp > 0 && parsedPrice >= mrp))) {
        failCount += 1;
        continue;
      }
      try {
        await adminApiRequest(`/api/admin/products/${encodeURIComponent(p.id)}`, {
          method: 'PATCH',
          roleHint: session.role,
          onUnauthorized,
          body: {
            offer_zone: Boolean(draft.offerZone),
            discount_price: parsedPrice,
            discount_percent: parsedPrice !== null ? parsedPct : null,
          },
        });
        okCount += 1;
      } catch {
        failCount += 1;
      }
    }
    setDrafts({});
    await onRefresh();
    setBulkBusy(false);
    if (failCount === 0) {
      showToast(`Saved ${okCount} offer update${okCount === 1 ? '' : 's'}.`, 'success');
    } else {
      showToast(`Saved ${okCount}, skipped/failed ${failCount} (check price < MRP).`, 'error');
    }
  };

  const kpis = useMemo(() => {
    const liveOffers = products.filter((p) => Boolean(p.offer_zone));
    let totalSavings = 0;
    let pctSum = 0;
    let pctCount = 0;
    let maxPct = 0;
    liveOffers.forEach((p) => {
      const mrp = getEffectiveMrp(p);
      const dp = Number(p.discount_price) || 0;
      if (dp > 0 && mrp > dp) {
        totalSavings += mrp - dp;
        const pct = Math.round(((mrp - dp) / mrp) * 100);
        pctSum += pct;
        pctCount += 1;
        if (pct > maxPct) maxPct = pct;
      } else if (Number(p.discount_percent) > 0) {
        const pct = Math.round(Number(p.discount_percent));
        pctSum += pct;
        pctCount += 1;
        if (pct > maxPct) maxPct = pct;
      }
    });
    return {
      liveCount: liveOffers.length,
      discountedCount: products.filter(
        (p) => (Number(p.discount_price) > 0 && Number(p.discount_price) < getEffectiveMrp(p)) || Number(p.discount_percent) > 0
      ).length,
      avgPct: pctCount > 0 ? Math.round(pctSum / pctCount) : 0,
      maxPct,
      totalSavings: Math.round(totalSavings),
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      const hasDiscount =
        (Number(p.discount_price) > 0 && Number(p.discount_price) < getEffectiveMrp(p)) ||
        Number(p.discount_percent) > 0;
      if (offerFilter === 'live' && !p.offer_zone) return false;
      if (offerFilter === 'not_in_offer' && p.offer_zone) return false;
      if (offerFilter === 'discounted' && !hasDiscount) return false;
      if (q) {
        const hay = `${p.sku} ${p.title} ${p.subcategory} ${p.fabric || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, categoryFilter, offerFilter, search]);

  const dirtyCount = useMemo(
    () => products.filter((p) => isDirty(p)).length,
    [products, drafts]
  );

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Merchandising &amp; Markdowns
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Offer Zone Manager
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Control which sarees and blouses appear in the storefront Offer Zone and adjust discount prices or percentages cleanly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/offer-zone"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors"
            >
              <i className="fa-solid fa-arrow-up-right-from-square text-[11px]" aria-hidden="true" />
              <span>View Storefront Offer Zone</span>
            </Link>
            {canWrite && dirtyCount > 0 && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void saveAllDirty()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                <i className={`fa-solid ${bulkBusy ? 'fa-spinner fa-spin' : 'fa-floppy-disk'} text-[11px]`} aria-hidden="true" />
                <span>Save All ({dirtyCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-[11px] font-medium text-stone-500">Live in Offer Zone</p>
            <p className="mt-1 text-2xl font-bold text-[#431067] tabular-nums">{kpis.liveCount}</p>
            <p className="mt-0.5 text-[11px] text-stone-500">Active promotional items</p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-[11px] font-medium text-stone-500">Average Discount</p>
            <p className="mt-1 text-2xl font-bold text-[#B8863B] tabular-nums">{kpis.avgPct}%</p>
            <p className="mt-0.5 text-[11px] text-stone-500">Across Offer Zone products</p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-[11px] font-medium text-stone-500">Max Markdown</p>
            <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">{kpis.maxPct}%</p>
            <p className="mt-0.5 text-[11px] text-stone-500">Highest active percent off</p>
          </div>
          <div className="bg-ivory border border-stonewarm rounded-xl p-4">
            <p className="text-[11px] font-medium text-stone-500">Catalog Savings</p>
            <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums">
              ₹{formatInrPlain(kpis.totalSavings)}
            </p>
            <p className="mt-0.5 text-[11px] text-stone-500">Combined markdown off MRP</p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-stonewarm/70">
          <div className="relative flex-1 max-w-md">
            <i
              className="fa-solid fa-magnifying-glass text-stone-400 text-xs absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, title, subcategory, fabric…"
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | 'saree' | 'blouse')}
              aria-label="Filter by product category"
              className="px-3 py-2 text-xs bg-ivory border border-stonewarm rounded-lg text-stone-800 focus:outline-none focus:ring-2 focus:ring-[#431067]/30"
            >
              <option value="all">All Categories</option>
              <option value="saree">Sarees</option>
              <option value="blouse">Blouses</option>
            </select>
            {(
              [
                { key: 'all', label: 'All Items' },
                { key: 'live', label: `In Offer Zone (${kpis.liveCount})` },
                { key: 'discounted', label: `Discounted (${kpis.discountedCount})` },
                { key: 'not_in_offer', label: 'Not Featured' },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setOfferFilter(f.key)}
                className={`px-3 py-1.5 text-xs rounded-lg transition-colors cursor-pointer ${
                  offerFilter === f.key
                    ? 'font-semibold bg-[#431067] text-white shadow-sm'
                    : 'font-medium bg-ivory text-stone-700 border border-stonewarm hover:border-[#431067]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {!canWrite && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900">
            <i className="fa-solid fa-lock mr-1.5" aria-hidden="true" />
            Read-only access: your account can view Offer Zone pricing but cannot save changes.
          </div>
        )}
      </section>

      {/* Product Offer Table */}
      <section className="bg-white border border-stonewarm rounded-2xl shadow-sm overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <i className="fa-solid fa-tags text-2xl text-stone-300" aria-hidden="true" />
            <p className="font-display text-lg font-semibold text-stone-800">No Matching Products</p>
            <p className="text-xs text-stone-500">Adjust your search or filter to manage offers.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-sand/60 border-b border-stonewarm text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-3">Stock</th>
                  <th className="py-3 px-3 text-right">MRP</th>
                  <th className="py-3 px-3">Offer Price (₹)</th>
                  <th className="py-3 px-3">Off (%)</th>
                  <th className="py-3 px-3 text-center">Offer Zone</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stonewarm/70 text-xs">
                {filteredProducts.map((product) => {
                  const mrp = getEffectiveMrp(product);
                  const draft = getDraft(product);
                  const dirty = isDirty(product);
                  const busy = savingId === product.id;
                  const img = product.image_url || product.images?.[0] || '';
                  const savedSavings =
                    draft.discountPrice.trim() && Number(draft.discountPrice) > 0 && mrp > Number(draft.discountPrice)
                      ? Math.round(mrp - Number(draft.discountPrice))
                      : 0;

                  return (
                    <tr
                      key={product.id}
                      className={`transition-colors ${
                        dirty ? 'bg-amber-50/40' : draft.offerZone ? 'bg-[#431067]/[0.02]' : 'hover:bg-ivory/70'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {img ? (
                            <img
                              src={img}
                              alt={product.title}
                              className="w-11 h-14 rounded-lg object-cover border border-stonewarm shrink-0 bg-sand"
                              loading="lazy"
                            />
                          ) : (
                            <div className="w-11 h-14 rounded-lg border border-stonewarm bg-sand flex items-center justify-center shrink-0 text-stone-400">
                              <i className="fa-regular fa-image" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-mono text-[10px] font-semibold text-[#431067]">
                              {product.sku}
                            </p>
                            <p className="font-medium text-stone-900 truncate max-w-[240px]">
                              {product.title}
                            </p>
                            <p className="text-[11px] text-stone-500 capitalize">
                              {product.category} · {product.subcategory}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums border ${
                            product.out_of_stock || product.stock_quantity <= 0
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : product.stock_quantity <= 2
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {product.out_of_stock || product.stock_quantity <= 0
                            ? 'OOS'
                            : `${product.stock_quantity} left`}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-stone-900 tabular-nums whitespace-nowrap">
                        ₹{formatInrPlain(mrp)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="space-y-0.5">
                          <input
                            type="number"
                            min={1}
                            disabled={!canWrite || busy}
                            value={draft.discountPrice}
                            onChange={(e) => handlePriceChange(product, e.target.value)}
                            placeholder="None"
                            className="w-28 px-2.5 py-1.5 text-xs bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/30 disabled:opacity-60"
                          />
                          {savedSavings > 0 && (
                            <p className="text-[10px] text-emerald-700 font-medium tabular-nums">
                              Save ₹{formatInrPlain(savedSavings)}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="number"
                          min={0}
                          max={95}
                          disabled={!canWrite || busy}
                          value={draft.discountPercent}
                          onChange={(e) => handlePercentChange(product, e.target.value)}
                          placeholder="0%"
                          className="w-20 px-2.5 py-1.5 text-xs bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/30 disabled:opacity-60"
                        />
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          disabled={!canWrite || busy}
                          aria-pressed={draft.offerZone}
                          onClick={() => updateDraft(product, { offerZone: !draft.offerZone })}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                            draft.offerZone
                              ? 'bg-[#431067] text-white border-[#431067]'
                              : 'bg-ivory text-stone-600 border-stonewarm hover:border-[#431067]'
                          }`}
                        >
                          <i
                            className={`fa-solid ${draft.offerZone ? 'fa-check' : 'fa-plus'} text-[10px]`}
                            aria-hidden="true"
                          />
                          <span>{draft.offerZone ? 'Featured' : 'Add'}</span>
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                disabled={busy || !dirty}
                                onClick={() => void saveProductOffer(product)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                              >
                                {busy ? (
                                  <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" />
                                ) : (
                                  <span>Save</span>
                                )}
                              </button>
                              {(product.offer_zone || product.discount_price) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void clearProductOffer(product)}
                                  title="Clear offer & remove from Offer Zone"
                                  className="inline-flex items-center justify-center w-7 h-7 text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <i className="fa-solid fa-xmark text-[11px]" aria-hidden="true" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
