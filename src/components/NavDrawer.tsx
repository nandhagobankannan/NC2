import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useBagWishlist } from '../context/BagWishlistContext';
import { useStore } from '../context/StoreContext';
import { useOrderTruckActive } from '../hooks/useOrderTruckActive';
import { BRAND_LOGO_URL } from '../lib/api';
import { OrderTruckStage } from './OrderTruckStage';

interface NavDrawerProps {
  open: boolean;
  onClose: () => void;
}

interface DrawerLeaf {
  label: string;
  to?: string;
  href?: string;
}

interface DrawerGroup {
  key: string;
  label: string;
  icon: string;
  to?: string;
  href?: string;
  action?: 'bag';
  badge?: number;
  children?: DrawerLeaf[];
}

export const NavDrawer: React.FC<NavDrawerProps> = ({ open, onClose }) => {
  const { authenticated, customer } = useAuth();
  const { bagCount, wishlistCount, openBag } = useBagWishlist();
  const { categories, hiddenCategories } = useStore();
  const orderTruckActive = useOrderTruckActive();
  const location = useLocation();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    const p = location.pathname.toLowerCase();
    const activeKey =
      p === '/' || p === '/index.html'
        ? 'home'
        : p.startsWith('/category')
          ? 'categories'
          : p.startsWith('/new-arrivals')
            ? 'new-arrivals'
            : p.startsWith('/best-sellers')
              ? 'best-sellers'
              : p.startsWith('/offer-zone')
                ? 'offer-zone'
                : p.startsWith('/search') || p.startsWith('/products')
                  ? 'search'
                  : p.startsWith('/policies') || p.startsWith('/account-deletion')
                    ? 'policies'
                    : '';
    if (activeKey) {
      setExpanded((prev) => ({ ...prev, [activeKey]: true }));
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, location.pathname]);

  const handleHomeAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (!href.startsWith('/#')) {
      onClose();
      return;
    }
    const targetId = href.slice(2);
    e.preventDefault();
    onClose();
    const scrollToTarget = () => {
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    if (location.pathname === '/' || location.pathname === '/index.html') {
      window.setTimeout(scrollToTarget, 60);
    } else {
      navigate('/');
      window.setTimeout(scrollToTarget, 220);
    }
  };

  if (!open) return null;

  const hiddenSet = new Set(hiddenCategories.map((k) => k.trim().toLowerCase()));
  const sareeSubs = (categories.saree || []).filter(
    (name) => !hiddenSet.has(`saree::${name}`.toLowerCase())
  );
  const blouseSubs = (categories.blouse || []).filter(
    (name) => !hiddenSet.has(`blouse::${name}`.toLowerCase())
  );

  const exploreItems: DrawerGroup[] = [
    {
      key: 'home',
      label: 'Home',
      to: '/',
      icon: 'fa-solid fa-house',
      children: [
        { label: 'Featured Categories', href: '/#featured-categories-section' },
        { label: 'Offer Zone', href: '/#offer-zone-section' },
        { label: 'Experience Neydhal Shorts', href: '/#neydhal-shorts-section' },
        { label: 'New Arrivals', href: '/#new-arrivals-section' },
        { label: 'Best Selling Products', href: '/#best-sellers-section' },
      ],
    },
    {
      key: 'categories',
      label: 'Categories',
      to: '/category',
      icon: 'fa-solid fa-layer-group',
      children: [
        { label: 'All Categories', to: '/category' },
        { label: 'Sarees', to: '/category?type=saree' },
        ...sareeSubs.map((name) => ({
          label: name,
          to: `/products?type=saree&category=${encodeURIComponent(name)}`,
        })),
        { label: 'Blouses', to: '/category?type=blouse' },
        ...blouseSubs.map((name) => ({
          label: name,
          to: `/products?type=blouse&category=${encodeURIComponent(name)}`,
        })),
      ],
    },
    {
      key: 'new-arrivals',
      label: 'New Arrivals',
      to: '/new-arrivals',
      icon: 'fa-solid fa-wand-magic-sparkles',
      children: [
        { label: 'All New Arrivals', to: '/new-arrivals' },
        { label: 'New Sarees', to: '/new-arrivals?type=saree' },
        { label: 'New Blouses', to: '/new-arrivals?type=blouse' },
      ],
    },
    {
      key: 'best-sellers',
      label: 'Best Sellers',
      to: '/best-sellers',
      icon: 'fa-solid fa-fire',
      children: [
        { label: 'All Best Sellers', to: '/best-sellers' },
        { label: 'Best-Selling Sarees', to: '/best-sellers?type=saree' },
        { label: 'Best-Selling Blouses', to: '/best-sellers?type=blouse' },
      ],
    },
    {
      key: 'offer-zone',
      label: 'Offer Zone',
      to: '/offer-zone',
      icon: 'fa-solid fa-tags',
      children: [
        { label: 'All Offers', to: '/offer-zone' },
        { label: 'Saree Offers', to: '/offer-zone?type=saree' },
        { label: 'Blouse Offers', to: '/offer-zone?type=blouse' },
      ],
    },
    {
      key: 'shorts',
      label: 'Neydhal Shorts',
      to: '/short',
      icon: 'fa-solid fa-clapperboard',
    },
    {
      key: 'search',
      label: 'Search',
      to: '/search',
      icon: 'fa-solid fa-magnifying-glass',
      children: [
        { label: 'Search All Products', to: '/search' },
        { label: 'Search Sarees', to: '/search?type=saree' },
        { label: 'Search Blouses', to: '/search?type=blouse' },
        { label: 'Search Offers', to: '/offer-zone' },
      ],
    },
  ];

  const accountItems: DrawerGroup[] = [
    { key: 'bag', label: 'My Bag', icon: 'fa-solid fa-bag-shopping', action: 'bag', badge: bagCount },
    { key: 'wishlist', label: 'Wishlist', to: '/wishlist', icon: 'fa-solid fa-heart', badge: wishlistCount },
    { key: 'orders', label: 'My Orders', to: '/my-orders', icon: 'fa-solid fa-box' },
    { key: 'place-order', label: 'Place Order', to: '/place-order', icon: 'fa-solid fa-receipt' },
    {
      key: 'account',
      label: authenticated ? customer?.fullName || 'My Account' : 'My Account',
      to: authenticated ? '/my-account' : '/customer-login',
      icon: 'fa-solid fa-user',
    },
    {
      key: 'policies',
      label: 'Store Policies',
      to: '/policies',
      icon: 'fa-solid fa-file-contract',
      children: [
        { label: 'Terms & Conditions', to: '/policies?tab=terms' },
        { label: 'Return & Refund Policy', to: '/policies?tab=returns' },
        { label: 'Shipping Policy', to: '/policies?tab=shipping' },
        { label: 'Privacy Policy', to: '/policies?tab=privacy' },
        { label: 'Account Deletion', to: '/account-deletion' },
      ],
    },
  ];

  const toggleGroup = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const renderGroup = (item: DrawerGroup) => {
    const isOpen = Boolean(expanded[item.key]);
    const rowClass =
      'flex-1 flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-stone-800 hover:bg-sand hover:text-rosewood transition-colors';

    return (
      <div key={item.key}>
        <div className="flex items-center gap-1">
          {item.action === 'bag' ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                openBag();
              }}
              className={`${rowClass} cursor-pointer`}
            >
              <span className="flex items-center gap-3">
                <i className={`${item.icon} w-4 text-rosewood`} aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rosewood text-white text-[11px] font-semibold tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          ) : item.to ? (
            <Link
              to={item.to}
              onClick={onClose}
              data-active-order={item.key === 'orders' && orderTruckActive ? 'true' : undefined}
              className={`${rowClass} ${item.key === 'orders' && orderTruckActive ? 'nc-order-truck-active' : ''}`}
            >
              <span className="flex items-center gap-3">
                <i className={`${item.icon} w-4 text-rosewood`} aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-gold-soft text-[#2F094B] text-[11px] font-bold tabular-nums">
                  {item.badge}
                </span>
              )}
              {item.key === 'orders' && orderTruckActive && <OrderTruckStage />}
            </Link>
          ) : (
            <a
              href={item.href || '/'}
              data-active-order={item.key === 'orders' && orderTruckActive ? 'true' : undefined}
              className={`${rowClass} ${item.key === 'orders' && orderTruckActive ? 'nc-order-truck-active' : ''}`}
            >
              <span className="flex items-center gap-3">
                <i className={`${item.icon} w-4 text-rosewood`} aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-gold-soft text-[#2F094B] text-[11px] font-bold tabular-nums">
                  {item.badge}
                </span>
              )}
              {item.key === 'orders' && orderTruckActive && <OrderTruckStage />}
            </a>
          )}

          {item.children && item.children.length > 0 && (
            <button
              type="button"
              onClick={() => toggleGroup(item.key)}
              aria-expanded={isOpen}
              aria-label={`Toggle ${item.label} links`}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-stone-500 hover:bg-sand hover:text-rosewood transition-colors shrink-0 cursor-pointer"
            >
              <i
                className={`fa-solid fa-chevron-down text-[10px] transition-transform ${
                  isOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {item.children && isOpen && (
          <div className="ml-8 mt-0.5 space-y-0.5 border-l border-stonewarm pl-3 pb-1">
            {item.children.map((child, idx) =>
              child.to ? (
                <Link
                  key={`${item.key}-${idx}`}
                  to={child.to}
                  onClick={onClose}
                  className="block py-1.5 text-xs font-medium text-stone-600 hover:text-rosewood transition-colors"
                >
                  {child.label}
                </Link>
              ) : (
                <a
                  key={`${item.key}-${idx}`}
                  href={child.href || '/'}
                  onClick={(e) => handleHomeAnchorClick(e, child.href || '/')}
                  className="block py-1.5 text-xs font-medium text-stone-600 hover:text-rosewood transition-colors"
                >
                  {child.label}
                </a>
              )
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      id="nc-nav-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="Store Navigation Menu"
      className="fixed inset-0 z-50 flex"
    >
      <div
        className="fixed inset-0 bg-stone-950/55 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative w-full max-w-xs h-full bg-ivory border-r border-stonewarm shadow-2xl flex flex-col z-10">
        <div className="px-5 py-4 bg-[#431067] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={BRAND_LOGO_URL}
              alt="Neydhal Clothing"
              className="w-9 h-9 rounded-full bg-white p-0.5 object-contain ring-2 ring-gold-soft/80 shrink-0"
            />
            <div className="min-w-0">
              <p className="font-display text-base font-semibold truncate">Neydhal Clothing</p>
              <p className="text-[11px] text-gold-soft truncate">
                {authenticated ? `Welcome, ${customer?.fullName || 'Customer'}` : 'Retail Sarees & Blouses'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-base" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-4 space-y-5">
          <div>
            <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-gold-deep">
              Explore Storefront
            </p>
            <div className="space-y-0.5">{exploreItems.map(renderGroup)}</div>
          </div>

          <div className="border-t border-stonewarm pt-4">
            <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-gold-deep">
              Bag &amp; Account
            </p>
            <div className="space-y-0.5">{accountItems.map(renderGroup)}</div>
          </div>
        </nav>
      </aside>
    </div>
  );
};
