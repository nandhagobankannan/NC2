import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiFetch,
  getFirstAvailableSize,
  getSizeStock,
  getUnitPricing,
  readStoredBag,
  readStoredWishlist,
  toWishlistSnapshot,
  writeStoredBag,
  writeStoredWishlist,
} from '../lib/api';
import { playBagDropAnimation, playWishlistHeartAnimation } from '../lib/storeAnimations';
import type { BagItem, StoreProduct, WishlistSnapshot } from '../types/store';
import { useAuth } from './AuthContext';
import { useStore } from './StoreContext';
import { useToast } from './ToastContext';

interface BagWishlistContextValue {
  bag: BagItem[];
  bagCount: number;
  bagSubtotal: number;
  isBagOpen: boolean;
  openBag: () => void;
  closeBag: () => void;
  addToBag: (product: StoreProduct, size?: string, quantity?: number) => boolean;
  updateBagQty: (productId: string, size: string, nextQty: number) => void;
  removeFromBag: (productId: string, size: string) => void;
  clearBag: () => void;
  wishlist: WishlistSnapshot[];
  wishlistCount: number;
  isWishlisted: (productId: string) => boolean;
  toggleWishlist: (product: StoreProduct, preferredSize?: string) => void;
  clearWishlist: () => void;
}

const BagWishlistContext = createContext<BagWishlistContextValue | null>(null);

