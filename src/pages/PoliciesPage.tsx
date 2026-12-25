import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStore } from '../context/StoreContext';
import {
  STORE_SYNC_CHANNEL_NAME,
  hasAnyFooterInfo,
  normalizeFooterInfo,
  writeLocalFooterInfo,
  writeLocalSocialLinks,
} from '../lib/footerInfo';
import type { StoreFooterInfo } from '../types/store';

type PolicyTabKey = 'terms' | 'returns' | 'shipping' | 'privacy';

interface PolicyDocuments {
  lastUpdated: string;
  termsAndConditions: string;
  returnAndRefund: string;
  shippingAndDelivery: string;
  privacyPolicy: string;
}

interface PoliciesApiResponse {
  supabaseConfigured?: boolean;
  storePolicies?: Partial<PolicyDocuments>;
  storeFooterInfo?: unknown;
  socialLinks?: unknown;
}

const TAB_META: Record<
  PolicyTabKey,
  { label: string; kicker: string; title: string; icon: string; field: keyof Omit<PolicyDocuments, 'lastUpdated'> }
> = {
  terms: {
    label: 'Terms & Conditions',
    kicker: 'Agreement & Store Guidelines',
    title: 'Terms & Conditions',
    icon: 'fa-solid fa-file-contract',
    field: 'termsAndConditions',
  },
  returns: {
    label: 'Return & Refund Policy',
    kicker: 'Claims, Cancellations & Refunds',
    title: 'Return, Exchange & Refund Policy',
    icon: 'fa-solid fa-rotate-left',
    field: 'returnAndRefund',
  },
  shipping: {
    label: 'Shipping Policy',
    kicker: 'Dispatch & Courier Timelines',
    title: 'Shipping & Delivery Policy',
    icon: 'fa-solid fa-truck-fast',
    field: 'shippingAndDelivery',
  },
  privacy: {
    label: 'Privacy Policy',
    kicker: 'Customer Data & Payment Security',
    title: 'Privacy Policy',
    icon: 'fa-solid fa-user-shield',
    field: 'privacyPolicy',
  },
};

const TAB_ORDER: PolicyTabKey[] = ['terms', 'returns', 'shipping', 'privacy'];

const DEFAULT_POLICIES: PolicyDocuments = {
  lastUpdated: '2026-12-23',
  termsAndConditions:
    '## 1. Welcome to Neydhal Clothing\nThese Terms and Conditions govern your use of https://www.neydhalclothing.in and our installable web app (PWA). By accessing or using our website or placing an order, you agree to be bound by these terms.\n\n## 2. Retail (B2C) Orders, B2B Inquiries & Payments\n- Online checkout is solely for B2C retail orders. For wholesale, bulk, B2B, or reseller inquiries, contact our Store Manager on WhatsApp or call +91 88073 92520.\n- Payments are processed securely through Razorpay.\n\n## 3. Contact Us\n- Email: support@neydhalclothing.in\n- Phone / WhatsApp: +91 88073 92520\n- Address: 36/A/4 15TH WARD ST-1, VOC Nagar, Omalur, Salem, Tamil Nadu - 636455',
  returnAndRefund:
    '## 1. Return & Exchange Eligibility (48-Hour Window)\n- Returns or exchanges are accepted only for genuinely damaged, defective, or wrong items received within 48 hours of delivery with a continuous 360-degree parcel-opening video.\n- Sarees with detached/cut blouse pieces, custom-tailored blouses, and washed/altered garments are non-returnable.',
  shippingAndDelivery:
    '## 1. Dispatch & Delivery\n- Ready-to-ship sarees and blouses typically dispatch within 1–2 business days and arrive in 3–7 business days pan-India.',
  privacyPolicy:
    '## 1. Introduction\nNeydhal Clothing respects your privacy. This policy explains how we collect, use, store, and share information when you use https://www.neydhalclothing.in.\n\n## 2. Data Retention & Account Deletion\n- Delete your account directly in My Account -> Delete Account (fastest self-service method), or visit https://www.neydhalclothing.in/account-deletion and email support@neydhalclothing.in (subject: Account Deletion Request) or call/WhatsApp +91 88073 92520 from your registered email or mobile number.\n- Immediate deactivation with a 15-day restore window (sign back in within 15 days to restore), followed by permanent deletion of profile, login details, addresses, bag, and preferences. Completed GST invoices, credit notes, payment references, and legally required records are retained strictly as required by law.\n\n## 3. Contact & Data Requests\n- Email: support@neydhalclothing.in\n- Phone / WhatsApp: +91 88073 92520\n- Address: 36/A/4 15TH WARD ST-1, VOC Nagar, Omalur, Salem, Tamil Nadu - 636455',
};

