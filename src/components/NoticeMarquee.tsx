import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../context/StoreContext';

const DEFAULT_NOTICE =
  'Welcome to Neydhal Clothing: Discover Handloom Kanjivaram, Banarasi & Designer Silk Blouses';

const TOP_REAPPEAR_THRESHOLD_PX = 12;
const SCROLL_AWAY_THRESHOLD_PX = 40;

export const NoticeMarquee: React.FC = () => {
  const { notices } = useStore();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(false);
  const needsScrollDownRef = useRef(false);
  const viewportRef = useRef<HTMLDivElement>(null);

  // Reappear when navigating to a different page
  useEffect(() => {
    setDismissed(false);
    needsScrollDownRef.current = false;
  }, [pathname]);

  // Reappear when the customer scrolls back up to the top after closing
  useEffect(() => {
    if (!dismissed) return;
    const onScroll = () => {
      const y = window.scrollY || window.pageYOffset || 0;
      if (needsScrollDownRef.current) {
        if (y > SCROLL_AWAY_THRESHOLD_PX) {
          needsScrollDownRef.current = false;
        }
        return;
      }
      if (y <= TOP_REAPPEAR_THRESHOLD_PX) {
        setDismissed(false);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [dismissed]);

  if (dismissed) return null;

  const items = notices.length > 0 ? notices : [DEFAULT_NOTICE];

  const nudge = (delta: number) => {
    viewportRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleClose = () => {
    const y = window.scrollY || window.pageYOffset || 0;
    needsScrollDownRef.current = y <= TOP_REAPPEAR_THRESHOLD_PX;
    setDismissed(true);
  };

  return (
    <section
      aria-label="Store Notice Board"
      className="sticky top-16 sm:top-[72px] z-30 border-b border-[#5D1B8C] bg-[#431067] text-white shadow-sm"
    >
      <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex items-center gap-2 sm:gap-3">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#561883] border border-gold-soft/40 text-[11px] font-bold uppercase tracking-[0.14em] text-gold-soft whitespace-nowrap shrink-0">
          <i className="fa-solid fa-bullhorn text-[10px]" aria-hidden="true" />
          <span>Notice</span>
        </span>

        <button
          type="button"
          onClick={() => nudge(-220)}
          aria-label="Scroll notice left"
          title="Scroll notice left"
          className="w-6 h-6 sm:w-7 sm:h-7 rounded-md inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 active:scale-95 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
        >
          <i className="fa-solid fa-chevron-left text-[10px]" aria-hidden="true" />
        </button>

        <div
          ref={viewportRef}
          tabIndex={0}
          role="region"
          aria-label="Running Announcements"
          className="nc-marquee-viewport flex-1 min-w-0 overflow-x-auto no-scrollbar select-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft"
        >
          <div className="nc-marquee-track text-xs sm:text-sm font-medium text-white/95">
            {[0, 1].map((dup) => (
              <div
                key={dup}
                className="flex items-center gap-8 pr-8 whitespace-nowrap"
                aria-hidden={dup === 1}
              >
                {items.map((msg, idx) => (
                  <React.Fragment key={`${dup}-${idx}`}>
                    <span>{msg}</span>
                    <span className="text-gold-soft" aria-hidden="true">
                      ✦
                    </span>
                  </React.Fragment>
                ))}
              </div>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => nudge(220)}
          aria-label="Scroll notice right"
          title="Scroll notice right"
          className="w-6 h-6 sm:w-7 sm:h-7 rounded-md inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 active:scale-95 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
        >
          <i className="fa-solid fa-chevron-right text-[10px]" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={handleClose}
          aria-label="Close notice board"
          title="Close notice"
          className="w-7 h-7 rounded-md flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft cursor-pointer"
        >
          <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};
