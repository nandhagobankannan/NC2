import type { CustomerNotificationItem } from '../types/store';
import { safeImageUrl } from './api';

export type NotificationCategory = 'order' | 'new_stock' | 'restock' | 'out_of_stock' | 'notice';
export type NotificationFilter = 'all' | NotificationCategory;

export interface NormalizedNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  message: string;
  productId: string | null;
  productSku: string | null;
  productImage: string | null;
  targetUrl: string;
  createdAt: string;
  stage?: string;
  orderId?: string;
  orderNumber?: string;
}

// Legacy-compatible storage keys so seen/cleared/sound prefs carry over seamlessly
export const NOTIF_STORAGE_KEYS = {
  SEEN_AT: 'neydhal_customer_notif_seen_at_v1',
  CLEARED_AT: 'neydhal_customer_notif_cleared_at_v1',
  SOUND: 'neydhal_customer_notif_sound_v1',
  ORDER_SEEN_PREFIX: 'neydhal_order_notif_seen_at_v1:',
  ORDER_CLEARED_PREFIX: 'neydhal_order_notif_cleared_at_v1:',
} as const;

export const NOTIF_PREFS_EVENT = 'nc:notif-prefs-changed';

export function readNumericPref(key: string): number {
  try {
    const raw = Number(window.localStorage.getItem(key) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function writeNumericPref(key: string, value: number): void {
  try {
    window.localStorage.setItem(key, String(Math.max(0, Math.floor(value))));
  } catch {
    // ignore storage quota errors
  }
}

export function readSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(NOTIF_STORAGE_KEYS.SOUND) !== 'off';
  } catch {
    return true;
  }
}

export function writeSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(NOTIF_STORAGE_KEYS.SOUND, enabled ? 'on' : 'off');
  } catch {
    // ignore storage quota errors
  }
}

export function emitNotifPrefsChanged(): void {
  try {
    window.dispatchEvent(new CustomEvent(NOTIF_PREFS_EVENT));
  } catch {
    // ignore event errors
  }
}

function stripPieceCountFromMessage(message: string, title: string): string {
  const trimmed = String(message || '').trim();
  if (!trimmed) return '';
  if (/\s*[—–-]\s*\d+\s+pieces?\s+available\s+now\.?$/i.test(trimmed)) {
    const replacement =
      String(title || '').toLowerCase().startsWith('back in stock')
        ? ' is back in stock now.'
        : ' has been restocked and is available now.';
    return trimmed.replace(/\s*[—–-]\s*\d+\s+pieces?\s+available\s+now\.?$/i, replacement);
  }
  return trimmed;
}

function sanitizeCustomerTarget(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s || s.startsWith('//') || s.startsWith('/admin')) return '/';
  if (s.startsWith('/')) return s;
  return '/';
}

export function sanitizeOrderTarget(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (s.startsWith('/my-orders') && !s.startsWith('//')) return s;
  return '/my-orders';
}

export function normalizePublicNotifications(
  list: CustomerNotificationItem[]
): NormalizedNotification[] {
  if (!Array.isArray(list)) return [];
  const seenIds = new Set<string>();
  const out: NormalizedNotification[] = [];

  for (const rec of list) {
    if (!rec || typeof rec !== 'object') continue;
    const id = String(rec.id || '').trim();
    const title = String(rec.title || '').trim();
    let cat = String(rec.category || rec.type || '').toLowerCase();
    if (cat !== 'new_stock' && cat !== 'restock' && cat !== 'out_of_stock' && cat !== 'notice') {
      cat = 'notice';
    }
    const titleLower = title.toLowerCase();
    if (
      cat === 'restock' &&
      (titleLower.startsWith('out of stock') || titleLower.startsWith('size out of stock'))
    ) {
      cat = 'out_of_stock';
    }
    const message = stripPieceCountFromMessage(rec.message, title);
    if (!id || !title || !message || seenIds.has(id)) continue;
    seenIds.add(id);

    const productId = rec.productId ? String(rec.productId).trim() : null;
    const productSku = rec.productSku ? String(rec.productSku).trim() : null;
    const rawImg = safeImageUrl(rec.productImage || rec.imageUrl || '');
    const productImage = rawImg && !rawImg.startsWith('data:image/') ? rawImg : null;
    const defaultTarget = productId
      ? `/product?id=${encodeURIComponent(productId)}`
      : productSku
        ? `/product?sku=${encodeURIComponent(productSku)}`
        : '/';
    const targetUrl = sanitizeCustomerTarget(rec.targetUrl || defaultTarget);

    out.push({
      id,
      category: cat as NotificationCategory,
      title,
      message,
      productId,
      productSku,
      productImage,
      targetUrl,
      createdAt: String(rec.createdAt || new Date().toISOString()),
    });
  }

  out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Deduplicate stock alerts per product keeping newest event
  const seenProducts = new Set<string>();
  const reconciled: NormalizedNotification[] = [];
  for (const item of out) {
    if (item.category !== 'notice') {
      const prodKey = item.productId
        ? `id:${item.productId}`
        : item.productSku
          ? `sku:${item.productSku.toUpperCase()}`
          : '';
      if (prodKey) {
        if (seenProducts.has(prodKey)) continue;
        seenProducts.add(prodKey);
      }
    }
    reconciled.push(item);
  }
  return reconciled.slice(0, 50);
}