function resolveTabParam(raw?: string | null): PolicyTabKey {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'returns' || val === 'return' || val === 'refund' || val === 'refunds') return 'returns';
  if (val === 'shipping' || val === 'ship' || val === 'delivery') return 'shipping';
  if (val === 'privacy') return 'privacy';
  return 'terms';
}

function sanitizeSafeHttpUrl(rawUrl?: string | null): string {
  const text = String(rawUrl || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URLs
  }
  return '';
}

function renderPolicyMarkdown(rawText: string): React.ReactNode {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (keySeed: number) => {
    if (bulletBuffer.length === 0) return;
    const items = bulletBuffer;
    bulletBuffer = [];
    blocks.push(
      <ul key={`ul-${keySeed}`} className="list-disc pl-5 space-y-1.5 text-stone-700">
        {items.map((item, idx) => (
          <li key={`li-${keySeed}-${idx}`}>{item}</li>
        ))}
      </ul>
    );
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushBullets(idx);
      return;
    }
    if (line.startsWith('## ')) {
      flushBullets(idx);
      blocks.push(
        <h3 key={`h2-${idx}`} className="font-display text-base sm:text-lg font-semibold text-[#431067] pt-2">
          {line.slice(3).trim()}
        </h3>
      );
      return;
    }
    if (line.startsWith('# ')) {
      flushBullets(idx);
      blocks.push(
        <h3 key={`h1-${idx}`} className="font-display text-base sm:text-lg font-semibold text-[#431067] pt-2">
          {line.slice(2).trim()}
        </h3>
      );
      return;
    }
    if (/^[-*•]\s+/.test(line)) {
      bulletBuffer.push(line.replace(/^[-*•]\s+/, '').trim());
      return;
    }
    flushBullets(idx);
    blocks.push(
      <p key={`p-${idx}`} className="text-stone-700 leading-relaxed">
        {line}
      </p>
    );
  });
  flushBullets(lines.length);

  if (blocks.length === 0) {
    return <p className="text-stone-500">Policy details are being updated.</p>;
  }
  return blocks;
}

