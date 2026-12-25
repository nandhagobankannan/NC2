import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useBagWishlist } from '../context/BagWishlistContext';
import {
  formatInr,
  getFirstAvailableSize,
  getSizeStock,
  getUnitPricing,
  isProductRestockedRecently,
  safeImageUrl,
} from '../lib/api';
import type { StoreProduct } from '../types/store';

interface ProductCardProps {
  product: StoreProduct;
  compact?: boolean;
  isRestocked?: boolean;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product, isRestocked }) => {
  const { bag, addToBag, updateBagQty, openBag, isWishlisted, toggleWishlist } = useBagWishlist();
  const [imgError, setImgError] = useState(false);
  const [selectedSize, setSelectedSize] = useState(() => getFirstAvailableSize(product));

  const isSaree = product.category === 'saree';
  const activeSize = isSaree
    ? 'Standard'
    : product.sizes.includes(selectedSize)
      ? selectedSize
      : getFirstAvailableSize(product);

  const imgSrc = !imgError ? safeImageUrl(product.image_url || product.images?.[0]) : '';
  const pricing = getUnitPricing(product, activeSize);
  const isProductOutOfStock = Boolean(product.out_of_stock) || product.stock_quantity <= 0;
  const selectedSizeQty = isProductOutOfStock ? 0 : getSizeStock(product, activeSize);
  const isSelectedSizeOut = isProductOutOfStock || selectedSizeQty <= 0;
  const isItemRestocked =
    !isProductOutOfStock &&
    (isRestocked !== undefined ? isRestocked : isProductRestockedRecently(product));
  const wishlisted = isWishlisted(product.id);

  const inBagItem = bag.find((i) => i.productId === product.id && i.size === activeSize);
  const inBagQty = inBagItem?.quantity || 0;

  const detailUrl = `/product?id=${encodeURIComponent(product.id)}${
    !isSaree && activeSize ? `&size=${encodeURIComponent(activeSize)}` : ''
  }`;

  const sareeLength = product.saree_length || (product.with_blouse === false ? '5.5m' : '6.2m');
  const withBlouse = product.with_blouse !== false;
  const displaySizes = product.sizes.length > 0 ? product.sizes : ['M'];

  return (
    <article className="group flex flex-col bg-white rounded-xl sm:rounded-2xl border border-stonewarm overflow-hidden shadow-xs hover:shadow-md hover:border-gold/55 transition-all duration-200 h-full">
      {/* Media */}
      <div className="relative aspect-[4/5] bg-sand overflow-hidden">
        <Link to={detailUrl} className="block w-full h-full">
          {imgSrc ? (
            <img
              src={imgSrc}
              alt={product.title}
              loading="lazy"
              decoding="async"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-[#FAF7F2] text-rosewood/40 p-3 text-center gap-1">
              <i className={`fa-solid ${isSaree ? 'fa-rug' : 'fa-vest-patches'} text-2xl`} aria-hidden="true" />
              <span className="text-[11px] font-medium line-clamp-2">{product.fabric || product.title}</span>
            </div>
          )}

          {product.offer_zone && !isProductOutOfStock && (
            <span className="absolute bottom-2 left-2 sm:bottom-2.5 sm:left-2.5 px-1.5 sm:px-2 py-0.5 bg-gold-soft text-[#2F094B] text-[9px] sm:text-[10px] font-bold uppercase tracking-wider rounded shadow-sm border border-[#431067]/20">
              Offer Zone
            </span>
          )}

          {pricing.hasDiscount && !isProductOutOfStock && (
            <span className="absolute top-2 left-2 sm:top-2.5 sm:left-2.5 px-1.5 sm:px-2 py-0.5 bg-[#431067] text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-wider rounded shadow-sm border border-gold-soft/45 tabular-nums">
              {pricing.discountPercent}% OFF
            </span>
          )}

          {isItemRestocked && !isProductOutOfStock && (
            <span className="absolute bottom-2 right-2 sm:bottom-2.5 sm:right-2.5 px-1.5 sm:px-2 py-0.5 bg-sky-700 text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-wider rounded shadow-sm border border-sky-200/50">
              Restocked
            </span>
          )}

          {isProductOutOfStock && (
            <div className="absolute inset-0 bg-stone-900/35 flex items-center justify-center p-2 pointer-events-none">
              <span className="px-2 sm:px-3 py-1 bg-stone-950/90 text-white text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.14em] rounded border border-white/25">
                OUT OF STOCK
              </span>
            </div>
          )}
        </Link>

        {/* Wishlist Heart */}
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleWishlist(product, activeSize);
          }}
          aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          title={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          className={`absolute top-2 right-2 sm:top-2.5 sm:right-2.5 w-8 h-8 rounded-full flex items-center justify-center shadow-sm backdrop-blur-sm transition-colors cursor-pointer ${
            wishlisted
              ? 'bg-[#431067] text-gold-soft'
              : 'bg-white/90 text-stone-700 hover:bg-white hover:text-[#431067]'
          }`}
        >
          <i className={`${wishlisted ? 'fa-solid' : 'fa-regular'} fa-heart text-xs`} aria-hidden="true" />
        </button>
      </div>

      {/* Body */}
      <div className="p-2.5 sm:p-3.5 md:p-4 flex flex-col flex-1 justify-between gap-2 sm:gap-2.5 min-w-0">
        <div className="space-y-1.5 sm:space-y-2 min-w-0">
          <div>
            <h3 className="font-display text-xs sm:text-sm md:text-base font-semibold text-stone-900 leading-snug line-clamp-2 min-h-[2rem] sm:min-h-[2.5rem] group-hover:text-[#431067] transition-colors">
              <Link to={detailUrl} className="hover:text-[#431067] transition-colors">
                {product.title}
              </Link>
            </h3>
            <p className="mt-1 font-mono text-sm sm:text-base font-bold uppercase tracking-wide text-[#431067] truncate">
              {product.sku ? `SKU:${product.sku}` : ''}
            </p>
          </div>

          {/* Length / Size Selector */}
          <div className="pt-1.5 border-t border-stonewarm/50 space-y-1">
            <div className="flex items-center justify-between gap-1.5 text-[10px] sm:text-[11px]">
              <span className="text-stone-600 shrink-0">{isSaree ? 'Length' : 'Select Size'}</span>
              {isSelectedSizeOut ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[9px] sm:text-[10px] font-semibold whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500" aria-hidden="true" />
                  Out of Stock
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800 text-[9px] sm:text-[10px] font-semibold tabular-nums whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                  In Stock ({selectedSizeQty})
                </span>
              )}
            </div>

            <div className="flex items-center flex-wrap gap-1">
              {isSaree ? (
                <>
                  <span
                    className={
                      isProductOutOfStock
                        ? 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-medium rounded-md border border-stone-300 bg-stone-100 text-stone-600 whitespace-nowrap'
                        : 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold rounded-md border border-[#431067] bg-[#431067] text-white shadow-sm whitespace-nowrap'
                    }
                  >
                    <span>{sareeLength}</span>
                    <span className="text-[8px] sm:text-[9px] tabular-nums">({selectedSizeQty})</span>
                  </span>
                  <span
                    className={
                      isProductOutOfStock
                        ? 'inline-flex items-center px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-medium rounded-md border border-stone-300 bg-stone-100 text-stone-600 whitespace-nowrap'
                        : withBlouse
                          ? 'inline-flex items-center px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 whitespace-nowrap'
                          : 'inline-flex items-center px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold rounded-md border border-amber-200 bg-amber-50 text-amber-800 whitespace-nowrap'
                    }
                  >
                    {withBlouse ? 'With Blouse' : 'Without Blouse'}
                  </span>
                </>
              ) : (
                displaySizes.map((sz) => {
                  const szQty = isProductOutOfStock ? 0 : getSizeStock(product, sz);
                  const isSelected = sz === activeSize && !isProductOutOfStock;
                  return (
                    <button
                      key={sz}
                      type="button"
                      disabled={isProductOutOfStock}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSize(sz);
                      }}
                      className={
                        isProductOutOfStock
                          ? 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-medium rounded-md border border-stone-300 bg-stone-100 text-stone-600 cursor-not-allowed whitespace-nowrap'
                          : isSelected
                            ? szQty <= 0
                              ? 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold rounded-md border border-stone-500 bg-stone-700 text-white line-through cursor-pointer whitespace-nowrap'
                              : 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-semibold rounded-md border border-[#431067] bg-[#431067] text-white shadow-sm cursor-pointer whitespace-nowrap'
                            : szQty <= 0
                              ? 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-medium rounded-md border border-stone-300 bg-stone-100 text-stone-600 line-through cursor-pointer whitespace-nowrap'
                              : 'inline-flex items-center gap-0.5 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-medium rounded-md border border-stonewarm bg-ivory text-stone-700 hover:border-[#431067] hover:text-[#431067] cursor-pointer whitespace-nowrap'
                      }
                    >
                      <span>{sz}</span>
                      <span className="text-[8px] sm:text-[9px] tabular-nums">({szQty})</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Price & Bag Stepper */}
        <div className="pt-2 sm:pt-2.5 border-t border-stonewarm/60 space-y-2 shrink-0">
          <div className="flex flex-col">
            <div className="flex items-baseline gap-1 sm:gap-1.5 flex-wrap">
              <span
                className={`text-sm sm:text-lg font-bold tabular-nums ${
                  pricing.hasDiscount ? 'text-[#431067]' : 'text-stone-900'
                }`}
              >
                {formatInr(pricing.salePrice)}
              </span>
              {pricing.hasDiscount && (
                <span className="text-[10px] sm:text-[11px] text-stone-600 line-through tabular-nums">
                  {formatInr(pricing.listPrice)}
                </span>
              )}
            </div>
            <span className="text-[9px] sm:text-[10px] text-stone-600 font-medium leading-tight">
              Inclusive of all taxes
            </span>
          </div>

          {isSelectedSizeOut ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[34px] sm:min-h-[36px] inline-flex items-center justify-center py-1.5 sm:py-2 px-2 sm:px-3 text-[11px] sm:text-xs font-medium rounded-lg bg-stone-200 text-stone-500 border border-stone-300 cursor-not-allowed whitespace-nowrap"
            >
              Sold Out
            </button>
          ) : (
            <div
              className={
                inBagQty > 0
                  ? 'w-full min-h-[34px] sm:min-h-[36px] inline-flex items-stretch rounded-lg bg-[#431067] text-white border border-[#431067] overflow-hidden shadow-xs'
                  : 'w-full min-h-[34px] sm:min-h-[36px] inline-flex items-stretch rounded-lg bg-[#F3ECF8] text-[#431067] border border-[#431067]/25 overflow-hidden'
              }
            >
              <button
                type="button"
                disabled={inBagQty <= 0}
                onClick={(e) => {
                  e.stopPropagation();
                  if (inBagQty > 0) updateBagQty(product.id, activeSize, inBagQty - 1);
                }}
                aria-label={`Decrease bag quantity for ${product.title}`}
                className={
                  inBagQty > 0
                    ? 'w-7 sm:w-8 shrink-0 inline-flex items-center justify-center text-[11px] sm:text-xs font-bold text-white hover:bg-[#5D1B8C] active:bg-[#2F094B] border-r border-white/20 transition-colors cursor-pointer'
                    : 'w-7 sm:w-8 shrink-0 inline-flex items-center justify-center text-[11px] sm:text-xs font-bold text-[#431067]/35 border-r border-[#431067]/15 cursor-not-allowed'
                }
              >
                <i className="fa-solid fa-minus text-[9px] sm:text-[10px]" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (inBagQty > 0) openBag();
                  else addToBag(product, activeSize, 1);
                }}
                className={
                  inBagQty > 0
                    ? 'flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 text-[11px] sm:text-xs font-semibold text-white hover:bg-[#5D1B8C] active:bg-[#2F094B] transition-colors whitespace-nowrap cursor-pointer'
                    : 'flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-1.5 text-[11px] sm:text-xs font-semibold text-[#431067] hover:bg-[#E7DBF2] active:bg-[#DECDEE] transition-colors whitespace-nowrap cursor-pointer'
                }
              >
                <i
                  className={`fa-solid fa-bag-shopping text-[10px] ${
                    inBagQty > 0 ? 'text-gold-soft' : 'text-[#431067]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {inBagQty > 0 ? `In Bag (${inBagQty})` : 'Add to Bag'}
                </span>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  addToBag(product, activeSize, 1);
                }}
                aria-label={`Increase bag quantity for ${product.title}`}
                className={
                  inBagQty > 0
                    ? 'w-7 sm:w-8 shrink-0 inline-flex items-center justify-center text-[11px] sm:text-xs font-bold text-white hover:bg-[#5D1B8C] active:bg-[#2F094B] border-l border-white/20 transition-colors cursor-pointer'
                    : 'w-7 sm:w-8 shrink-0 inline-flex items-center justify-center text-[11px] sm:text-xs font-bold text-[#431067] hover:bg-[#E7DBF2] active:bg-[#DECDEE] border-l border-[#431067]/15 transition-colors cursor-pointer'
                }
              >
                <i className="fa-solid fa-plus text-[9px] sm:text-[10px]" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
