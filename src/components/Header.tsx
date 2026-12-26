import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useStore } from '../context/StoreContext';
import { useOrderTruckActive } from '../hooks/useOrderTruckActive';
import { BRAND_LOGO_URL, safeGoogleAvatarUrl } from '../lib/api';
import {
  countUnreadAfterTimestamp,
  filterAfterTimestamp,
  normalizePublicNotifications,
  NOTIF_PREFS_EVENT,
  NOTIF_STORAGE_KEYS,
  readNumericPref,
} from '../lib/notifications';
import { ringHeaderBell } from '../lib/storeAnimations';
import { OrderTruckStage } from './OrderTruckStage';

interface HeaderProps {
  onOpenMenu: () => void;
  onOpenNotifications: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenMenu, onOpenNotifications }) => {
  const { bagCount, wishlistCount, openBag } = useBagWishlist();
  const { customerNotifications } = useStore();
  const { authenticated, customer } = useAuth();
  const orderTruckActive = useOrderTruckActive();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const safeAvatar = customer && !avatarFailed ? safeGoogleAvatarUrl(customer.avatarUrl) : '';
  const accountLabel = authenticated
    ? (customer?.fullName || 'Account').split(' ')[0].slice(0, 14)
    : 'Login';
  const accountHref = authenticated ? '/my-account' : '/customer-login';
  const initials = (customer?.fullName || 'N').trim().charAt(0).toUpperCase() || 'N';
  const [seenAtMs, setSeenAtMs] = useState(() => readNumericPref(NOTIF_STORAGE_KEYS.SEEN_AT));
  const [clearedAtMs, setClearedAtMs] = useState(() =>
    readNumericPref(NOTIF_STORAGE_KEYS.CLEARED_AT)
  );

  useEffect(() => {
    const syncPrefs = () => {
      setSeenAtMs(readNumericPref(NOTIF_STORAGE_KEYS.SEEN_AT));
      setClearedAtMs(readNumericPref(NOTIF_STORAGE_KEYS.CLEARED_AT));
    };
    window.addEventListener(NOTIF_PREFS_EVENT, syncPrefs);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener(NOTIF_PREFS_EVENT, syncPrefs);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

  const notifCount = countUnreadAfterTimestamp(
    filterAfterTimestamp(normalizePublicNotifications(customerNotifications), clearedAtMs),
    seenAtMs
  );
  const prevNotifCountRef = useRef(0);

  useEffect(() => {
    if (notifCount > prevNotifCountRef.current) {
      ringHeaderBell();
    }
    prevNotifCountRef.current = notifCount;
  }, [notifCount]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 underline-offset-4 decoration-gold-soft ${
      isActive ? 'text-white underline' : 'text-white/85 hover:text-white hover:underline'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-[#431067] border-b border-[#5D1B8C] shadow-md">
      <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-2.5 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Menu Button + Brand Crest */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
          <button
            id="nc-header-menu-btn"
            type="button"
            onClick={onOpenMenu}
            aria-label="Open navigation menu"
            title="Menu — All Pages"
            data-active-order={orderTruckActive ? 'true' : undefined}
            className={`inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-lg text-white bg-[#561883] hover:bg-[#67219A] border border-gold-soft/40 shadow-sm transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer ${
              orderTruckActive ? 'nc-order-truck-active' : ''
            }`}
          >
            <i className="fa-solid fa-bars text-xs sm:text-sm text-gold-soft" aria-hidden="true" />
            {orderTruckActive && <OrderTruckStage />}
          </button>

          <Link
            to="/"
            className="inline-flex items-center gap-2 sm:gap-3 font-display font-semibold tracking-tight text-white whitespace-nowrap shrink-0 p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft rounded"
          >
            <span className="relative inline-flex shrink-0">
              <img
                src={BRAND_LOGO_URL}
                alt="Neydhal Clothing logo"
                className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white p-1 object-contain shrink-0 ring-2 ring-gold-soft/85 shadow-md"
              />
              {authenticated && (
                <span
                  title="Signed in"
                  aria-label="Signed in"
                  className="absolute -bottom-0.5 -right-0.5 w-4 h-4 sm:w-[18px] sm:h-[18px] rounded-full bg-emerald-500 text-white ring-2 ring-[#431067] flex items-center justify-center shadow-sm"
                >
                  <i className="fa-solid fa-check text-[8px] sm:text-[9px]" aria-hidden="true" />
                </span>
              )}
            </span>
            <span className="whitespace-nowrap leading-tight text-lg sm:text-[26px] lg:text-[22px] xl:text-[24px] 2xl:text-[30px]">
              Neydhal Clothing
            </span>
          </Link>
        </div>

        {/* Zone 2: Desktop Nav Links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden xl:flex items-center gap-4 2xl:gap-6 text-[13px] 2xl:text-sm font-medium min-w-0"
        >
          <NavLink to="/" end className={navClass}>
            <i className="fa-solid fa-house text-gold-soft text-xs" aria-hidden="true" />
            <span>Home</span>
          </NavLink>
          <NavLink to="/category" className={navClass}>
            <i className="fa-solid fa-table-cells-large text-gold-soft text-xs" aria-hidden="true" />
            <span>Category</span>
          </NavLink>
          <NavLink to="/search" className={navClass}>
            <i className="fa-solid fa-magnifying-glass text-gold-soft text-xs" aria-hidden="true" />
            <span>Search</span>
          </NavLink>
          <NavLink id="header-wishlist-link" to="/wishlist" className={navClass}>
            <i className="fa-solid fa-heart text-gold-soft text-xs" aria-hidden="true" />
            <span>Wishlist</span>
            {wishlistCount > 0 && (
              <span
                id="header-wishlist-count"
                className="min-w-[18px] h-[18px] px-1 rounded-full bg-gold-soft text-[#2F094B] text-[10px] font-bold leading-[18px] text-center tabular-nums"
              >
                {wishlistCount}
              </span>
            )}
          </NavLink>
          <NavLink
            to="/my-orders"
            data-active-order={orderTruckActive ? 'true' : undefined}
            className={({ isActive }) =>
              `inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 underline-offset-4 decoration-gold-soft ${
                isActive ? 'text-white underline' : 'text-white/85 hover:text-white hover:underline'
              } ${orderTruckActive ? 'nc-order-truck-active' : ''}`
            }
          >
            <i className="fa-solid fa-box-open text-gold-soft text-xs" aria-hidden="true" />
            <span>My Orders</span>
            {orderTruckActive && <OrderTruckStage />}
          </NavLink>
        </nav>

        {/* Zone 3: Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            to="/search"
            aria-label="Search Products and SKU"
            title="Search Sarees, Blouses & SKUs"
            className="inline-flex xl:hidden items-center justify-center w-8 h-8 sm:w-9 sm:h-9 text-xs font-semibold text-white bg-[#561883] hover:bg-[#67219A] rounded-lg border border-gold-soft/40 shadow-sm transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft"
          >
            <i className="fa-solid fa-magnifying-glass text-gold-soft text-xs" aria-hidden="true" />
          </Link>

          <button
            id="nc-header-notif-btn"
            type="button"
            onClick={() => {
              ringHeaderBell();
              onOpenNotifications();
            }}
            aria-label="Store Updates and Alerts"
            title="New Stock, Restock & Notice Board Alerts"
            className={`relative inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 md:w-auto md:px-2.5 2xl:px-3 text-xs font-semibold text-white bg-[#561883] hover:bg-[#67219A] rounded-lg border border-gold-soft/40 shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer ${
              notifCount > 0 ? 'nc-bell-has-unread' : ''
            }`}
          >
            <span className="relative inline-flex items-center justify-center">
              <i className="fa-solid fa-bell text-gold-soft text-xs" aria-hidden="true" />
              {notifCount > 0 && (
                <span
                  id="nc-header-notif-badge"
                  className="absolute -top-2 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-gold-soft text-[#2F094B] text-[10px] font-bold leading-[16px] text-center tabular-nums shadow-sm ring-1 ring-[#431067] pointer-events-none"
                >
                  {notifCount > 99 ? '99+' : notifCount}
                </span>
              )}
            </span>
            <span className="hidden md:inline ml-2.5">Updates</span>
          </button>

          <button
            id="open-bag-btn"
            type="button"
            onClick={openBag}
            aria-label="Open My Bag"
            title="My Bag"
            className="relative hidden sm:inline-flex items-center justify-center gap-1.5 h-9 px-2.5 2xl:px-3 text-xs font-semibold text-white bg-[#561883] hover:bg-[#67219A] rounded-lg border border-gold-soft/40 shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
          >
            <i className="fa-solid fa-bag-shopping text-gold-soft text-xs" aria-hidden="true" />
            <span>My Bag</span>
            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-gold-soft text-[#2F094B] text-[10px] font-bold leading-[18px] text-center tabular-nums">
              {bagCount}
            </span>
          </button>

          <Link
            to={accountHref}
            aria-label={authenticated ? `Account (${accountLabel})` : 'Login'}
            title={authenticated ? 'My Account' : 'Login'}
            className="inline-flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-9 sm:px-2.5 2xl:px-3 text-xs font-semibold text-white bg-[#561883] hover:bg-[#67219A] rounded-lg border border-gold-soft/40 shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft"
          >
            {safeAvatar ? (
              <img
                src={safeAvatar}
                alt={customer?.fullName || 'Customer profile'}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-5 h-5 rounded-full object-cover ring-1 ring-gold-soft/80"
              />
            ) : authenticated ? (
              <span className="w-5 h-5 rounded-full bg-gold-soft text-[#2F094B] text-[10px] font-bold inline-flex items-center justify-center">
                {initials}
              </span>
            ) : (
              <i className="fa-solid fa-user text-gold-soft text-xs" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{accountLabel}</span>
          </Link>
        </div>
      </div>
    </header>
  );
};
