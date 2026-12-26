import React, { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { ShortReelPlayer } from '../components/ShortReelPlayer';
import { useStore } from '../context/StoreContext';
import { extractYoutubeVideoId, safeExternalUrl } from '../lib/api';

export const ShortsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { loading, shorts, visibleProducts } = useStore();

  const activeId = searchParams.get('id') || '';
  const activeShort = useMemo(
    () => shorts.find((s) => s.id === activeId) || shorts[0] || null,
    [shorts, activeId]
  );

  const taggedProducts = useMemo(() => {
    if (!activeShort || !activeShort.productIds?.length) return [];
    const byId = new Map(visibleProducts.map((p) => [p.id, p]));
    return activeShort.productIds
      .map((id) => byId.get(id))
      .filter((p): p is (typeof visibleProducts)[number] => Boolean(p));
  }, [activeShort, visibleProducts]);

  const activeVideoId = activeShort
    ? activeShort.videoId || extractYoutubeVideoId(activeShort.url)
    : '';
  const youtubeWatchUrl = activeVideoId
    ? `https://www.youtube.com/shorts/${encodeURIComponent(activeVideoId)}`
    : safeExternalUrl(activeShort?.url);

  return (
    <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-2.5 sm:px-6 lg:px-8 py-2.5 sm:py-3.5 pb-20 lg:pb-8">
      <div className="flex items-center justify-between gap-3 mb-2 sm:mb-3 shrink-0">
        <div className="min-w-0 flex items-baseline gap-2.5">
          <span className="hidden sm:inline text-[10px] font-bold uppercase tracking-[0.16em] text-gold-deep shrink-0">
            Watch &amp; Shop
          </span>
          <h1 className="font-display text-lg sm:text-2xl font-semibold text-rosewood truncate">
            Styling Shorts
          </h1>
        </div>
        <Link
          to="/products"
          className="text-[11px] sm:text-xs font-semibold text-rosewood hover:underline underline-offset-4 shrink-0"
        >
          All Products
        </Link>
      </div>

      {loading && shorts.length === 0 ? (
        <div className="h-[calc(100dvh-11rem)] min-h-[380px] rounded-2xl bg-sand animate-pulse" />
      ) : !activeShort ? (
        <div className="rounded-2xl border border-stonewarm bg-white px-6 py-14 text-center">
          <div className="w-12 h-12 rounded-full bg-sand text-rosewood mx-auto flex items-center justify-center mb-3">
            <i className="fa-brands fa-youtube text-xl" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-semibold text-rosewood">
            No styling shorts published yet
          </h2>
          <p className="mt-1 text-sm text-stone-600">
            Check back soon for draping reels, or browse the latest collection below.
          </p>
          <Link
            to="/products"
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rosewood hover:bg-rosewood-dark text-white text-xs sm:text-sm font-semibold"
          >
            Browse All Products
          </Link>
        </div>
      ) : (
        <>
          {/* Single-screen side-by-side Watch & Shop stage */}
          <div className="grid grid-cols-[minmax(160px,46%)_1fr] sm:grid-cols-[260px_1fr] md:grid-cols-[300px_1fr] lg:grid-cols-[340px_1fr] xl:grid-cols-[370px_1fr] gap-2 sm:gap-4 h-[calc(100dvh-11.5rem)] sm:h-[calc(100dvh-10.25rem)] lg:h-[calc(100dvh-9rem)] min-h-[360px] max-h-[820px] items-stretch overflow-hidden">
            {/* Left: Active Video Widget */}
            <div className="h-full min-h-0 min-w-0 flex flex-col justify-center sm:justify-start">
              <div className="relative w-full aspect-[9/16] sm:aspect-auto sm:flex-1 sm:min-h-0 max-h-full rounded-xl sm:rounded-2xl overflow-hidden bg-rosewood-dark border border-stonewarm shadow-md">
                {activeVideoId ? (
                  <ShortReelPlayer
                    videoId={activeVideoId}
                    title={activeShort.title || 'Neydhal Styling Short'}
                    watchUrl={youtubeWatchUrl}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/70 p-4 text-center text-xs sm:text-sm">
                    Video preview unavailable.
                  </div>
                )}
              </div>

              <div className="mt-1.5 sm:mt-2 w-full flex items-center justify-between gap-2 shrink-0 min-w-0">
                <h2 className="font-display text-xs sm:text-sm font-semibold text-stone-900 line-clamp-1 min-w-0">
                  {activeShort.title || 'Neydhal Styling Reel'}
                </h2>
                {youtubeWatchUrl && (
                  <a
                    href={youtubeWatchUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stonewarm bg-white hover:border-rosewood text-[10px] sm:text-xs font-semibold text-rosewood"
                  >
                    <i className="fa-brands fa-youtube text-rose-600" aria-hidden="true" />
                    <span className="hidden sm:inline">Open</span>
                  </a>
                )}
              </div>
            </div>

            {/* Right: Parallel Vertically Scrollable Products */}
            <div className="h-full min-h-0 min-w-0 flex flex-col">
              <section className="h-full min-h-0 flex flex-col rounded-xl sm:rounded-2xl border border-stonewarm/80 bg-white/70 p-1.5 sm:p-2.5 lg:p-3 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-1.5 pb-1.5 mb-1.5 sm:pb-2 sm:mb-2 border-b border-stonewarm/60 shrink-0">
                  <h3 className="font-display text-xs sm:text-base lg:text-lg font-semibold text-rosewood truncate">
                    Featured In This Reel
                  </h3>
                  {taggedProducts.length > 0 && (
                    <span className="text-[10px] sm:text-xs font-semibold text-stone-600 tabular-nums shrink-0">
                      {taggedProducts.length} {taggedProducts.length === 1 ? 'item' : 'items'}
                    </span>
                  )}
                </div>

                {taggedProducts.length > 0 ? (
                  <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y pr-0.5 sm:pr-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2 sm:gap-2.5 pb-2">
                      {taggedProducts.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          compact
                          fromShortId={activeShort.id}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 flex flex-col items-center justify-center rounded-xl border border-dashed border-stonewarm bg-ivory/70 p-4 text-center text-xs sm:text-sm text-stone-600">
                    <p>No products are tagged on this short yet.</p>
                    <Link to="/products" className="mt-2 text-rosewood font-semibold hover:underline">
                      Explore the full collection
                    </Link>
                  </div>
                )}
              </section>
            </div>
          </div>

          {shorts.length > 1 && (
            <section className="mt-6">
              <h3 className="font-display text-lg sm:text-xl font-semibold text-rosewood mb-3">
                More Styling Shorts
              </h3>
              <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                {shorts.map((short) => {
                  const vid = short.videoId || extractYoutubeVideoId(short.url);
                  const isCurrent = short.id === activeShort.id;
                  return (
                    <button
                      key={short.id}
                      type="button"
                      onClick={() => setSearchParams({ id: short.id })}
                      className={`group relative shrink-0 w-28 sm:w-36 text-left rounded-xl overflow-hidden aspect-[9/16] bg-rosewood-dark border-2 transition-all cursor-pointer ${
                        isCurrent ? 'border-gold shadow-md' : 'border-transparent hover:border-rosewood/50'
                      }`}
                    >
                      {vid && (
                        <img
                          src={`/api/store/youtube-thumb/${encodeURIComponent(vid)}`}
                          alt={short.title || 'Short thumbnail'}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                      <p className="absolute inset-x-0 bottom-0 p-2 text-[10px] sm:text-[11px] font-semibold text-white line-clamp-2">
                        {short.title || 'Watch Reel'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
