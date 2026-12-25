import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ProductCard } from '../components/ProductCard';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { getFirstAvailableSize, getSizeStock } from '../lib/api';
import type { StoreProduct, WishlistSnapshot } from '../types/store';

function snapshotToStoreProduct(snap: WishlistSnapshot): StoreProduct {
  const category = snap.category === 'blouse' ? 'blouse' : 'saree';
  const stockQty = Number.isFinite(snap.stock_quantity) ? snap.stock_quantity : 0;
  return {
    id: snap.id,
    sku: snap.sku || '',
    category,
    subcategory: snap.subcategory || '',
    title: snap.title || 'Saved Piece',
    fabric: snap.fabric || '',
    price: Number(snap.price) || 0,
    discount_price: snap.discount_price ?? null,
    discount_percent: Number(snap.discount_percent) || 0,
    stock_quantity: stockQty,
    sizes: Array.isArray(snap.sizes) && snap.sizes.length > 0 ? snap.sizes : category === 'saree' ? ['Standard'] : ['M'],
    size_stock: snap.size_stock && typeof snap.size_stock === 'object' ? snap.size_stock : {},
    size_prices: snap.size_prices && typeof snap.size_prices === 'object' ? snap.size_prices : {},
    image_url: snap.image_url || '',
    images: snap.image_url ? [snap.image_url] : [],
    color_variants: [],
    offer_zone: false,
    saree_length: '6.2m',
    with_blouse: true,
    gst_category_id: '',
    hsn_code: '',
    review_average: 0,
    review_count: 0,
    out_of_stock: Boolean(snap.out_of_stock) || stockQty <= 0,
    restocked_at: snap.restocked_at ?? null,
  };
}

export const WishlistPage: React.FC = () => {
  const { wishlist, addToBag, openBag, clearWishlist } = useBagWishlist();
  const { getProductByIdOrSku } = useStore();
  const { showToast } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    document.title = 'My Wishlist — Neydhal Clothing';
  }, []);

  const entries = useMemo(() => {
    return wishlist.map((snap) => {
      const live = getProductByIdOrSku(snap.id) || (snap.sku ? getProductByIdOrSku(snap.sku) : undefined);
      return {
        snapshot: snap,
        product: live || snapshotToStoreProduct(snap),
      };
    });
  }, [wishlist, getProductByIdOrSku]);

  const availableCount = useMemo(() => {
    return entries.filter(({ product }) => !product.out_of_stock && product.stock_quantity > 0).length;
  }, [entries]);

  const handleMoveAllAvailable = () => {
    let addedCount = 0;
    for (const { product, snapshot } of entries) {
      if (product.out_of_stock || product.stock_quantity <= 0) continue;
      const preferred =
        snapshot.preferredSize && getSizeStock(product, snapshot.preferredSize) > 0
          ? snapshot.preferredSize
          : getFirstAvailableSize(product);
      if (getSizeStock(product, preferred) > 0) {
        const added = addToBag(product, preferred, 1);
        if (added) addedCount += 1;
      }
    }
    if (addedCount > 0) {
      showToast(`Added ${addedCount} available piece${addedCount === 1 ? '' : 's'} to your bag.`, 'success');
      openBag();
    } else {
      showToast('All saved pieces are currently out of stock.', 'info');
    }
  };

  return (
    <section
      aria-labelledby="wishlist-heading"
      className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-16 flex-1"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-stonewarm mb-6 sm:mb-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#431067] mb-1">
            Neydhal Clothing · Saved Pieces
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 id="wishlist-heading" className="font-display text-2xl sm:text-4xl font-semibold text-stone-900">
              My Wishlist
            </h1>
            <span
              id="wishlist-count-pill"
              className="inline-flex items-center px-2.5 py-1 rounded-full bg-sand border border-stonewarm text-xs font-semibold text-[#431067] tabular-nums"
            >
              {entries.length} saved
            </span>
          </div>
          <p className="mt-1.5 text-xs sm:text-sm text-stone-600">
            Your saved handloom sarees &amp; tailored silk blouses sync across every storefront page.
          </p>
        </div>

        {entries.length > 0 && (
          <div id="wishlist-actions-bar" className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              id="wishlist-move-all-btn"
              type="button"
              onClick={handleMoveAllAvailable}
              disabled={availableCount === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <i className="fa-solid fa-bag-shopping text-xs text-gold-soft" aria-hidden="true" />
              <span>Add Available to Bag</span>
            </button>

            {confirmClear ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    clearWishlist();
                    setConfirmClear(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="inline-flex items-center px-2.5 py-2 text-xs font-medium text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                id="wishlist-clear-btn"
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <i className="fa-regular fa-trash-can text-xs text-rose-600" aria-hidden="true" />
                <span>Clear All</span>
              </button>
            )}
          </div>
        )}
      </div>

      {entries.length > 0 ? (
        <div
          id="wishlist-grid"
          className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 min-[2100px]:grid-cols-7 min-[2700px]:grid-cols-8 gap-3 md:gap-4 xl:gap-5"
        >
          {entries.map(({ product }) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      ) : (
        <div
          id="wishlist-empty-state"
          className="text-center py-16 px-4 bg-white border border-stonewarm rounded-2xl shadow-sm max-w-2xl mx-auto"
        >
          <div className="w-14 h-14 rounded-full bg-sand text-[#431067] mx-auto flex items-center justify-center mb-4 border border-stonewarm">
            <i className="fa-regular fa-heart text-2xl" aria-hidden="true" />
          </div>
          <h2 className="font-display text-2xl font-semibold text-stone-900">Your wishlist is empty</h2>
          <p className="mt-2 text-sm text-stone-600 max-w-md mx-auto">
            Tap the heart icon on any saree or tailored blouse card to save favourites here while you compare weaves, sizes, and prices.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors"
            >
              <i className="fa-solid fa-house text-xs text-gold-soft" aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
            <Link
              to="/category"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#431067] bg-ivory hover:bg-sand border border-stonewarm rounded-lg transition-colors"
            >
              <span>Explore Categories</span>
            </Link>
          </div>
        </div>
      )}
    </section>
  );
};
