import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
import { safeImageUrl } from '../lib/api';

interface NotificationsModalProps {
  open: boolean;
  onClose: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({ open, onClose }) => {
  const { customerNotifications } = useStore();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Store Updates and Alerts"
      className="fixed inset-0 z-50 flex justify-end"
    >
      <div
        className="fixed inset-0 bg-stone-950/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative w-full max-w-md h-full bg-ivory border-l border-stonewarm shadow-2xl flex flex-col z-10">
        <div className="px-5 py-4 bg-[#431067] text-white flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-xl font-semibold">Store Updates</h2>
            <p className="text-xs text-ivory/80 mt-0.5">New arrivals, restocks &amp; notices</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close store updates"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <i className="fa-solid fa-xmark text-lg" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {customerNotifications.length === 0 ? (
            <div className="text-center py-16 px-4">
              <div className="w-12 h-12 rounded-full bg-sand text-rosewood mx-auto flex items-center justify-center mb-3">
                <i className="fa-regular fa-bell text-lg" aria-hidden="true" />
              </div>
              <p className="font-display text-lg font-semibold text-stone-900">All caught up</p>
              <p className="mt-1 text-xs text-stone-600">
                New stock drops, restock alerts, and announcements will appear here.
              </p>
            </div>
          ) : (
            customerNotifications.map((item) => {
              const img = safeImageUrl(item.imageUrl);
              const linkTo = item.productId
                ? `/product?id=${encodeURIComponent(item.productId)}`
                : item.productSku
                  ? `/product?sku=${encodeURIComponent(item.productSku)}`
                  : '';
              const cardBody = (
                <div className="flex gap-3 p-3 rounded-xl bg-white border border-stonewarm hover:border-gold/50 transition-colors">
                  {img ? (
                    <img
                      src={img}
                      alt={item.title || 'Store update'}
                      className="w-14 h-14 rounded-lg object-cover bg-sand shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-lg bg-sand text-rosewood flex items-center justify-center shrink-0">
                      <i className="fa-solid fa-bullhorn text-base" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-wide text-gold-deep">
                      {item.type || 'Update'}
                    </p>
                    <p className="text-sm font-semibold text-stone-900 line-clamp-1">{item.title}</p>
                    <p className="text-xs text-stone-600 mt-0.5 line-clamp-2">{item.message}</p>
                  </div>
                </div>
              );
              return linkTo ? (
                <Link key={item.id} to={linkTo} onClick={onClose} className="block">
                  {cardBody}
                </Link>
              ) : (
                <div key={item.id}>{cardBody}</div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
