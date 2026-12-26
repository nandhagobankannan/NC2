import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { ProductFocusModal } from '../components/ProductFocusModal';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import {
  apiFetch,
  formatInr,
  getFirstAvailableSize,
  getSizeStock,
  getUnitPricing,
  productHref,
  safeImageUrl,
} from '../lib/api';
import type { StoreProduct } from '../types/store';

interface ProductDetailApiResponse {
  supabaseConfigured: boolean;
  version: number;
  product: StoreProduct;
}

export const ProductDetailPage: React.FC = () => {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const idOrSku = (params.idOrSku || searchParams.get('id') || searchParams.get('sku') || '').trim();
  const requestedSize = (searchParams.get('size') || '').trim();
  const cameFromShorts = searchParams.get('from') === 'shorts';
  const shortIdParam = (searchParams.get('shortId') || '').trim();
  const shortsBackHref = shortIdParam ? `/short?id=${encodeURIComponent(shortIdParam)}` : '/short';

  const { visibleProducts, hiddenCategories, settings, getProductByIdOrSku } = useStore();
  const { bag, addToBag, updateBagQty, openBag, isWishlisted, toggleWishlist } = useBagWishlist();
  const { showToast } = useToast();

  const cachedProduct = getProductByIdOrSku(idOrSku);
  const [product, setProduct] = useState<StoreProduct | null>(cachedProduct || null);
  const [loading, setLoading] = useState(!cachedProduct && Boolean(idOrSku));
  const [notFound, setNotFound] = useState(false);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [selectedSize, setSelectedSize] = useState('');
  const [focusOpen, setFocusOpen] = useState(false);

  useEffect(() => {
    if (!idOrSku) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setNotFound(false);
    setActiveImgIdx(0);
    const cached = getProductByIdOrSku(idOrSku);
    const pickInitialSize = (p: StoreProduct) =>
      p.category === 'saree'
        ? 'Standard'
        : requestedSize && p.sizes.includes(requestedSize)
          ? requestedSize
          : getFirstAvailableSize(p);

    if (cached) {
      setProduct(cached);
      setSelectedSize(pickInitialSize(cached));
    } else {
      setLoading(true);
    }

    const fetchDetail = async () => {
      try {
        const res = await apiFetch<ProductDetailApiResponse>(
          `/api/store/products/${encodeURIComponent(idOrSku)}`
        );
        if (!cancelled && res?.product) {
          setProduct(res.product);
          setSelectedSize(pickInitialSize(res.product));
          setNotFound(false);
        }
      } catch {
        if (!cancelled && !cached) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchDetail();
    return () => {
      cancelled = true;
    };
  }, [idOrSku, requestedSize, getProductByIdOrSku]);

  const gallery = useMemo(() => {
    if (!product) return [];
    const urls = [product.image_url, ...(product.images || [])]
      .map((u) => safeImageUrl(u))
      .filter(Boolean);
    return Array.from(new Set(urls));
  }, [product]);

  const hiddenCategorySet = useMemo(
    () => new Set(hiddenCategories.map((k) => k.trim().toLowerCase())),
    [hiddenCategories]
  );

  const isProductCategoryHidden = (p: StoreProduct | null | undefined): boolean => {
    if (!p) return false;
    return hiddenCategorySet.has(`${p.category}::${p.subcategory}`.toLowerCase());
  };

  const colorVariants = useMemo(() => {
    if (!product || !product.color_variants?.length) return [];
    return product.color_variants
      .map((vid) => getProductByIdOrSku(vid))
      .filter(
        (p): p is StoreProduct =>
          Boolean(
            p &&
              p.id !== product.id &&
              !p.hidden &&
              !hiddenCategorySet.has(`${p.category}::${p.subcategory}`.toLowerCase())
          )
      );
  }, [product, getProductByIdOrSku, hiddenCategorySet]);

  const relatedProducts = useMemo(() => {
    if (!product) return [];
    return visibleProducts
      .filter((p) => p.id !== product.id && p.subcategory === product.subcategory)
      .slice(0, 8);
  }, [product, visibleProducts]);

  if (loading) {
    return (
      <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
          <div className="lg:col-span-6 aspect-[4/5] rounded-2xl bg-sand" />
          <div className="lg:col-span-6 space-y-4">
            <div className="h-4 w-1/3 rounded bg-sand" />
            <div className="h-9 w-4/5 rounded bg-sand" />
            <div className="h-8 w-1/4 rounded bg-sand" />
            <div className="h-24 w-full rounded bg-sand" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !product || product.hidden || isProductCategoryHidden(product)) {
    return (
      <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="text-center py-16 px-6 bg-white border border-stonewarm rounded-2xl shadow-sm">
          <div className="w-14 h-14 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-4">
            <i className="fa-solid fa-vest-patches text-xl" aria-hidden="true" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-stone-900">Product not found</h1>
          <p className="mt-2 text-sm text-stone-600 max-w-md mx-auto">
            This item may have been updated or removed from the catalog. Explore our current collections below.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {cameFromShorts && (
              <Link
                to={shortsBackHref}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
              >
                <i className="fa-solid fa-arrow-left text-xs" aria-hidden="true" />
                Back to Shorts
              </Link>
            )}
            <Link
              to="/category"
              className={
                cameFromShorts
                  ? 'inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors'
                  : 'inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors'
              }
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
      </div>
    );
  }

  const isSaree = product.category === 'saree';
  const activeSize = isSaree ? 'Standard' : selectedSize || getFirstAvailableSize(product);
  const pricing = getUnitPricing(product, activeSize);
  const isProductOutOfStock = Boolean(product.out_of_stock) || product.stock_quantity <= 0;
  const selectedSizeQty = isProductOutOfStock ? 0 : getSizeStock(product, activeSize);
  const isSelectedSizeOut = isProductOutOfStock || selectedSizeQty <= 0;
  const wishlisted = isWishlisted(product.id);
  const activeImg = gallery[activeImgIdx] || gallery[0] || '';
  const inBagQty = bag.find((i) => i.productId === product.id && i.size === activeSize)?.quantity || 0;

  const sareeLengthVal = product.saree_length || (product.with_blouse === false ? '5.5m' : '6.2m');
  const withBlouse = product.with_blouse !== false;
  const sareeBlouseText = withBlouse ? 'With Blouse' : 'Without Blouse';
  const availabilityBreakdown = isSaree
    ? `Length: ${sareeLengthVal} (${sareeBlouseText}) · ${isProductOutOfStock ? 'Out of Stock' : `In Stock (${getSizeStock(product, 'Standard')})`}`
    : product.sizes
        .map((sz) => {
          const st = isProductOutOfStock ? 0 : getSizeStock(product, sz);
          const pr = getUnitPricing(product, sz);
          return `${sz} (${st > 0 ? `In Stock (${st})` : 'Out of Stock'} · ${formatInr(pr.salePrice)})`;
        })
        .join(' · ');

  const storeWaDigits =
    String(settings.whatsappNumber || settings.socialLinks?.whatsapp || '').replace(/\D+/g, '') ||
    '919876543210';
  const claimWaMessage = `Hello Neydhal Clothing, I would like to submit a continuous unboxing video for a damage claim.\n\nProduct: ${product.title} (${product.sku})\nOrder ID: `;
  const claimWaHref = `https://wa.me/${storeWaDigits}?text=${encodeURIComponent(claimWaMessage)}`;

  const handleShare = async () => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: product.title, url });
        return;
      } catch {
        // cancelled
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Product link copied!', 'success');
    } catch {
      showToast('Could not copy link automatically.', 'error');
    }
  };

  return (
    <div>
      {/* Breadcrumb & Back Strip */}
      <section className="border-b border-stonewarm bg-sand/50">
        <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-stone-600 flex-wrap">
            <Link to="/" className="hover:text-[#431067] font-medium transition-colors">
              Home
            </Link>
            <i className="fa-solid fa-chevron-right text-[9px] text-gold" aria-hidden="true" />
            {cameFromShorts ? (
              <Link
                to={shortsBackHref}
                className="hover:text-[#431067] font-medium transition-colors"
              >
                Styling Shorts
              </Link>
            ) : (
              <>
                <Link
                  to={`/products?type=${encodeURIComponent(product.category)}`}
                  className="hover:text-[#431067] font-medium transition-colors capitalize"
                >
                  {product.category}s
                </Link>
                <i className="fa-solid fa-chevron-right text-[9px] text-gold" aria-hidden="true" />
                <Link
                  to={`/products?type=${encodeURIComponent(product.category)}&category=${encodeURIComponent(product.subcategory)}`}
                  className="hover:text-[#431067] font-medium transition-colors"
                >
                  {product.subcategory}
                </Link>
              </>
            )}
            <i className="fa-solid fa-chevron-right text-[9px] text-gold" aria-hidden="true" />
            <span className="text-[#431067] font-semibold truncate max-w-[220px] sm:max-w-md">
              {product.title}
            </span>
          </nav>

          <Link
            to={cameFromShorts ? shortsBackHref : '/search'}
            className={
              cameFromShorts
                ? 'inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] border border-[#431067] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0'
                : 'inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0'
            }
          >
            <i className="fa-solid fa-arrow-left text-[11px]" aria-hidden="true" />
            <span>{cameFromShorts ? 'Back to Shorts' : 'Back'}</span>
          </Link>
        </div>
      </section>

      <section className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8 pb-16 space-y-8 sm:space-y-10">
        {/* Main 2-Column Layout matching product.html */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 lg:gap-10 items-start">
          {/* Left Column: Gallery */}
          <div className="space-y-4 min-w-0 md:sticky md:top-[132px]">
            <div className="relative aspect-[4/5] rounded-2xl overflow-hidden bg-sand border border-stonewarm shadow-sm group">
              {activeImg ? (
                <img
                  src={activeImg}
                  alt={product.title}
                  onClick={() => setFocusOpen(true)}
                  className="w-full h-full object-cover object-center cursor-zoom-in"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-rosewood/30">
                  <i className={`fa-solid ${isSaree ? 'fa-rug' : 'fa-vest-patches'} text-4xl`} aria-hidden="true" />
                </div>
              )}

              {activeImg && (
                <button
                  type="button"
                  onClick={() => setFocusOpen(true)}
                  aria-label="Open image in focused zoom view"
                  title="Zoom image"
                  className="absolute bottom-3 right-3 h-10 px-3 rounded-full bg-stone-950/70 hover:bg-[#431067] text-white border border-white/25 backdrop-blur-sm shadow-md inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <i className="fa-solid fa-magnifying-glass-plus text-gold-soft text-xs" aria-hidden="true" />
                  <span>Zoom</span>
                </button>
              )}

              {pricing.hasDiscount && !isProductOutOfStock && (
                <span className="absolute top-3 left-3 px-2 py-0.5 bg-[#431067] text-white text-[11px] font-bold uppercase tracking-wider rounded shadow-sm border border-gold-soft/45 tabular-nums pointer-events-none">
                  {pricing.discountPercent}% OFF
                </span>
              )}
              {product.offer_zone && !isProductOutOfStock && (
                <span className="absolute bottom-3 left-3 px-2 py-0.5 bg-gold-soft text-[#2F094B] text-[11px] font-bold uppercase tracking-wider rounded shadow-sm border border-[#431067]/20 pointer-events-none">
                  Offer Zone
                </span>
              )}
              {isProductOutOfStock && (
                <div className="absolute inset-0 bg-stone-900/35 flex items-center justify-center p-3 pointer-events-none">
                  <span className="px-4 py-1.5 bg-stone-950/90 text-white text-xs font-bold uppercase tracking-[0.14em] rounded border border-white/25">
                    OUT OF STOCK
                  </span>
                </div>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1">
                {gallery.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    onClick={() => setActiveImgIdx(idx)}
                    aria-label={`View image ${idx + 1}`}
                    className={`shrink-0 w-20 aspect-[4/5] rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                      idx === activeImgIdx
                        ? 'border-[#431067] shadow-sm'
                        : 'border-stonewarm opacity-80 hover:opacity-100'
                    }`}
                  >
                    <img src={url} alt="" className="w-full h-full object-cover object-center" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Info, Variants, Size Picker, Bag Stepper, Return Policy */}
          <div className="space-y-5 min-w-0">
            <div className="space-y-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900 leading-tight">
                    {product.title}
                  </h1>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleWishlist(product, activeSize)}
                      aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                      className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                        wishlisted
                          ? 'bg-[#431067] border-[#431067] text-gold-soft'
                          : 'bg-white border-stonewarm text-stone-700 hover:border-[#431067] hover:text-[#431067]'
                      }`}
                    >
                      <i
                        className={`${wishlisted ? 'fa-solid' : 'fa-regular'} fa-heart text-sm`}
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShare()}
                      aria-label="Share product"
                      title="Share product"
                      className="w-9 h-9 rounded-full border border-stonewarm bg-white text-stone-700 hover:border-[#431067] hover:text-[#431067] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <i className="fa-solid fa-share-nodes text-sm" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Price */}
              <div className="space-y-0.5 tabular-nums">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span
                    className={`text-2xl sm:text-3xl font-bold ${
                      pricing.hasDiscount ? 'text-[#431067]' : 'text-stone-900'
                    }`}
                  >
                    {formatInr(pricing.salePrice)}
                  </span>
                  {pricing.hasDiscount && (
                    <>
                      <span className="text-base text-stone-500 line-through">
                        {formatInr(pricing.listPrice)}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-champagne text-gold-deep border border-champagne-border text-xs font-bold">
                        {pricing.discountPercent}% OFF
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs text-stone-600 font-medium">Inclusive of all taxes</p>
                <p className="pt-1.5 font-mono text-xl sm:text-2xl lg:text-[26px] font-extrabold uppercase tracking-wider text-[#431067] leading-tight">
                  {product.sku ? `SKU:${product.sku}` : ''}
                </p>
              </div>

              {/* Color Variant Switcher Strip */}
              {colorVariants.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Colourways
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[product, ...colorVariants].map((item) => {
                      const isCurrent = item.id === product.id;
                      const vSize = isSaree
                        ? 'Standard'
                        : getFirstAvailableSize(item);
                      const vPricing = getUnitPricing(item, vSize);
                      const vOut = Boolean(item.out_of_stock) || item.stock_quantity <= 0;
                      const vImg = safeImageUrl(item.image_url || item.images?.[0]);
                      const cardContent = (
                        <>
                          <div className="w-11 h-11 rounded-lg bg-[#FAF7F2] border border-stonewarm/80 overflow-hidden shrink-0 flex items-center justify-center">
                            {vImg ? (
                              <img
                                src={vImg}
                                alt={item.title}
                                className={`w-full h-full object-cover object-center ${
                                  vOut ? 'grayscale' : ''
                                }`}
                              />
                            ) : (
                              <i
                                className={`fa-solid ${isSaree ? 'fa-rug' : 'fa-vest-patches'} text-xs text-[#431067]`}
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p
                              className={`text-[11px] font-semibold truncate ${
                                isCurrent ? 'text-[#431067]' : 'text-stone-900'
                              }`}
                            >
                              {item.title}
                            </p>
                            <p
                              className={`text-[10px] tabular-nums truncate ${
                                isCurrent
                                  ? 'text-[#431067]/90 font-semibold'
                                  : vOut
                                    ? 'text-rose-700 font-medium'
                                    : 'text-stone-500'
                              }`}
                            >
                              {isCurrent
                                ? 'Viewing Now'
                                : vOut
                                  ? 'Out of Stock'
                                  : formatInr(vPricing.salePrice)}
                            </p>
                          </div>
                        </>
                      );
                      const cls = `flex items-center gap-2.5 p-1.5 pr-3 rounded-xl border transition-all text-left max-w-[230px] ${
                        isCurrent
                          ? 'border-[#431067] bg-sand/70 ring-1 ring-[#431067]/25 shadow-sm'
                          : 'border-stonewarm bg-white hover:border-[#431067]/70 hover:bg-ivory shadow-xs'
                      }`;
                      return isCurrent ? (
                        <div key={item.id} className={cls}>
                          {cardContent}
                        </div>
                      ) : (
                        <Link key={item.id} to={productHref(item)} className={cls}>
                          {cardContent}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Saree Length & Blouse OR Blouse Size Picker */}
              {isSaree ? (
                <div className="space-y-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
                    Saree Length &amp; Blouse
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg border ${
                        isProductOutOfStock
                          ? 'border-stone-200 bg-stone-100 text-stone-500'
                          : 'border-[#431067] bg-[#431067] text-white shadow-sm'
                      }`}
                    >
                      <span>Length: {sareeLengthVal}</span>
                      <span className="text-[10px] tabular-nums opacity-85">({selectedSizeQty})</span>
                    </span>
                    <span
                      className={`inline-flex items-center px-3.5 py-1.5 text-xs font-semibold rounded-lg border ${
                        isProductOutOfStock
                          ? 'border-stone-200 bg-stone-100 text-stone-500'
                          : withBlouse
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {sareeBlouseText}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-stone-700">
                      Select Blouse Size
                    </span>
                    <a
                      href="#sizing"
                      className="text-xs font-semibold text-[#431067] hover:underline underline-offset-4"
                    >
                      Size Guide
                    </a>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {product.sizes.map((sz) => {
                      const szQty = isProductOutOfStock ? 0 : getSizeStock(product, sz);
                      const isSelected = sz === activeSize && !isProductOutOfStock;
                      return (
                        <button
                          key={sz}
                          type="button"
                          disabled={isProductOutOfStock}
                          onClick={() => setSelectedSize(sz)}
                          className={
                            isProductOutOfStock
                              ? 'inline-flex items-center gap-1 px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-stone-100 text-stone-400 cursor-not-allowed whitespace-nowrap'
                              : isSelected
                                ? szQty <= 0
                                  ? 'inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold rounded-lg border border-stone-400 bg-stone-600 text-white line-through shadow-sm whitespace-nowrap cursor-pointer'
                                  : 'inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold rounded-lg border border-[#431067] bg-[#431067] text-white shadow-sm whitespace-nowrap cursor-pointer'
                                : szQty <= 0
                                  ? 'inline-flex items-center gap-1 px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-stone-100 text-stone-400 line-through hover:border-stone-400 whitespace-nowrap cursor-pointer'
                                  : 'inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold rounded-lg border border-stonewarm bg-white text-stone-800 hover:border-[#431067] hover:text-[#431067] transition-colors whitespace-nowrap cursor-pointer'
                          }
                        >
                          <span>{sz}</span>
                          <span className="text-[10px] tabular-nums opacity-85">({szQty})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Exact Purchase Module from product.html */}
              <div className="bg-white border border-stonewarm rounded-xl p-4 sm:p-5 space-y-3 shadow-sm">
                {isSelectedSizeOut ? (
                  <button
                    type="button"
                    disabled
                    className="w-full py-3 px-5 text-sm font-semibold rounded-lg bg-stone-200 text-stone-500 border border-stone-300 cursor-not-allowed"
                  >
                    {isProductOutOfStock || isSaree ? 'Out of Stock' : `Out of Stock (${activeSize})`}
                  </button>
                ) : (
                  <div
                    className={
                      inBagQty > 0
                        ? 'w-full h-11 inline-flex items-stretch rounded-lg bg-[#431067] text-white border border-[#431067] overflow-hidden shadow-xs'
                        : 'w-full h-11 inline-flex items-stretch rounded-lg bg-[#F3ECF8] text-[#431067] border border-[#431067]/25 overflow-hidden'
                    }
                  >
                    <button
                      type="button"
                      disabled={inBagQty <= 0}
                      onClick={() => updateBagQty(product.id, activeSize, inBagQty - 1)}
                      aria-label={`Decrease bag quantity for ${product.title}`}
                      className={
                        inBagQty > 0
                          ? 'w-11 shrink-0 inline-flex items-center justify-center text-xs font-bold text-white hover:bg-[#5D1B8C] border-r border-white/20 transition-colors cursor-pointer'
                          : 'w-11 shrink-0 inline-flex items-center justify-center text-xs font-bold text-[#431067]/35 border-r border-[#431067]/15 cursor-not-allowed'
                      }
                    >
                      <i className="fa-solid fa-minus text-xs" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (inBagQty > 0) openBag();
                        else addToBag(product, activeSize, 1);
                      }}
                      className={
                        inBagQty > 0
                          ? 'flex-1 min-w-0 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white hover:bg-[#5D1B8C] transition-colors whitespace-nowrap cursor-pointer'
                          : 'flex-1 min-w-0 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-[#431067] hover:bg-[#E7DBF2] transition-colors whitespace-nowrap cursor-pointer'
                      }
                    >
                      <i
                        className={`fa-solid fa-bag-shopping text-xs ${
                          inBagQty > 0 ? 'text-gold-soft' : 'text-[#431067]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{inBagQty > 0 ? `In Bag (${inBagQty})` : 'Add to Bag'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => addToBag(product, activeSize, 1)}
                      aria-label={`Increase bag quantity for ${product.title}`}
                      className={
                        inBagQty > 0
                          ? 'w-11 shrink-0 inline-flex items-center justify-center text-xs font-bold text-white hover:bg-[#5D1B8C] border-l border-white/20 transition-colors cursor-pointer'
                          : 'w-11 shrink-0 inline-flex items-center justify-center text-xs font-bold text-[#431067] hover:bg-[#E7DBF2] border-l border-[#431067]/15 transition-colors cursor-pointer'
                      }
                    >
                      <i className="fa-solid fa-plus text-xs" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Product Details & Specifications (always below Product Info & Purchase across all devices) */}
            <div className="bg-white border border-stonewarm rounded-xl p-4 sm:p-5 space-y-3 text-sm shadow-sm">
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#431067]">
                Product Details &amp; Specifications
              </h2>
              {product.description && (
                <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-line">
                  {product.description}
                </p>
              )}
              <dl className="grid grid-cols-2 gap-x-4 sm:gap-x-6 gap-y-2.5 pt-3 border-t border-stonewarm/70 text-xs">
                <div>
                  <dt className="text-stone-500">Category</dt>
                  <dd className="font-semibold text-stone-900 mt-0.5">
                    {isSaree ? 'Handloom Saree' : 'Tailored Blouse'}
                  </dd>
                </div>
                <div>
                  <dt className="text-stone-500">Collection</dt>
                  <dd className="font-semibold text-stone-900 mt-0.5">{product.subcategory}</dd>
                </div>
                <div>
                  <dt className="text-stone-500">Fabric / Weave</dt>
                  <dd className="font-semibold text-stone-900 mt-0.5">{product.fabric}</dd>
                </div>
                <div>
                  <dt className="text-stone-500">SKU Code</dt>
                  <dd className="font-mono font-semibold text-[#431067] mt-0.5">{product.sku}</dd>
                </div>
                {isSaree && (
                  <>
                    <div>
                      <dt className="text-stone-500">Saree Length</dt>
                      <dd className="font-semibold text-stone-900 mt-0.5">{sareeLengthVal}</dd>
                    </div>
                    <div>
                      <dt className="text-stone-500">Blouse Option</dt>
                      <dd
                        className={`font-semibold mt-0.5 ${
                          withBlouse ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {sareeBlouseText}
                      </dd>
                    </div>
                  </>
                )}
                <div className="col-span-2 pt-1">
                  <dt className="text-stone-500">Availability</dt>
                  <dd className="font-medium text-stone-800 mt-0.5 leading-relaxed">
                    {availabilityBreakdown}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Return Policy Card (Exact copy from product.html) */}
            <div className="bg-sand/60 border border-stonewarm rounded-xl p-4 sm:p-5 space-y-3 text-sm shadow-sm">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#431067] inline-flex items-center gap-2">
                    <i className="fa-solid fa-rotate-left text-xs" aria-hidden="true" />
                    <span>Return Policy</span>
                  </h2>
                  <span className="text-[11px] font-semibold text-[#431067] bg-white border border-stonewarm rounded-md px-2.5 py-0.5 whitespace-nowrap">
                    24-Hour Damage Claim
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-stone-700 leading-relaxed">
                  Returns are accepted strictly in the event of product damage. To claim a replacement or refund, a continuous unboxing video (showing the unopened sealed parcel and the product defect) must be recorded and sent along with your Order ID to our WhatsApp support number within 24 hours of receiving your delivery.
                </p>
              </div>
              <div className="pt-1 flex flex-wrap items-center gap-3">
                <a
                  href={claimWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white hover:bg-ivory text-[#431067] border border-[#431067]/25 shadow-sm transition-colors text-center"
                >
                  <i className="fa-brands fa-whatsapp text-sm text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>Share Unboxing Video on Store WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Blouse Size Guide Section (Blouses Only — exact table from product.html) */}
        {!isSaree && (
          <section id="sizing">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start bg-sand/40 border border-stonewarm rounded-2xl p-5 sm:p-8">
              <div className="lg:col-span-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#431067] mb-1.5">
                  Measurement Reference
                </p>
                <h2 className="font-display text-2xl font-semibold text-stone-900">
                  Blouse Size Guide
                </h2>
                <p className="mt-2.5 text-sm text-stone-600 leading-relaxed">
                  For blouses, measure snugly around the fullest part of your bust. Every piece carries 2 inches of releasable side seam margin.
                </p>
              </div>

              <div className="lg:col-span-8 bg-white border border-stonewarm rounded-xl overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-stonewarm bg-ivory text-xs uppercase tracking-wider text-stone-600">
                        <th className="py-3 px-4 font-semibold">Blouse Size</th>
                        <th className="py-3 px-4 font-semibold">Bust (in)</th>
                        <th className="py-3 px-4 font-semibold">Underbust Waist (in)</th>
                        <th className="py-3 px-4 font-semibold">Blouse Length (in)</th>
                        <th className="py-3 px-4 font-semibold">Sleeve Length (in)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stonewarm/70 tabular-nums text-stone-700">
                      {[
                        ['S (34)', '34.0"', '28.0"', '14.0"', '9.5"'],
                        ['M (36)', '36.0"', '30.0"', '14.5"', '10.0"'],
                        ['L (38)', '38.0"', '32.0"', '15.0"', '10.5"'],
                        ['XL (40)', '40.0"', '34.0"', '15.5"', '11.0"'],
                        ['XXL (42)', '42.0"', '36.0"', '16.0"', '11.0"'],
                      ].map(([sz, bust, waist, len, sleeve]) => (
                        <tr key={sz}>
                          <td className="py-3 px-4 font-semibold text-[#431067]">{sz}</td>
                          <td className="py-3 px-4">{bust}</td>
                          <td className="py-3 px-4">{waist}</td>
                          <td className="py-3 px-4">{len}</td>
                          <td className="py-3 px-4">{sleeve}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Same Pattern · Different Colours Section */}
        {colorVariants.length > 0 && (
          <section className="space-y-5 pt-6 border-t border-stonewarm">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]">
                Same Pattern · Different Colours
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-semibold text-stone-900 mt-0.5">
                Other Colourways
              </h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 xl:gap-5">
              {colorVariants.map((variant) => (
                <ProductCard key={variant.id} product={variant} />
              ))}
            </div>
          </section>
        )}

        {/* Related Items */}
        {relatedProducts.length > 0 && (
          <section className="space-y-5 pt-6 border-t border-stonewarm">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]">
                  More from this Collection
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-semibold text-stone-900 mt-0.5">
                  Similar Pieces
                </h2>
              </div>
              <Link
                to={`/products?type=${encodeURIComponent(product.category)}&category=${encodeURIComponent(product.subcategory)}`}
                className="text-xs font-semibold text-[#431067] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                View Category →
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 md:gap-4 xl:gap-5">
              {relatedProducts.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        )}
      </section>

      <ProductFocusModal
        open={focusOpen}
        images={gallery}
        initialIndex={activeImgIdx}
        title={product.title}
        onClose={() => setFocusOpen(false)}
        onIndexChange={(idx) => setActiveImgIdx(idx)}
      />
    </div>
  );
};
