import React from 'react';
import { NavLink } from 'react-router-dom';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useOrderTruckActive } from '../hooks/useOrderTruckActive';
import { OrderTruckStage } from './OrderTruckStage';

export const MobileBottomNav: React.FC = () => {
  const { bagCount, wishlistCount, openBag } = useBagWishlist();
  const orderTruckActive = useOrderTruckActive();

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `group min-h-[44px] min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 text-[10px] rounded-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rosewood ${
      isActive ? 'font-bold text-rosewood' : 'font-medium text-stone-600 hover:text-rosewood'
    }`;

  const pillClass = (isActive: boolean) =>
    `inline-flex items-center justify-center w-9 h-6 sm:w-10 sm:h-7 rounded-full transition-colors ${
      isActive
        ? 'bg-rosewood text-white ring-1 ring-gold-soft/75 shadow-sm'
        : 'bg-transparent text-stone-600 group-hover:bg-sand group-hover:text-rosewood'
    }`;

  return (
    <nav
      id="mobile-bottom-nav"
      aria-label="Mobile Navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-ivory-warm/95 backdrop-blur-md border-t border-gold/35 shadow-[0_-4px_20px_rgba(47,9,75,0.06)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 items-stretch max-w-xl mx-auto px-1 h-16">
        <NavLink to="/" end className={linkClass}>
          {({ isActive }) => (
            <>
              <span className={pillClass(isActive)}>
                <i className="fa-solid fa-house text-sm" aria-hidden="true" />
              </span>
              <span className="whitespace-nowrap leading-tight">Home</span>
            </>
          )}
        </NavLink>

        <NavLink to="/category" className={linkClass}>
          {({ isActive }) => (
            <>
              <span className={pillClass(isActive)}>
                <i className="fa-solid fa-table-cells-large text-sm" aria-hidden="true" />
              </span>
              <span className="whitespace-nowrap leading-tight">Category</span>
            </>
          )}
        </NavLink>

        <NavLink id="bottom-nav-wishlist-link" to="/wishlist" className={linkClass}>
          {({ isActive }) => (
            <>
              <span className={`relative ${pillClass(isActive)}`}>
                <i className="fa-solid fa-heart text-sm" aria-hidden="true" />
                {wishlistCount > 0 && (
                  <span
                    id="bottom-wishlist-count"
                    className="absolute -top-1 -right-1 min-w-[15px] h-3.5 px-1 rounded-full bg-rosewood-dark text-white ring-1 ring-gold-soft/80 text-[8px] font-bold leading-[14px] text-center tabular-nums shadow-sm"
                  >
                    {wishlistCount}
                  </span>
                )}
              </span>
              <span className="whitespace-nowrap leading-tight">Wishlist</span>
            </>
          )}
        </NavLink>

        <NavLink
          to="/my-orders"
          data-active-order={orderTruckActive ? 'true' : undefined}
          className={({ isActive }) =>
            `group min-h-[44px] min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 text-[10px] rounded-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rosewood ${
              isActive
                ? 'font-semibold text-rosewood'
                : 'font-medium text-stone-600 hover:text-rosewood'
            } ${orderTruckActive ? 'nc-order-truck-active' : ''}`
          }
        >
          {({ isActive }) => (
            <>
              <span
                className={`inline-flex items-center justify-center w-9 h-6 sm:w-10 sm:h-7 rounded-full transition-colors ${
                  isActive
                    ? 'bg-sand text-rosewood'
                    : 'bg-transparent text-stone-600 group-hover:bg-sand group-hover:text-rosewood'
                }`}
              >
                <i className="fa-solid fa-box-open text-sm" aria-hidden="true" />
                {orderTruckActive && <OrderTruckStage />}
              </span>
              <span className="whitespace-nowrap leading-tight">My Orders</span>
            </>
          )}
        </NavLink>

        <button
          id="bottom-nav-bag-btn"
          type="button"
          onClick={openBag}
          aria-label="Open Shopping Bag"
          className="group min-h-[44px] min-w-0 flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 text-[10px] font-medium text-stone-600 hover:text-rosewood rounded-lg transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rosewood cursor-pointer"
        >
          <span className="relative inline-flex items-center justify-center w-9 h-6 sm:w-10 sm:h-7 rounded-full bg-transparent text-stone-600 group-hover:bg-sand group-hover:text-rosewood transition-colors">
            <i className="fa-solid fa-bag-shopping text-sm" aria-hidden="true" />
            {bagCount > 0 && (
              <span
                id="bottom-bag-count"
                className="absolute -top-1 -right-1 min-w-[15px] h-3.5 px-1 rounded-full bg-rosewood text-white ring-1 ring-gold-soft/80 text-[8px] font-bold leading-[14px] text-center tabular-nums shadow-sm"
              >
                {bagCount}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap leading-tight">Bag</span>
        </button>
      </div>
    </nav>
  );
};