export const BagWishlistProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authenticated, customer } = useAuth();
  const { getProductByIdOrSku } = useStore();
  const { showToast } = useToast();

  const [bag, setBag] = useState<BagItem[]>(() => readStoredBag());
  const bagRef = useRef<BagItem[]>(bag);
  bagRef.current = bag;
  const [wishlist, setWishlist] = useState<WishlistSnapshot[]>(() => readStoredWishlist());
  const wishlistRef = useRef<WishlistSnapshot[]>(wishlist);
  wishlistRef.current = wishlist;
  const [isBagOpen, setIsBagOpen] = useState(false);
  const syncedCustomerIdRef = useRef<string>('');

  // Keep localStorage mirrored for compatibility with legacy Phase 3 checkout/wishlist pages.
  useEffect(() => {
    writeStoredBag(bag);
  }, [bag]);

  useEffect(() => {
    writeStoredWishlist(wishlist);
  }, [wishlist]);

  // Listen for cross-tab localStorage updates (e.g., after completing checkout on place-order.html).
  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'ananta_couture_bag_v1') {
        setBag(readStoredBag());
      } else if (ev.key === 'ananta_couture_wishlist_v1') {
        setWishlist(readStoredWishlist());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Merge guest bag into authenticated customer's server bag once on sign-in.
  useEffect(() => {
    if (!authenticated || !customer?.id) {
      syncedCustomerIdRef.current = '';
      return;
    }
    if (syncedCustomerIdRef.current === customer.id) return;
    syncedCustomerIdRef.current = customer.id;

    const guestItems = readStoredBag();
    const sync = async () => {
      try {
        const res =
          guestItems.length > 0
            ? await apiFetch<{ ok: boolean; bag: BagItem[] }>('/api/customer/bag/merge', {
                method: 'POST',
                body: JSON.stringify({ items: guestItems }),
              })
            : await apiFetch<{ ok: boolean; bag: BagItem[] }>('/api/customer/bag');
        if (res && Array.isArray(res.bag)) {
          setBag(res.bag);
        }
      } catch {
        // Keep local bag intact if network/DB is momentarily unavailable.
      }
    };
    void sync();
  }, [authenticated, customer?.id]);

  const persistServerBag = useCallback(
    (nextItems: BagItem[]) => {
      if (!authenticated) return;
      void apiFetch('/api/customer/bag', {
        method: 'PUT',
        body: JSON.stringify({ items: nextItems }),
      }).catch(() => {
        showToast('Bag saved locally; server sync will retry shortly.', 'error');
      });
    },
    [authenticated, showToast]
  );

  const addToBag = useCallback(
    (product: StoreProduct, size?: string, quantity = 1): boolean => {
      const targetSize = size || getFirstAvailableSize(product);
      const maxStock = getSizeStock(product, targetSize);
      if (maxStock <= 0) {
        showToast('This size is currently out of stock.', 'error');
        return false;
      }
      const addQty = Math.max(1, Math.floor(quantity));
      const prev = bagRef.current;
      let nextBag: BagItem[];
      let capped = false;
      const idx = prev.findIndex((i) => i.productId === product.id && i.size === targetSize);
      if (idx >= 0) {
        const desired = prev[idx].quantity + addQty;
        const allowed = Math.min(50, maxStock, desired);
        capped = allowed < desired;
        nextBag = prev.map((item, i) => (i === idx ? { ...item, quantity: allowed } : item));
      } else {
        const allowed = Math.min(50, maxStock, addQty);
        capped = allowed < addQty;
        nextBag = [...prev, { productId: product.id, size: targetSize, quantity: allowed }];
      }
      const prevTotal = prev.reduce((sum, item) => sum + item.quantity, 0);
      const nextTotal = nextBag.reduce((sum, item) => sum + item.quantity, 0);
      bagRef.current = nextBag;
      setBag(nextBag);
      persistServerBag(nextBag);
      if (nextTotal > prevTotal) {
        playBagDropAnimation(nextTotal - prevTotal);
      }
      showToast(
        capped
          ? `Added max available (${maxStock}) of ${product.title} (${targetSize}).`
          : `Added ${product.title}${targetSize !== 'Standard' ? ` (${targetSize})` : ''} to your bag.`,
        'success'
      );
      return true;
    },
    [persistServerBag, showToast]
  );

  const updateBagQty = useCallback(
    (productId: string, size: string, nextQty: number) => {
      const prev = bagRef.current;
      let nextBag: BagItem[];
      if (nextQty <= 0) {
        nextBag = prev.filter((i) => !(i.productId === productId && i.size === size));
      } else {
        const product = getProductByIdOrSku(productId);
        const cap = product ? Math.max(1, Math.min(50, getSizeStock(product, size) || 50)) : 50;
        const clamped = Math.min(cap, Math.floor(nextQty));
        nextBag = prev.map((i) =>
          i.productId === productId && i.size === size ? { ...i, quantity: clamped } : i
        );
      }
      const prevTotal = prev.reduce((sum, item) => sum + item.quantity, 0);
      const nextTotal = nextBag.reduce((sum, item) => sum + item.quantity, 0);
      bagRef.current = nextBag;
      setBag(nextBag);
      persistServerBag(nextBag);
      if (nextTotal > prevTotal) {
        playBagDropAnimation(nextTotal - prevTotal);
      }
    },
    [getProductByIdOrSku, persistServerBag]
  );

  const removeFromBag = useCallback(
    (productId: string, size: string) => {
      const nextBag = bagRef.current.filter((i) => !(i.productId === productId && i.size === size));
      bagRef.current = nextBag;
      setBag(nextBag);
      persistServerBag(nextBag);
    },
    [persistServerBag]
  );

  const clearBag = useCallback(() => {
    bagRef.current = [];
    setBag([]);
    persistServerBag([]);
  }, [persistServerBag]);

  const wishlistIds = useMemo(() => new Set(wishlist.map((w) => w.id)), [wishlist]);

  const isWishlisted = useCallback((productId: string) => wishlistIds.has(productId), [wishlistIds]);

  const toggleWishlist = useCallback(
    (product: StoreProduct, preferredSize = '') => {
      const prev = wishlistRef.current;
      const exists = prev.some((item) => item.id === product.id);
      if (exists) {
        const next = prev.filter((item) => item.id !== product.id);
        wishlistRef.current = next;
        setWishlist(next);
        showToast('Removed from your wishlist.', 'info');
        return;
      }
      const next = [toWishlistSnapshot(product, preferredSize), ...prev].slice(0, 120);
      wishlistRef.current = next;
      setWishlist(next);
      showToast('Saved to your wishlist.', 'success');
      playWishlistHeartAnimation();
    },
    [showToast]
  );

  const clearWishlist = useCallback(() => {
    wishlistRef.current = [];
    setWishlist([]);
    showToast('Cleared your wishlist.', 'info');
  }, [showToast]);

  const bagCount = useMemo(() => bag.reduce((sum, item) => sum + item.quantity, 0), [bag]);

  const bagSubtotal = useMemo(
    () =>
      bag.reduce((sum, item) => {
        const product = getProductByIdOrSku(item.productId);
        if (!product) return sum;
        return sum + getUnitPricing(product, item.size).salePrice * item.quantity;
      }, 0),
    [bag, getProductByIdOrSku]
  );

  const value = useMemo<BagWishlistContextValue>(
    () => ({
      bag,
      bagCount,
      bagSubtotal,
      isBagOpen,
      openBag: () => setIsBagOpen(true),
      closeBag: () => setIsBagOpen(false),
      addToBag,
      updateBagQty,
      removeFromBag,
      clearBag,
      wishlist,
      wishlistCount: wishlist.length,
      isWishlisted,
      toggleWishlist,
      clearWishlist,
    }),
    [
      bag,
      bagCount,
      bagSubtotal,
      isBagOpen,
      addToBag,
      updateBagQty,
      removeFromBag,
      clearBag,
      wishlist,
      isWishlisted,
      toggleWishlist,
      clearWishlist,
    ]
  );

  return <BagWishlistContext.Provider value={value}>{children}</BagWishlistContext.Provider>;
};

export function useBagWishlist(): BagWishlistContextValue {
  const ctx = useContext(BagWishlistContext);
  if (!ctx) {
    throw new Error('useBagWishlist must be used within BagWishlistProvider');
  }
  return ctx;
}
