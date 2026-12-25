import React, { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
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
    <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-9 pb-16">
      <div className="mb-6">
        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-gold-deep">
          Watch &amp; Shop
        </span>
        <h1 className="mt-1 font-display text-3xl sm:text-4xl font-semibold text-rosewood">
          Styling Shorts
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          See how our handloom sarees drape and shop the tagged blouses and weaves featured in each reel.
        </p>
      </div>

      {loading && shorts.length === 0 ? (
        <div className="h-96 rounded-2xl bg-sand animate-pulse" />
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
          {/* Active Video Player */}
          <div className="lg:col-span-5 xl:col-span-4">
            <div className="rounded-2xl overflow-hidden bg-rosewood-dark border border-stonewarm shadow-md aspect-[9/16] max-h-[680px] mx-auto">
              {activeVideoId ? (
                <iframe
                  title={activeShort.title || 'Neydhal Styling Short'}
                  src={`https://www.youtube.com/embed/${encodeURIComponent(activeVideoId)}?rel=0&modestbranding=1`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-white/70 p-6 text-center text-sm">
                  Video preview unavailable.
                </div>
              )}
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-stone-900 line-clamp-2">
                {activeShort.title || 'Neydhal Styling Reel'}
              </h2>
              {youtubeWatchUrl && (
                <a
                  href={youtubeWatchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stonewarm bg-white hover:border-rosewood text-xs font-semibold text-rosewood"
                >
                  <i className="fa-brands fa-youtube text-rose-600" aria-hidden="true" />
                  <span>Open</span>
                </a>
              )}
            </div>
          </div>

          {/* Tagged Pieces + Other Shorts */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-8">
            <section>
              <h3 className="font-display text-2xl font-semibold text-rosewood mb-3">
                Featured In This Reel
              </h3>
              {taggedProducts.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                  {taggedProducts.map((product) => (
                    <ProductCard key={product.id} product={product} compact />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-stonewarm bg-white p-5 text-sm text-stone-600">
                  No products are tagged on this short yet.{' '}
                  <Link to="/products" className="text-rosewood font-semibold hover:underline">
                    Explore the full collection
                  </Link>
                  .
                </div>
              )}
            </section>

            {shorts.length > 1 && (
              <section>
                <h3 className="font-display text-xl font-semibold text-rosewood mb-3">
                  More Styling Shorts
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {shorts.map((short) => {
                    const vid = short.videoId || extractYoutubeVideoId(short.url);
                    const isCurrent = short.id === activeShort.id;
                    return (
                      <button
                        key={short.id}
                        type="button"
                        onClick={() => setSearchParams({ id: short.id })}
                        className={`group relative text-left rounded-xl overflow-hidden aspect-[9/16] bg-rosewood-dark border-2 transition-all cursor-pointer ${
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
                        <p className="absolute inset-x-0 bottom-0 p-2.5 text-[11px] font-semibold text-white line-clamp-2">
                          {short.title || 'Watch Reel'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
