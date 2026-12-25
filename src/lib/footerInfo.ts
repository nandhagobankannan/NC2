import type { StoreFooterInfo, StoreSocialLinks } from '../types/store';

export const STORE_FOOTER_INFO_KEY = 'neydhal_store_footer_info_v1';
export const STORE_SOCIAL_LINKS_KEY = 'ananta_couture_social_links_v1';
export const STORE_WHATSAPP_KEY = 'ananta_couture_whatsapp_v1';
export const STORE_SYNC_CHANNEL_NAME = 'ananta_couture_sync';

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

function safeReadStorage(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function safeWriteStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

export function sanitizeFooterUrl(raw: unknown): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function sanitizeFooterEmail(raw: unknown): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^mailto:/i, '')
    .replace(/[\s<>'"]/g, '');
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned) ? cleaned.slice(0, 160) : '';
}

export function sanitizeFooterPhone(raw: unknown): string {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^\d+\-()\s]/g, '')
    .trim()
    .slice(0, 40);
}

export function normalizeFooterInfo(raw: unknown): StoreFooterInfo {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const gstRaw = String(obj.gstNumber ?? obj.gstin ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .slice(0, 15);
  return {
    address: String(obj.address || '')
      .replace(/\r\n/g, '\n')
      .trim()
      .slice(0, 320),
    phone: sanitizeFooterPhone(obj.phone),
    supportEmail: sanitizeFooterEmail(obj.supportEmail ?? obj.email),
    gstNumber: GSTIN_PATTERN.test(gstRaw) ? gstRaw : '',
    googleMapsUrl: sanitizeFooterUrl(obj.googleMapsUrl ?? obj.mapsUrl),
  };
}

export function hasAnyFooterInfo(info: StoreFooterInfo | null | undefined): boolean {
  if (!info) return false;
  return Boolean(
    info.address || info.phone || info.supportEmail || info.gstNumber || info.googleMapsUrl
  );
}

export function readLocalFooterInfo(): StoreFooterInfo {
  const raw = safeReadStorage(STORE_FOOTER_INFO_KEY);
  if (!raw) return normalizeFooterInfo({});
  try {
    return normalizeFooterInfo(JSON.parse(raw));
  } catch {
    return normalizeFooterInfo({});
  }
}

export function writeLocalFooterInfo(raw: unknown): StoreFooterInfo {
  const normalized = normalizeFooterInfo(raw);
  safeWriteStorage(STORE_FOOTER_INFO_KEY, JSON.stringify(normalized));
  return normalized;
}

export function normalizeSocialWhatsappDigits(raw: unknown): string {
  let candidate = String(raw || '').trim();
  if (!candidate) return '';
  const urlPhoneMatch = candidate.match(/(?:[?&]phone=|wa\.me\/)([\d+\-\s]+)/i);
  if (urlPhoneMatch && urlPhoneMatch[1]) candidate = urlPhoneMatch[1];
  let digits = candidate.replace(/[^\d]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : '';
}

export function normalizeFooterSocialLinks(
  raw: unknown,
  fallbackWa?: unknown
): StoreSocialLinks {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const waDigits = normalizeSocialWhatsappDigits(obj.whatsapp || fallbackWa || '');
  return {
    facebook: sanitizeFooterUrl(obj.facebook),
    instagram: sanitizeFooterUrl(obj.instagram),
    youtube: sanitizeFooterUrl(obj.youtube),
    gmail: sanitizeFooterEmail(obj.gmail),
    whatsapp: waDigits,
  };
}

export function hasAnyFooterSocialLink(links: StoreSocialLinks | null | undefined): boolean {
  if (!links) return false;
  return Boolean(links.youtube || links.instagram || links.facebook || links.gmail || links.whatsapp);
}

export function readLocalSocialLinks(): StoreSocialLinks {
  const rawSocial = safeReadStorage(STORE_SOCIAL_LINKS_KEY);
  const savedWa = safeReadStorage(STORE_WHATSAPP_KEY);
  let parsed: unknown = {};
  if (rawSocial) {
    try {
      parsed = JSON.parse(rawSocial) || {};
    } catch {
      parsed = {};
    }
  }
  return normalizeFooterSocialLinks(parsed, savedWa);
}

export function writeLocalSocialLinks(
  rawSocialLinks: unknown,
  authoritative: boolean
): StoreSocialLinks {
  const normalized = normalizeFooterSocialLinks(rawSocialLinks, '');
  if (hasAnyFooterSocialLink(normalized) || authoritative) {
    safeWriteStorage(STORE_SOCIAL_LINKS_KEY, JSON.stringify(normalized));
    if (normalized.whatsapp) {
      safeWriteStorage(STORE_WHATSAPP_KEY, normalized.whatsapp);
    }
    return normalized;
  }
  return readLocalSocialLinks();
}
