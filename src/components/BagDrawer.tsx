import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useStore } from '../context/StoreContext';
import {
  formatInr,
  getUnitPricing,
  productHref,
  safeImageUrl,
  savePendingCheckoutReturnUrl,
} from '../lib/api';
import { launchBagCelebrationConfetti } from '../lib/storeAnimations';

export const BagDrawer: React.FC = () => {
  const { bag, bagCount, bagSubtotal, isBagOpen, closeBag, updateBagQty, removeFromBag } =
    useBagWishlist();
  const { getProductByIdOrSku } = useStore();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isBagOpen && !wasOpenRef.current && bag.length > 0) {
      window.requestAnimationFrame(() => {
        launchBagCelebrationConfetti(panelRef.current);
      });
    }
    wasOpenRef.current = isBagOpen;
  }, [isBagOpen, bag.length]);

  useEffect(() => {
    if (!isBagOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeBag();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isBagOpen, closeBag]);

  if (!isBagOpen) return null;

  const handleCheckout = () => {
    savePendingCheckoutReturnUrl(`${window.location.pathname}${window.location.search}`);
    closeBag();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bag-drawer-title"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <div
        className="fixed inset-0 bg-stone-950/55 backdrop-blur-sm"
        onClick={closeBag}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        className="relative w-full max-w-md h-full bg-ivory border-l border-stonewarm shadow-2xl flex flex-col z-10"
      >
        <div className="px-5 py-4 bg-[#431067] text-white flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="bag-drawer-title" className="font-display text-xl font-semibold">
              Shopping Bag
            </h2>
            <p className="text-xs text-ivory/80 mt-0.5 tabular-nums">
              {bagCount} {bagCount === 1 ? 'item' : 'items'} selected
            </p>
          </div>
          <button
            type="button"
            onClick={closeBag}
            aria-label="Close Shopping Bag"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-lg" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {bag.length === 0 ? (
            <div className="text-center py-16 px-4">
              <div className="w-12 h-12 rounded-full bg-sand text-rosewood mx-auto flex items-center justify-center mb-3">
                <i className="fa-solid fa-bag-shopping text-lg" aria-hidden="true" />
              </div>
              <h3 className="font-display text-lg font-semibold text-stone-900">Your bag is empty</h3>
              <p className="mt-1 text-xs text-stone-600 max-w-xs mx-auto">
                Add sarees and blouses across sizes to place one combined order.
              </p>
              <Link
                to="/"
                onClick={closeBag}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
              >
                Back to Home
              </Link>
            </div>
          ) : (
            bag.map((item) => {
              const product = getProductByIdOrSku(item.productId);
              const imgSrc = product ? safeImageUrl(product.image_url || product.images?.[0]) : '';
              const pricing = product ? getUnitPricing(product, item.size) : null;
              return (
                <div
                  key={`${item.productId}::${item.size}`}
                  className="flex gap-3 p-3 rounded-xl bg-white border border-stonewarm shadow-xs"
                >
                  <Link
                    to={product ? productHref(product) : '/products'}
                    onClick={closeBag}
                    className="w-20 h-24 rounded-lg bg-sand overflow-hidden shrink-0"
                  >
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={product?.title || 'Bag item'}
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-rosewood/30">
                        <i className="fa-solid fa-image text-base" aria-hidden="true" />
                      </div>
                    )}
                  </Link>

                  <div className="flex-1 min-w-0 flex flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to={product ? productHref(product) : '/products'}
                        onClick={closeBag}
                        className="text-sm font-semibold text-stone-900 hover:text-rosewood line-clamp-2 leading-snug"
                      >
                        {product?.title || item.productId}
                      </Link>
                      <button
                        type="button"
                        onClick={() => removeFromBag(item.productId, item.size)}
                        aria-label="Remove item from bag"
                        className="text-stone-400 hover:text-rose-700 shrink-0 p-1 cursor-pointer"
                      >
                        <i className="fa-solid fa-trash-can text-xs" aria-hidden="true" />
                      </button>
                    </div>

                    <p className="text-[11px] text-stone-500 mt-0.5">
                      Size: <span className="font-medium text-stone-700">{item.size}</span>
                      {product?.sku ? ` • ${product.sku}` : ''}
                    </p>

                    <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center rounded-lg border border-stonewarm bg-ivory">
                        <button
                          type="button"
                          onClick={() => updateBagQty(item.productId, item.size, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="w-7 h-7 flex items-center justify-center text-rosewood hover:bg-sand rounded-l-lg cursor-pointer"
                        >
                          <i className="fa-solid fa-minus text-[10px]" aria-hidden="true" />
                        </button>
                        <span className="w-8 text-center text-xs font-semibold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateBagQty(item.productId, item.size, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="w-7 h-7 flex items-center justify-center text-rosewood hover:bg-sand rounded-r-lg cursor-pointer"
                        >
                          <i className="fa-solid fa-plus text-[10px]" aria-hidden="true" />
                        </button>
                      </div>

                      {pricing && (
                        <span className="text-sm font-bold text-rosewood tabular-nums">
                          {formatInr(pricing.salePrice * item.quantity)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {bag.length > 0 && (
          <div className="border-t border-stonewarm bg-white px-5 py-4 space-y-3 shrink-0">
            <div className="flex items-center justify-between text-sm">
              <span className="text-stone-600 font-medium">Estimated Subtotal</span>
              <span className="text-lg font-bold text-rosewood tabular-nums">
                {formatInr(bagSubtotal)}
              </span>
            </div>
            <p className="text-[11px] text-stone-500">
              Shipping, packaging, and GST breakdown are calculated on the checkout page.
            </p>
            <Link
              to="/place-order"
              onClick={handleCheckout}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#431067] hover:bg-[#2F094B] text-white text-sm font-semibold shadow-sm transition-colors"
            >
              <span>Proceed to Checkout</span>
              <i className="fa-solid fa-arrow-right text-xs text-gold-soft" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};