export const PoliciesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { settings } = useStore();
  const [policies, setPolicies] = useState<PolicyDocuments>(DEFAULT_POLICIES);
  const [contactInfo, setContactInfo] = useState<StoreFooterInfo>(() =>
    normalizeFooterInfo(settings.storeFooterInfo)
  );

  const activeTab = useMemo(() => resolveTabParam(searchParams.get('tab')), [searchParams]);
  const meta = TAB_META[activeTab];

  useEffect(() => {
    document.title = `${meta.title} — Neydhal Clothing`;
  }, [meta.title]);

  useEffect(() => {
    const normalized = normalizeFooterInfo(settings.storeFooterInfo);
    if (hasAnyFooterInfo(normalized)) {
      setContactInfo(normalized);
    }
  }, [settings.storeFooterInfo]);

  const loadPolicies = useCallback(async () => {
    try {
      const resp = await fetch('/api/store/policies', {
        cache: 'no-cache',
        credentials: 'same-origin',
      });
      if (!resp.ok) return;
      const data = (await resp.json().catch(() => null)) as PoliciesApiResponse | null;
      if (!data || typeof data !== 'object') return;
      if (data.storePolicies && typeof data.storePolicies === 'object') {
        setPolicies({
          ...DEFAULT_POLICIES,
          ...data.storePolicies,
        });
      }
      if (data.storeFooterInfo && typeof data.storeFooterInfo === 'object') {
        const normalized = normalizeFooterInfo(data.storeFooterInfo);
        if (hasAnyFooterInfo(normalized)) {
          setContactInfo(normalized);
          writeLocalFooterInfo(normalized);
        }
      }
      if (data.socialLinks && typeof data.socialLinks === 'object') {
        writeLocalSocialLinks(data.socialLinks, Boolean(data.supabaseConfigured));
      }
    } catch {
      // Keep default policies when offline
    }
  }, []);

  useEffect(() => {
    void loadPolicies();
  }, [loadPolicies]);

  useEffect(() => {
    if (!('BroadcastChannel' in window)) return;
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(STORE_SYNC_CHANNEL_NAME);
      bc.addEventListener('message', (ev) => {
        const type = ev?.data?.type;
        if (type === 'CATALOG_UPDATED' || type === 'STORE_DATA_UPDATED') {
          void loadPolicies();
        }
      });
    } catch {
      bc = null;
    }
    return () => bc?.close();
  }, [loadPolicies]);

  const selectTab = (tab: PolicyTabKey) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const hasContact = hasAnyFooterInfo(contactInfo);
  const telHref = contactInfo.phone.replace(/[^\d+]/g, '');
  const safeMapUrl = sanitizeSafeHttpUrl(contactInfo.googleMapsUrl);
  const renderedContent = useMemo(
    () => renderPolicyMarkdown(policies[meta.field] || DEFAULT_POLICIES[meta.field]),
    [policies, meta.field]
  );

  return (
    <div className="flex-1 flex flex-col">
      {/* Policy Hero Header */}
      <section className="bg-gradient-to-br from-[#431067] via-[#3A0C5A] to-[#2F094B] text-white border-b border-[#5D1B8C]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-gold-soft">
                Customer Care &amp; Legal Information
              </p>
              <h1 className="font-display text-2xl sm:text-4xl font-semibold text-white mt-1.5">
                Store Terms &amp; Policies
              </h1>
              <p className="text-xs sm:text-sm text-ivory/80 mt-2 max-w-2xl leading-relaxed">
                Clear guidelines on handloom saree care, returns, pan-India shipping, GST billing, and customer privacy at Neydhal Clothing.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/10 border border-gold-soft/35 text-xs text-ivory/90 self-start sm:self-auto shrink-0">
              <i className="fa-regular fa-calendar-check text-gold-soft" aria-hidden="true" />
              <span>
                Last Updated:{' '}
                <strong id="policies-last-updated" className="font-semibold text-white tabular-nums">
                  {policies.lastUpdated || DEFAULT_POLICIES.lastUpdated}
                </strong>
              </span>
            </div>
          </div>

          {/* Key Highlights Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 mt-6">
            <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-gold-soft font-semibold">Return Window</p>
              <p className="text-xs font-medium text-white mt-0.5">48h Delivery Claim + Unboxing Video</p>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-gold-soft font-semibold">Refund Timeline</p>
              <p className="text-xs font-medium text-white mt-0.5">5–7 Business Days via Razorpay</p>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-gold-soft font-semibold">Dispatch &amp; Delivery</p>
              <p className="text-xs font-medium text-white mt-0.5">1–2d Dispatch · 3–7d Pan-India</p>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5">
              <p className="text-[10px] uppercase tracking-wider text-gold-soft font-semibold">GST &amp; Privacy</p>
              <p className="text-xs font-medium text-white mt-0.5">Itemized GST Invoice &amp; Safe Pay</p>
            </div>
          </div>
        </div>
      </section>

      {/* Policy Tabs & Content */}
      <section className="max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-10 space-y-6">
        <div
          role="tablist"
          aria-label="Store Policy Sections"
          className="flex flex-wrap items-center gap-2 bg-white border border-stonewarm rounded-xl p-2 shadow-sm print:hidden"
        >
          {TAB_ORDER.map((tabKey) => {
            const tab = TAB_META[tabKey];
            const isSelected = tabKey === activeTab;
            return (
              <button
                key={tabKey}
                id={`policy-tab-${tabKey}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => selectTab(tabKey)}
                className={
                  isSelected
                    ? 'inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer bg-[#431067] text-white shadow-sm'
                    : 'inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer bg-ivory text-stone-700 hover:bg-sand'
                }
              >
                <i
                  className={`${tab.icon} text-xs ${isSelected ? 'text-gold-soft' : 'text-[#431067]'}`}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Main Policy Document Card */}
          <article className="lg:col-span-2 bg-white border border-stonewarm rounded-2xl p-5 sm:p-8 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-stonewarm">
              <div>
                <p id="policy-doc-kicker" className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-deep">
                  {meta.kicker}
                </p>
                <h2 id="policy-doc-title" className="font-display text-xl sm:text-2xl font-semibold text-stone-900 mt-0.5">
                  {meta.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="print:hidden inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/60 border border-[#431067]/20 rounded-lg transition-colors cursor-pointer"
              >
                <i className="fa-solid fa-print text-[11px]" aria-hidden="true" />
                <span>Print</span>
              </button>
            </div>

            <div id="policy-doc-body" className="space-y-4 text-sm text-stone-700 leading-relaxed">
              {renderedContent}
            </div>
          </article>

          {/* Support & Grievance Contact Sidebar */}
          <aside className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4 print:hidden">
            <div className="pb-3 border-b border-stonewarm">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-deep">Need Assistance?</p>
              <h3 className="font-display text-lg font-semibold text-stone-900 mt-0.5">
                Store &amp; Support Contact
              </h3>
            </div>

            <div id="policies-store-contact" className="space-y-2.5 text-xs text-stone-700 leading-relaxed">
              {hasContact ? (
                <>
                  {contactInfo.address && (
                    <p className="inline-flex items-start gap-2">
                      <i className="fa-solid fa-location-dot text-[#431067] mt-0.5 shrink-0" aria-hidden="true" />
                      <span className="whitespace-pre-line">{contactInfo.address}</span>
                    </p>
                  )}
                  {contactInfo.phone && (
                    <p>
                      <a
                        href={`tel:${telHref || contactInfo.phone}`}
                        className="inline-flex items-center gap-2 text-[#431067] font-medium hover:underline"
                      >
                        <i className="fa-solid fa-phone text-xs shrink-0" aria-hidden="true" />
                        <span>{contactInfo.phone}</span>
                      </a>
                    </p>
                  )}
                  {contactInfo.supportEmail && (
                    <p>
                      <a
                        href={`mailto:${contactInfo.supportEmail}`}
                        className="inline-flex items-center gap-2 text-[#431067] font-medium hover:underline break-all"
                      >
                        <i className="fa-solid fa-envelope text-xs shrink-0" aria-hidden="true" />
                        <span>{contactInfo.supportEmail}</span>
                      </a>
                    </p>
                  )}
                  {contactInfo.gstNumber && (
                    <p className="inline-flex items-center gap-2 font-mono text-[11px] bg-sand border border-stonewarm px-2.5 py-1 rounded">
                      <i className="fa-solid fa-file-invoice text-[#431067]" aria-hidden="true" />
                      <span>GSTIN: {contactInfo.gstNumber}</span>
                    </p>
                  )}
                  {safeMapUrl && (
                    <p>
                      <a
                        href={safeMapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#431067] hover:underline"
                      >
                        <i className="fa-solid fa-map-location-dot" aria-hidden="true" />
                        <span>Open Store Location on Google Maps</span>
                      </a>
                    </p>
                  )}
                </>
              ) : (
                <p className="text-stone-500">
                  For order support, return claims, or privacy inquiries, reach out via our official support handles in the footer below.
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-stonewarm flex flex-col gap-2">
              <Link
                to="/customer-login?tab=register"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
              >
                <i className="fa-solid fa-user-plus text-[11px] text-gold-soft" aria-hidden="true" />
                <span>Customer Sign In / Register</span>
              </Link>
              <Link
                to="/account-deletion"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#431067] bg-ivory hover:bg-sand border border-stonewarm rounded-lg transition-colors"
              >
                <i className="fa-solid fa-user-xmark text-[11px]" aria-hidden="true" />
                <span>Account &amp; Data Deletion</span>
              </Link>
              <Link
                to="/"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/60 border border-stonewarm rounded-lg transition-colors"
              >
                <i className="fa-solid fa-arrow-left text-[11px]" aria-hidden="true" />
                <span>Back to Collection</span>
              </Link>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
};
