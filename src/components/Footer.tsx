import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
import { BRAND_LOGO_URL } from '../lib/api';
import {
  STORE_FOOTER_INFO_KEY,
  STORE_SOCIAL_LINKS_KEY,
  STORE_SYNC_CHANNEL_NAME,
  STORE_WHATSAPP_KEY,
  hasAnyFooterInfo,
  hasAnyFooterSocialLink,
  normalizeFooterInfo,
  normalizeFooterSocialLinks,
  readLocalFooterInfo,
  readLocalSocialLinks,
  writeLocalFooterInfo,
  writeLocalSocialLinks,
} from '../lib/footerInfo';
import type { StoreFooterInfo, StoreSocialLinks } from '../types/store';

interface FooterInfoApiResponse {
  supabaseConfigured?: boolean;
  storeFooterInfo?: unknown;
  socialLinks?: unknown;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const Footer: React.FC = () => {
  const { settings, version, dbConfigured, loading } = useStore();
  const [footerInfo, setFooterInfo] = useState<StoreFooterInfo>(() => {
    const local = readLocalFooterInfo();
    const fromCtx = normalizeFooterInfo(settings.storeFooterInfo);
    return hasAnyFooterInfo(fromCtx) ? fromCtx : local;
  });
  const [socialLinks, setSocialLinks] = useState<StoreSocialLinks>(() => {
    const local = readLocalSocialLinks();
    const fromCtx = normalizeFooterSocialLinks(settings.socialLinks, settings.whatsappNumber);
    return hasAnyFooterSocialLink(fromCtx) ? fromCtx : local;
  });
  const [installPromptEvent, setInstallPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onBeforeInstall = (ev: Event) => {
      ev.preventDefault();
      setInstallPromptEvent(ev as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!installPromptEvent) return;
    try {
      await installPromptEvent.prompt();
      await installPromptEvent.userChoice.catch(() => null);
    } finally {
      setInstallPromptEvent(null);
    }
  };

  // Sync updates from StoreContext (bootstrap / SSE updates)
  useEffect(() => {
    const fromCtx = normalizeFooterInfo(settings.storeFooterInfo);
    if (hasAnyFooterInfo(fromCtx)) {
      setFooterInfo(fromCtx);
    } else if (!loading && dbConfigured) {
      setFooterInfo(fromCtx);
    }
  }, [settings.storeFooterInfo, dbConfigured, loading]);

  useEffect(() => {
    const fromCtx = normalizeFooterSocialLinks(settings.socialLinks, settings.whatsappNumber);
    if (hasAnyFooterSocialLink(fromCtx)) {
      setSocialLinks(fromCtx);
    } else if (!loading && dbConfigured) {
      setSocialLinks(fromCtx);
    }
  }, [settings.socialLinks, settings.whatsappNumber, dbConfigured, loading]);

  const refreshFooterInfoFromServer = useCallback(async () => {
    try {
      const resp = await fetch('/api/store/footer-info', {
        cache: 'no-cache',
        credentials: 'same-origin',
      });
      if (!resp.ok) return;
      const data = (await resp.json().catch(() => null)) as FooterInfoApiResponse | null;
      if (!data || typeof data !== 'object') return;

      const authoritative = Boolean(data.supabaseConfigured);
      if (data.storeFooterInfo && typeof data.storeFooterInfo === 'object') {
        const normalized = normalizeFooterInfo(data.storeFooterInfo);
        if (authoritative || hasAnyFooterInfo(normalized)) {
          const saved = writeLocalFooterInfo(normalized);
          setFooterInfo(saved);
        }
      }

      if (data.socialLinks && typeof data.socialLinks === 'object') {
        const savedSocial = writeLocalSocialLinks(data.socialLinks, authoritative);
        setSocialLinks(savedSocial);
      }
    } catch {
      // Keep localStorage / context values on transient network errors
    }
  }, []);

  // Dedicated /api/store/footer-info fetch (mirrors original storefront behavior)
  useEffect(() => {
    void refreshFooterInfoFromServer();
  }, [refreshFooterInfoFromServer, version]);

  // Cross-tab localStorage & BroadcastChannel sync with Admin/legacy pages
  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORE_FOOTER_INFO_KEY) {
        setFooterInfo(readLocalFooterInfo());
      } else if (ev.key === STORE_SOCIAL_LINKS_KEY || ev.key === STORE_WHATSAPP_KEY) {
        setSocialLinks(readLocalSocialLinks());
      }
    };
    window.addEventListener('storage', onStorage);

