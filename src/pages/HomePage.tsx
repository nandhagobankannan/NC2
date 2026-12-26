import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';
import { FALLBACK_HERO_BANNERS, extractYoutubeVideoId, safeImageUrl } from '../lib/api';
import type { ProductCategory, StoreProduct } from '../types/store';

interface HeroSlide {
  id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  mobileImageUrl?: string;
  href: string;
  isExternal?: boolean;
}

function resolveSafeBannerHref(raw?: string): { href: string; isExternal: boolean } | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { href: trimmed, isExternal: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return { href: parsed.toString(), isExternal: true };
    }
  } catch {
    return null;
  }
  return null;
}

const ProductCarouselSection: React.FC<{
  id: string;
  headingId: string;
  title: string;
  badgeText?: string;
  viewAllTo: string;
  viewAllLabel: string;
  products: StoreProduct[];
  sectionClassName?: string;
}> = ({
  id,
  headingId,
  title,
  badgeText,
  viewAllTo,
  viewAllLabel,
  products,
  sectionClassName = 'pt-5 sm:pt-7 lg:pt-8',
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);

  if (products.length === 0) return null;

  const scrollByAmount = (dir: -1 | 1) => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={`w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 ${sectionClassName}`}
    >
      <div className="mb-3 sm:mb-4">
        <div className="w-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="hidden sm:inline-block w-6 h-[1.5px] rounded-full bg-gold shrink-0" aria-hidden="true" />
            <h2
              id={headingId}
              className="font-display text-lg sm:text-2xl font-semibold text-rosewood-dark leading-tight truncate"
            >
              {title}
            </h2>
            {badgeText && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded bg-white text-gold-deep border border-gold/50 text-[10px] font-bold uppercase tracking-wider shrink-0">
                {badgeText}
              </span>
            )}
          </div>
          <Link
            to={viewAllTo}
            className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-rosewood hover:text-rosewood-dark hover:underline underline-offset-4 decoration-gold whitespace-nowrap shrink-0"
          >
            <span>{viewAllLabel}</span>
            <i className="fa-solid fa-arrow-right text-[10px] text-gold-deep" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="relative">
        <div ref={viewportRef} className="overflow-x-auto no-scrollbar scroll-smooth pb-1">
          <div className="flex items-stretch gap-3 md:gap-4 w-max">
            {products.slice(0, 16).map((product) => (
              <div
                key={product.id}
                className="shrink-0 w-[46vw] sm:w-[220px] md:w-[240px] lg:w-[250px] xl:w-[260px]"
              >
                <ProductCard product={product} />
              </div>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => scrollByAmount(-1)}
          aria-label={`Scroll ${title} left`}
          className="absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-transparent hover:bg-black/15 active:bg-black/25 text-white border-0 shadow-none flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
        >
          <i className="fa-solid fa-chevron-left text-base sm:text-lg drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => scrollByAmount(1)}
          aria-label={`Scroll ${title} right`}
          className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-transparent hover:bg-black/15 active:bg-black/25 text-white border-0 shadow-none flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
        >
          <i className="fa-solid fa-chevron-right text-base sm:text-lg drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};

export const HomePage: React.FC = () => {
  const {
    visibleProducts,
    categories,
    categoryImages,
    hiddenCategories,
    bestSellerIds,
    banners,
    shorts,
  } = useStore();

  const catViewportRef = useRef<HTMLDivElement>(null);
  const shortsViewportRef = useRef<HTMLDivElement>(null);
  const [featuredType, setFeaturedType] = useState<'all' | ProductCategory>('all');

  const slides = useMemo<HeroSlide[]>(() => {
    if (banners.length > 0) {
      return banners.map((b) => {
        const linkedIds = Array.isArray(b.productIds)
          ? b.productIds.map((pid) => String(pid || '').trim()).filter(Boolean)
          : [];
        const customLink = resolveSafeBannerHref(b.linkUrl);
        let href = `/banner?id=${encodeURIComponent(b.id)}`;
        let isExternal = false;
        if (linkedIds.length === 1) {
          href = `/product?id=${encodeURIComponent(linkedIds[0])}`;
        } else if (linkedIds.length > 1) {
          href = `/banner?id=${encodeURIComponent(b.id)}`;
        } else if (customLink) {
          href = customLink.href;
          isExternal = customLink.isExternal;
        }
        const desktopUrl = safeImageUrl(b.imageUrl);
        const mobileUrl = safeImageUrl(b.mobileImageUrl);
        return {
          id: b.id,
          eyebrow: b.eyebrow || '',
          title: b.title || '',
          subtitle: b.subtitle || '',
          imageUrl: desktopUrl || mobileUrl || FALLBACK_HERO_BANNERS[0].imageUrl,
          mobileImageUrl: mobileUrl || undefined,
          href,
          isExternal,
        };
      });
    }
    return FALLBACK_HERO_BANNERS.map(({ ctaLabel: _unused, ...rest }) => rest);
  }, [banners]);

  const [activeSlide, setActiveSlide] = useState(0);

  useEffect(() => {
    setActiveSlide(0);
  }, [slides.length]);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const featuredCategories = useMemo(() => {
    const hiddenSet = new Set(hiddenCategories.map((c) => c.trim().toLowerCase()));
    const types: ProductCategory[] = featuredType === 'all' ? ['saree', 'blouse'] : [featuredType];
    const out: Array<{ type: ProductCategory; name: string; image: string }> = [];
    types.forEach((type) => {
      (categories[type] || []).forEach((name) => {
        const key = `${type}::${name}`;
        if (hiddenSet.has(key.toLowerCase())) return;
        const matched = visibleProducts.filter((p) => p.category === type && p.subcategory === name);
        const catImg =
          safeImageUrl(categoryImages[key]) ||
          safeImageUrl(matched[0]?.image_url || matched[0]?.images?.[0]);
        out.push({ type, name, image: catImg });
      });
    });
    return out;
  }, [categories, categoryImages, hiddenCategories, visibleProducts, featuredType]);

  const offerZoneProducts = useMemo(
    () => visibleProducts.filter((p) => p.offer_zone),
    [visibleProducts]
  );

  const newArrivals = useMemo(
    () =>
      [...visibleProducts].sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      }),
    [visibleProducts]
  );

  const bestSellers = useMemo(() => {
    if (bestSellerIds.length === 0) return [];
    const byId = new Map(visibleProducts.map((p) => [p.id, p]));
    return bestSellerIds.map((id) => byId.get(id)).filter((p): p is StoreProduct => Boolean(p));
  }, [bestSellerIds, visibleProducts]);

  const slide = slides[activeSlide] || slides[0];

  const scrollEl = (ref: React.RefObject<HTMLDivElement | null>, dir: -1 | 1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.78), behavior: 'smooth' });
  };

  return (
    <div>
      {/* SECTION 1: Editorial Hero Banner Carousel */}
      <section
        id="hero-banner-section"
        aria-roledescription="carousel"
        aria-label="Featured Storefront Banners"
        className="relative w-full max-w-full overflow-x-clip bg-transparent py-3.5 sm:py-4 md:py-5 lg:py-6"
      >
        <div className="relative w-full max-w-full mx-auto px-3 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden bg-transparent rounded-2xl sm:rounded-3xl lg:rounded-[30px] shadow-md ring-1 ring-black/5">
            {(() => {
              const bannerContent = (
                <>
                  <picture className="block w-full h-full">
                    {slide.mobileImageUrl && (
                      <source media="(max-width: 767px)" srcSet={slide.mobileImageUrl} />
                    )}
                    <img
                      src={slide.imageUrl}
                      alt={slide.title || 'Neydhal Clothing Banner'}
                      className="w-full h-full object-cover object-center pointer-events-none"
                    />
                  </picture>
                  {(slide.eyebrow || slide.title || slide.subtitle) && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 p-5 pb-10 md:px-8 md:pt-6 md:pb-11 lg:px-12 lg:pt-8 lg:pb-12 2xl:px-16 2xl:pt-10 2xl:pb-14 bg-transparent flex flex-col md:flex-row md:items-end justify-between gap-2.5 md:gap-4">
                      <div className="min-w-0 max-w-2xl drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]">
                        {slide.eyebrow && (
                          <span className="inline-block text-[10px] md:text-xs font-semibold uppercase tracking-[0.18em] text-gold-soft">
                            {slide.eyebrow}
                          </span>
                        )}
                        {slide.title && (
                          <h1 className="mt-1 font-display text-2xl md:text-3xl lg:text-4xl 2xl:text-5xl font-semibold text-white leading-tight text-balance">
                            {slide.title}
                          </h1>
                        )}
                        {slide.subtitle && (
                          <p className="mt-1.5 text-xs md:text-sm 2xl:text-base text-white/95 max-w-xl leading-relaxed line-clamp-2">
                            {slide.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </>
              );
              const bannerLinkClass =
                'group relative block w-full aspect-[16/15] md:aspect-[1024/450] xl:aspect-[1920/650] 2xl:aspect-[16/5] md:max-h-[78vh] overflow-hidden bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft';
              return slide.isExternal ? (
                <a
                  href={slide.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={slide.title || 'Featured Collection'}
                  className={bannerLinkClass}
                >
                  {bannerContent}
                </a>
              ) : (
                <Link
                  to={slide.href}
                  aria-label={slide.title || 'Featured Collection'}
                  className={bannerLinkClass}
                >
                  {bannerContent}
                </Link>
              );
            })()}

            {slides.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveSlide((prev) => (prev - 1 + slides.length) % slides.length)}
                  aria-label="Previous hero banner"
                  className="flex absolute left-4 sm:left-6 md:left-10 top-1/2 -translate-y-1/2 z-10 h-8 w-8 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-white/85 hover:bg-white text-stone-900 border border-white/80 shadow-md backdrop-blur-sm transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] cursor-pointer"
                >
                  <i className="fa-solid fa-chevron-left text-xs md:text-sm" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSlide((prev) => (prev + 1) % slides.length)}
                  aria-label="Next hero banner"
                  className="flex absolute right-4 sm:right-6 md:right-10 top-1/2 -translate-y-1/2 z-10 h-8 w-8 sm:h-10 sm:w-10 items-center justify-center rounded-full bg-white/85 hover:bg-white text-stone-900 border border-white/80 shadow-md backdrop-blur-sm transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] cursor-pointer"
                >
                  <i className="fa-solid fa-chevron-right text-xs md:text-sm" aria-hidden="true" />
                </button>
                <div
                  className="absolute bottom-2.5 sm:bottom-3.5 md:bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center justify-center gap-1.5"
                  role="tablist"
                  aria-label="Banner slide indicators"
                >
                  {slides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      role="tab"
                      aria-selected={idx === activeSlide}
                      aria-label={`Banner slide ${idx + 1}`}
                      onClick={() => setActiveSlide(idx)}
                      className={`h-1.5 rounded-full shadow-sm transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer ${
                        idx === activeSlide ? 'w-6 bg-[#1B1224]' : 'w-2.5 bg-white/95 hover:bg-white'
                      }`}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      {/* SECTION 1B: Featured Categories Carousel */}
      <section
        id="featured-categories-section"
        aria-labelledby="featured-categories-heading"
        className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 lg:pt-7"
      >
        <div className="mb-3 sm:mb-4">
          <div className="w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="hidden sm:inline-block w-6 h-[1.5px] rounded-full bg-gold shrink-0" aria-hidden="true" />
              <h2
                id="featured-categories-heading"
                className="font-display text-lg sm:text-2xl font-semibold text-rosewood-dark leading-tight truncate"
              >
                Featured Categories
              </h2>
            </div>
            <Link
              to="/category"
              className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-rosewood hover:text-rosewood-dark hover:underline underline-offset-4 decoration-gold whitespace-nowrap shrink-0"
            >
              <span>All Categories</span>
              <i className="fa-solid fa-arrow-right text-[10px] text-gold-deep" aria-hidden="true" />
            </Link>
          </div>
          <div
            id="featured-category-toggle"
            role="tablist"
            aria-label="Filter Featured Categories by All, Saree, or Blouse"
            className="mt-2.5 sm:mt-3 inline-flex items-center p-1 rounded-lg bg-sand border border-stonewarm"
          >
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'saree', label: 'Saree' },
                { key: 'blouse', label: 'Blouse' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={featuredType === tab.key}
                onClick={() => setFeaturedType(tab.key)}
                className={`px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067] ${
                  featuredType === tab.key
                    ? 'bg-[#431067] text-white shadow-sm'
                    : 'text-stone-700 hover:text-[#431067]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <div ref={catViewportRef} className="overflow-x-auto no-scrollbar scroll-smooth pb-1">
            <div className="flex items-stretch gap-3 md:gap-4 w-max">
              {featuredCategories.map((cat) => (
                <Link
                  key={`${cat.type}::${cat.name}`}
                  to={`/products?type=${encodeURIComponent(cat.type)}&category=${encodeURIComponent(cat.name)}`}
                  className="group shrink-0 w-36 sm:w-44 md:w-48 rounded-2xl overflow-hidden bg-white border border-stonewarm hover:border-gold/70 shadow-xs hover:shadow-md transition-all flex flex-col"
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
                        <i className={`fa-solid ${cat.type === 'saree' ? 'fa-rug' : 'fa-vest-patches'} text-2xl`} aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <div className="p-2.5 sm:p-3 text-center">
                    <p className="font-display text-xs sm:text-sm font-semibold text-stone-900 group-hover:text-[#431067] line-clamp-1">
                      {cat.name}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => scrollEl(catViewportRef, -1)}
            aria-label="Scroll featured categories left"
            className="absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-transparent hover:bg-black/15 active:bg-black/25 text-white border-0 shadow-none flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
          >
            <i className="fa-solid fa-chevron-left text-base sm:text-lg drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => scrollEl(catViewportRef, 1)}
            aria-label="Scroll featured categories right"
            className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-transparent hover:bg-black/15 active:bg-black/25 text-white border-0 shadow-none flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
          >
            <i className="fa-solid fa-chevron-right text-base sm:text-lg drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* SECTION 2: Offer Zone Carousel */}
      <ProductCarouselSection
        id="offer-zone-section"
        headingId="offer-zone-heading"
        title="Offer Zone"
        badgeText="Special Prices"
        viewAllTo="/offer-zone"
        viewAllLabel="View All Offers"
        products={offerZoneProducts}
      />

      {/* SECTION 3: Experience Neydhal Shorts Carousel */}
      <section
        id="neydhal-shorts-section"
        aria-labelledby="neydhal-shorts-heading"
        className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-7 lg:pt-8"
      >
        <div className="mb-3 sm:mb-4">
          <div className="w-full flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="hidden sm:inline-block w-6 h-[1.5px] rounded-full bg-gold shrink-0" aria-hidden="true" />
              <h2
                id="neydhal-shorts-heading"
                className="font-display text-lg sm:text-2xl font-semibold text-rosewood-dark leading-tight truncate"
              >
                Experience Neydhal Shorts
              </h2>
            </div>
          </div>
        </div>

        {shorts.length > 0 ? (
          <div className="relative">
            <div ref={shortsViewportRef} className="overflow-x-auto no-scrollbar scroll-smooth pb-1">
              <div className="flex gap-3.5 sm:gap-5 w-max">
                {shorts.map((short) => {
                  const vid = short.videoId || extractYoutubeVideoId(short.url);
                  const thumbUrl = vid ? `/api/store/youtube-thumb/${encodeURIComponent(vid)}` : '';
                  return (
                    <Link
                      key={short.id}
                      to={`/short?id=${encodeURIComponent(short.id)}`}
                      className="group relative shrink-0 w-44 sm:w-52 aspect-[9/16] rounded-2xl overflow-hidden bg-rosewood-dark shadow-sm border border-stonewarm"
                    >
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt={short.title || 'Neydhal Short'}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                      <span className="absolute inset-0 flex items-center justify-center">
                        <span className="w-11 h-11 rounded-full bg-white/90 text-[#431067] flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                          <i className="fa-solid fa-play text-sm ml-0.5" aria-hidden="true" />
                        </span>
                      </span>
                      <div className="absolute inset-x-0 bottom-0 p-3">
                        <p className="text-xs sm:text-sm font-semibold text-white line-clamp-2 leading-snug">
                          {short.title || 'Watch Reel'}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={() => scrollEl(shortsViewportRef, -1)}
              aria-label="Scroll Neydhal Shorts left"
              className="absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-transparent hover:bg-black/15 active:bg-black/25 text-white border-0 shadow-none flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
            >
              <i className="fa-solid fa-chevron-left text-base sm:text-lg drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollEl(shortsViewportRef, 1)}
              aria-label="Scroll Neydhal Shorts right"
              className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-transparent hover:bg-black/15 active:bg-black/25 text-white border-0 shadow-none flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
            >
              <i className="fa-solid fa-chevron-right text-base sm:text-lg drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="bg-white border border-stonewarm rounded-2xl p-6 sm:p-8 text-center">
            <div className="w-12 h-12 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-3">
              <i className="fa-brands fa-youtube text-xl" aria-hidden="true" />
            </div>
            <p className="font-display text-lg font-semibold text-stone-900">
              Styling Shorts Coming Soon
            </p>
            <p className="mt-1 text-xs sm:text-sm text-stone-600 max-w-md mx-auto">
              New draping reels and featured saree showcases will appear here once published from store settings.
            </p>
          </div>
        )}
      </section>

      {/* SECTION 4: New Arrivals Carousel */}
      <ProductCarouselSection
        id="new-arrivals-section"
        headingId="new-arrivals-heading"
        title="New Arrivals"
        viewAllTo="/new-arrivals"
        viewAllLabel="View Collection"
        products={newArrivals}
      />

      {/* SECTION 5: Best Selling Products Carousel */}
      <ProductCarouselSection
        id="best-sellers-section"
        headingId="best-sellers-heading"
        title="Best Selling Products"
        viewAllTo="/best-sellers"
        viewAllLabel="Shop All"
        products={bestSellers}
        sectionClassName="pt-5 sm:pt-7 lg:pt-8 pb-10 sm:pb-12"
      />
    </div>
  );
};