export function normalizeOrderNotifications(list: unknown[]): NormalizedNotification[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: NormalizedNotification[] = [];

  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const id = String(rec.id || '').trim();
    const title = String(rec.title || '').trim();
    const message = String(rec.message || '').trim();
    if (!id || !title || !message || seen.has(id)) continue;
    seen.add(id);

    const rawImg = safeImageUrl(typeof rec.productImage === 'string' ? rec.productImage : '');
    out.push({
      id,
      category: 'order',
      stage: String(rec.stage || 'Order Update').trim(),
      orderId: rec.orderId ? String(rec.orderId) : '',
      orderNumber: rec.orderNumber ? String(rec.orderNumber) : '',
      title,
      message,
      productId: null,
      productSku: null,
      productImage: rawImg && !rawImg.startsWith('data:image/') ? rawImg : null,
      targetUrl: sanitizeOrderTarget(typeof rec.targetUrl === 'string' ? rec.targetUrl : ''),
      createdAt: String(rec.createdAt || new Date().toISOString()),
    });
  }

  out.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return out.slice(0, 40);
}

export function filterAfterTimestamp(
  list: NormalizedNotification[],
  clearedAtMs: number
): NormalizedNotification[] {
  if (!clearedAtMs || clearedAtMs <= 0) return list;
  return list.filter((item) => {
    const ts = new Date(item.createdAt).getTime();
    return !Number.isFinite(ts) || ts > clearedAtMs;
  });
}

export function countUnreadAfterTimestamp(
  list: NormalizedNotification[],
  seenAtMs: number
): number {
  let count = 0;
  for (const item of list) {
    const ts = new Date(item.createdAt).getTime();
    if (Number.isFinite(ts) && ts > seenAtMs) count += 1;
  }
  return count;
}

export function getCategoryLabel(cat: NotificationCategory): string {
  if (cat === 'order') return 'Order Update';
  if (cat === 'new_stock') return 'New Stock';
  if (cat === 'restock') return 'Restock Alert';
  if (cat === 'out_of_stock') return 'Out of Stock';
  return 'Notice Board';
}

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  try {
    return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return 'Earlier';
  }
}

let sharedAudioCtx: AudioContext | null = null;
let lastChimeAt = 0;

export function playNotificationChime(force = false): void {
  if (!force && !readSoundEnabled()) return;
  const now = Date.now();
  if (!force && now - lastChimeAt < 900) return;
  lastChimeAt = now;

  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
    const ctx = sharedAudioCtx;

    const playSequence = () => {
      const t0 = ctx.currentTime + 0.02;
      const strikes = [
        { freq: 1174.66, offset: 0, dur: 0.42, gain: 0.1 }, // D6
        { freq: 1567.98, offset: 0.14, dur: 0.52, gain: 0.11 }, // G6
      ];
      for (const s of strikes) {
        const start = t0 + s.offset;
        const osc = ctx.createOscillator();
        const harm = ctx.createOscillator();
        const g1 = ctx.createGain();
        const g2 = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(s.freq, start);
        harm.type = 'triangle';
        harm.frequency.setValueAtTime(s.freq * 2.0, start);
        g1.gain.setValueAtTime(0.0001, start);
        g1.gain.exponentialRampToValueAtTime(s.gain, start + 0.012);
        g1.gain.exponentialRampToValueAtTime(0.0001, start + s.dur);
        g2.gain.setValueAtTime(0.0001, start);
        g2.gain.exponentialRampToValueAtTime(s.gain * 0.22, start + 0.008);
        g2.gain.exponentialRampToValueAtTime(0.0001, start + s.dur * 0.5);
        osc.connect(g1);
        harm.connect(g2);
        g1.connect(ctx.destination);
        g2.connect(ctx.destination);
        osc.start(start);
        harm.start(start);
        osc.stop(start + s.dur + 0.03);
        harm.stop(start + s.dur + 0.03);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(playSequence).catch(() => {});
    } else {
      playSequence();
    }
  } catch {
    // ignore Web Audio restrictions
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isLegacyRoutePath(targetUrl: string): boolean {
  const clean = targetUrl.split('?')[0].split('#')[0].toLowerCase();
  return (
    clean.startsWith('/staff') ||
    clean.startsWith('/admin')
  );
}
