import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
import { BagDrawer } from './BagDrawer';
import { Footer } from './Footer';
import { Header } from './Header';
import { MobileBottomNav } from './MobileBottomNav';
import { NavDrawer } from './NavDrawer';
import { NoticeMarquee } from './NoticeMarquee';
import { NotificationsModal } from './NotificationsModal';

export const StoreLayout: React.FC = () => {
  const { error, dbConfigured, refresh } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifsOpen, setNotifsOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-ivory text-[#1B1224]">
      <Header
        onOpenMenu={() => setMenuOpen(true)}
        onOpenNotifications={() => setNotifsOpen(true)}
      />

      <main className="flex-1 flex flex-col">
        <NoticeMarquee />

        {(error || !dbConfigured) && (
          <div
            role="alert"
            className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 pt-4"
          >
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm text-amber-950">
              <div className="flex items-start gap-2.5">
                <i className="fa-solid fa-database mt-0.5 text-amber-700 shrink-0" aria-hidden="true" />
                <span>
                  {error ||
                    'The storefront database is not connected in this environment yet. Live catalog items will appear once PostgreSQL is configured.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void refresh(true)}
                className="self-start sm:self-center shrink-0 px-3 py-1.5 rounded-lg bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold cursor-pointer"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        <Outlet />
      </main>

      <Footer />
      <MobileBottomNav />
      <NavDrawer open={menuOpen} onClose={() => setMenuOpen(false)} />
      <NotificationsModal open={notifsOpen} onClose={() => setNotifsOpen(false)} />
      <BagDrawer />
    </div>
  );
};