    let bc: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel(STORE_SYNC_CHANNEL_NAME);
        bc.addEventListener('message', (ev) => {
          const type = ev?.data?.type;
          if (type === 'CATALOG_UPDATED' || type === 'STORE_DATA_UPDATED') {
            void refreshFooterInfoFromServer();
          }
        });
      } catch {
        bc = null;
      }
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      bc?.close();
    };
  }, [refreshFooterInfoFromServer]);

  const socialItems = [
    {
      label: 'YouTube',
      icon: 'fa-brands fa-youtube',
      href: socialLinks.youtube,
      external: true,
      title: socialLinks.youtube
        ? `YouTube: ${socialLinks.youtube}`
        : 'YouTube (Configure in Admin Settings)',
    },
    {
      label: 'Instagram',
      icon: 'fa-brands fa-instagram',
      href: socialLinks.instagram,
      external: true,
      title: socialLinks.instagram
        ? `Instagram: ${socialLinks.instagram}`
        : 'Instagram (Configure in Admin Settings)',
    },
    {
      label: 'Facebook',
      icon: 'fa-brands fa-facebook-f',
      href: socialLinks.facebook,
      external: true,
      title: socialLinks.facebook
        ? `Facebook: ${socialLinks.facebook}`
        : 'Facebook (Configure in Admin Settings)',
    },
    {
      label: 'Gmail',
      icon: 'fa-solid fa-envelope',
      href: socialLinks.gmail ? `mailto:${socialLinks.gmail}` : '',
      external: false,
      title: socialLinks.gmail
        ? `Email: ${socialLinks.gmail}`
        : 'Gmail (Configure in Admin Settings)',
    },
    {
      label: 'WhatsApp',
      icon: 'fa-brands fa-whatsapp',
      href: socialLinks.whatsapp ? `https://wa.me/${socialLinks.whatsapp}` : '',
      external: true,
      title: socialLinks.whatsapp
        ? `WhatsApp: +${socialLinks.whatsapp}`
        : 'WhatsApp (Configure in Admin Settings)',
    },
  ];

  const hasInfo = hasAnyFooterInfo(footerInfo);
  const telHref = footerInfo.phone.replace(/[^\d+]/g, '');

  return (
    <footer className="border-t border-[#5D1B8C] bg-[#431067] text-ivory">
      <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-7 md:grid md:grid-cols-2 md:gap-x-8 md:gap-y-6 lg:flex lg:flex-row lg:items-start lg:justify-between lg:gap-8 xl:gap-12">
        <div className="flex flex-col items-center md:items-start gap-3.5 text-center md:text-left shrink-0">
          <div className="inline-flex items-center gap-3">
            <img
              src={BRAND_LOGO_URL}
              alt="Neydhal Clothing logo"
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white p-1 object-contain shrink-0 ring-2 ring-gold-soft/85 shadow-md"
            />
            <span className="font-display text-xl sm:text-2xl font-semibold text-white whitespace-nowrap">
              Neydhal Clothing
            </span>
          </div>
          <div
            id="footer-social-links"
            role="group"
            aria-label="Social Media & Contact Handles"
            className="flex flex-wrap items-center justify-center md:justify-start gap-2.5"
          >
            {socialItems.map((item) =>
              item.href ? (
                <a
                  key={item.label}
                  href={item.href}
                  target={item.external ? '_blank' : undefined}
                  rel={item.external ? 'noopener noreferrer' : undefined}
                  aria-label={item.label}
                  title={item.title}
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center bg-white/15 hover:bg-gold-soft text-white hover:text-[#431067] border border-white/30 hover:border-gold-soft shadow-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft"
                >
                  <i className={`${item.icon} text-xs`} aria-hidden="true" />
                </a>
              ) : (
                <span
                  key={item.label}
                  aria-label={`${item.label} not configured`}
                  title={item.title}
                  className="w-8 h-8 rounded-full inline-flex items-center justify-center bg-white/5 text-white/45 border border-white/15 cursor-default"
                >
                  <i className={`${item.icon} text-xs`} aria-hidden="true" />
                </span>
              )
            )}
          </div>
        </div>

        <div
          id="footer-store-info"
          data-footer-slot="inline"
          aria-label="Store Address & Contact Information"
          className={
            hasInfo
              ? 'w-full min-w-0 max-w-sm md:max-w-md pt-5 md:pt-0 border-t border-white/20 md:border-t-0 md:border-l md:border-white/20 md:pl-8 xl:pl-12 flex flex-col items-center md:items-start gap-2 text-xs text-ivory/90 text-center md:text-left break-words'
              : 'hidden'
          }
        >
          {hasInfo && (
            <>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-soft mb-0.5">
                Address Info
              </h3>
              {footerInfo.address && (
                <p className="inline-flex items-start justify-center md:justify-start gap-2 leading-relaxed text-ivory/95">
                  <i
                    className="fa-solid fa-location-dot text-gold-soft mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="whitespace-pre-line">{footerInfo.address}</span>
                </p>
              )}
              {footerInfo.phone && (
                <a
                  href={`tel:${telHref || footerInfo.phone}`}
                  className="inline-flex items-center gap-2 text-ivory/95 hover:text-gold-soft transition-colors"
                >
                  <i
                    className="fa-solid fa-phone text-gold-soft text-[11px] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{footerInfo.phone}</span>
                </a>
              )}
              {footerInfo.supportEmail && (
                <a
                  href={`mailto:${footerInfo.supportEmail}`}
                  className="inline-flex items-center gap-2 text-ivory/95 hover:text-gold-soft transition-colors break-all"
                >
                  <i
                    className="fa-solid fa-envelope text-gold-soft text-[11px] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{footerInfo.supportEmail}</span>
                </a>
              )}
              {footerInfo.gstNumber && (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ivory/95 bg-white/10 border border-white/20 px-2 py-0.5 rounded w-fit">
                  <i
                    className="fa-solid fa-file-invoice text-gold-soft text-[10px] shrink-0"
                    aria-hidden="true"
                  />
                  <span>GSTIN: {footerInfo.gstNumber}</span>
                </span>
              )}
              {footerInfo.googleMapsUrl && (
                <div className="pt-0.5">
                  <a
                    href={footerInfo.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-gold-soft text-white hover:text-[#2F094B] border border-gold-soft/45 font-semibold text-[11px] transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-soft"
                  >
                    <i
                      className="fa-solid fa-map-location-dot text-gold-soft group-hover:text-[#2F094B] transition-colors"
                      aria-hidden="true"
                    />
                    <span>View Store on Google Maps</span>
                    <i
                      className="fa-solid fa-arrow-up-right-from-square text-[9px] opacity-80"
                      aria-hidden="true"
                    />
                  </a>
                </div>
              )}
            </>
          )}
        </div>

        <div className="w-full md:col-span-2 lg:col-span-1 lg:w-auto flex flex-col items-center md:items-start gap-4 pt-5 md:pt-5 lg:pt-0 border-t border-white/20 lg:border-t-0 lg:border-l lg:border-white/20 lg:pl-8 xl:pl-12 shrink-0">
          <nav
            aria-label="Store Policies"
            className="w-full max-w-[340px] md:max-w-none flex flex-col items-center md:items-start gap-2 text-xs text-ivory/90"
          >
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-soft">
              Help
            </h3>
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 md:flex md:flex-wrap lg:flex-col gap-x-6 gap-y-1.5 md:gap-x-7 lg:gap-y-1.5 text-center md:text-left">
              <Link
                to="/policies?tab=terms"
                className="py-0.5 hover:text-gold-soft underline-offset-4 hover:underline transition-colors whitespace-nowrap"
              >
                Terms &amp; Conditions
              </Link>
              <Link
                to="/policies?tab=returns"
                className="py-0.5 hover:text-gold-soft underline-offset-4 hover:underline transition-colors whitespace-nowrap"
              >
                Return &amp; Refund Policy
              </Link>
              <Link
                to="/policies?tab=shipping"
                className="py-0.5 hover:text-gold-soft underline-offset-4 hover:underline transition-colors whitespace-nowrap"
              >
                Shipping Policy
              </Link>
              <Link
                to="/policies?tab=privacy"
                className="py-0.5 hover:text-gold-soft underline-offset-4 hover:underline transition-colors whitespace-nowrap"
              >
                Privacy Policy
              </Link>
              <Link
                to="/account-deletion"
                className="min-[360px]:col-span-2 md:col-span-1 py-0.5 hover:text-gold-soft underline-offset-4 hover:underline transition-colors whitespace-nowrap"
              >
                Account &amp; Data Deletion
              </Link>
            </div>
          </nav>
          {installPromptEvent && (
            <button
              id="nc-footer-pwa-install-btn"
              type="button"
              onClick={() => void handleInstallClick()}
              aria-label="Install Neydhal Clothing App"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#2F094B] bg-gold-soft hover:bg-[#EDD090] rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
            >
              <i className="fa-solid fa-mobile-screen-button text-[11px]" aria-hidden="true" />
              <span>Install App</span>
            </button>
          )}
        </div>
      </div>

      <div className="border-t border-white/15 bg-[#370B56]/60">
        <div className="w-full lg:max-w-[96%] 2xl:max-w-[94%] mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 pb-24 lg:pb-3.5 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-ivory/80">
          <span className="text-center sm:text-left">&copy; 2026 Neydhal Clothing. All rights reserved.</span>
          <span className="text-ivory/80 text-center sm:text-right">
            Developed by{' '}
            <strong className="font-bold text-white text-sm sm:text-[15px] tracking-wide">
              Neydhal Clothing IT Team
            </strong>
          </span>
        </div>
      </div>
    </footer>
  );
};
