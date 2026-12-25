import type {
  AdminConsoleRole,
  AdminConsoleSession,
  AdminPermissionsMap,
  AdminTabKey,
} from './adminTypes';

export const ADMIN_BEARER_KEY = 'nc_admin_bearer_v1';
export const STAFF_BEARER_KEY = 'nc_staff_bearer_v1';
export const CONSOLE_PORTAL_KEY = 'nc_console_portal';
export const ADMIN_SOUND_PREF_KEY = 'ananta_couture_admin_alert_sound_v1';
export const ADMIN_NOTIFS_STORAGE_KEY = 'ananta_couture_admin_notifications_v1';

export function getPortalHintFromSession(): AdminConsoleRole {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = params.get('portal');
    if (p === 'staff' || p === 'admin') return p;
    const stored = window.sessionStorage.getItem(CONSOLE_PORTAL_KEY);
    if (stored === 'staff' || stored === 'admin') return stored;
  } catch {
    // ignore storage errors
  }
  return 'admin';
}

export function getPortalLoginUrl(role?: AdminConsoleRole): string {
  const effective = role || getPortalHintFromSession();
  return effective === 'staff' ? '/staff-login' : '/admin-login';
}

export function readConsoleBearerToken(roleHint?: AdminConsoleRole): string {
  try {
    const adminTok = window.sessionStorage.getItem(ADMIN_BEARER_KEY) || '';
    const staffTok = window.sessionStorage.getItem(STAFF_BEARER_KEY) || '';
    const preferStaff = (roleHint || getPortalHintFromSession()) === 'staff';
    return preferStaff ? staffTok || adminTok : adminTok || staffTok;
  } catch {
    return '';
  }
}

export function clearConsoleBearerTokens(): void {
  try {
    window.sessionStorage.removeItem(ADMIN_BEARER_KEY);
    window.sessionStorage.removeItem(STAFF_BEARER_KEY);
  } catch {
    // ignore storage errors
  }
}

export interface AdminApiError extends Error {
  status?: number;
  isAuthError?: boolean;
}

export interface AdminApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  fresh?: boolean;
  roleHint?: AdminConsoleRole;
  onUnauthorized?: () => void;
}

export async function adminApiRequest<T = Record<string, unknown>>(
  url: string,
  options: AdminApiOptions = {}
): Promise<T> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = { ...(options.headers || {}) };
  const bearerToken = readConsoleBearerToken(options.roleHint);
  if (bearerToken && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'include',
      cache:
        method === 'GET'
          ? options.fresh || url.includes('fresh=1')
            ? 'no-store'
            : 'no-cache'
          : 'no-store',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Could not reach the server API. Check your internet connection and try again.');
  }

  const rawText = await res.text().catch(() => '');
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    let errMsg = typeof data.error === 'string' && data.error ? data.error : '';
    if (!errMsg) {
      if (res.status === 404) {
        errMsg = 'Server API endpoint not found (HTTP 404).';
      } else if (res.status >= 500) {
        errMsg = `Server API error (HTTP ${res.status}).`;
      } else {
        errMsg = `Request failed (HTTP ${res.status}).`;
      }
    }
    const err = new Error(errMsg) as AdminApiError;
    err.status = res.status;
    if (
      res.status === 401 &&
      !url.startsWith('/api/admin/auth/') &&
      !url.startsWith('/api/staff/auth/') &&
      url !== '/api/admin/console-session'
    ) {
      err.isAuthError = true;
      clearConsoleBearerTokens();
      options.onUnauthorized?.();
    }
    throw err;
  }

  return data as T;
}

export function hasAdminPerm(
  session: AdminConsoleSession | null,
  featureKey: string,
  mode: 'view' | 'write' = 'view'
): boolean {
  if (!session) return false;
  if (session.role === 'admin' && session.isPermanent) return true;
  const perms: AdminPermissionsMap = session.permissions || {};
  const entry = perms[featureKey];
  if (!entry) return false;
  if (mode === 'write') return Boolean(entry.write);
  return Boolean(entry.view || entry.write);
}

export function isAdminTabAllowed(
  session: AdminConsoleSession | null,
  tabName: AdminTabKey
): boolean {
  if (!session) return false;
  if (session.role === 'admin' && session.isPermanent) return true;
  if (tabName === 'staff-buckets') return hasAdminPerm(session, 'staff_buckets', 'view');
  if (tabName === 'inventory') return hasAdminPerm(session, 'inventory', 'view');
  if (tabName === 'offers') return hasAdminPerm(session, 'offers', 'view');
  if (tabName === 'analytics') return hasAdminPerm(session, 'analytics', 'view');
  if (tabName === 'manual-invoices') {
    return hasAdminPerm(session, 'analytics', 'view') || hasAdminPerm(session, 'staff_buckets', 'view');
  }
  if (tabName === 'notifications') return hasAdminPerm(session, 'notifications', 'view');
  if (tabName === 'shipping-packaging') return hasAdminPerm(session, 'settings_delivery', 'view');
  if (tabName === 'settings') {
    return (
      hasAdminPerm(session, 'settings_banners', 'view') ||
      hasAdminPerm(session, 'settings_delivery', 'view') ||
      hasAdminPerm(session, 'settings_system', 'view') ||
      hasAdminPerm(session, 'order_deletion', 'view') ||
      hasAdminPerm(session, 'staff_permissions', 'view')
    );
  }
  if (tabName === 'ledger') return hasAdminPerm(session, 'ledger_staffs', 'view');
  return false;
}

export function getFirstAllowedAdminTab(session: AdminConsoleSession | null): AdminTabKey {
  const order: AdminTabKey[] = [
    'notifications',
    'ledger',
    'staff-buckets',
    'inventory',
    'offers',
    'analytics',
    'manual-invoices',
    'shipping-packaging',
    'settings',
  ];
  return order.find((t) => isAdminTabAllowed(session, t)) || 'notifications';
}

export function formatAdminTimestamp(raw?: string | null): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (!Number.isFinite(ts)) return String(raw);
  try {
    return new Date(ts).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return String(raw);
  }
}

export function formatInrPlain(amount: unknown): string {
  const num = Number(amount) || 0;
  return Math.round(num).toLocaleString('en-IN');
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const out = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    out[i] = rawData.charCodeAt(i);
  }
  return out;
}

export function uint8ArrayToUrlBase64(buf: ArrayBuffer | ArrayBufferLike): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function playAdminChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.42);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // ignore Web Audio restrictions
  }
}

export async function adminDownloadFile(
  url: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    fallbackFileName: string;
    roleHint?: AdminConsoleRole;
    onUnauthorized?: () => void;
    openInline?: boolean;
  }
): Promise<string> {
  const method = options.method || 'POST';
  const headers: Record<string, string> = {};
  const bearerToken = readConsoleBearerToken(options.roleHint);
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-Requested-With'] = 'XMLHttpRequest';
  }
  const res = await fetch(url, {
    method,
    credentials: 'include',
    cache: 'no-store',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) {
    if (res.status === 401) {
      clearConsoleBearerTokens();
      options.onUnauthorized?.();
    }
    let msg = `Download failed (HTTP ${res.status}).`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json?.error) msg = json.error;
    } catch {
      // ignore non-json error
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const disp = res.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="?([^";\n]+)"?/i);
  const fileName = (match?.[1] || options.fallbackFileName).trim();
  const blobUrl = URL.createObjectURL(blob);
  if (options.openInline) {
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  } else {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);
  }
  return fileName;
}

export function downloadCsvFile(
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escape = (val: unknown): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

export type OrderStageKey =
  | 'All'
  | 'New'
  | 'Confirmed'
  | 'ToBePacked'
  | 'PackedReady'
  | 'Dispatched'
  | 'Cancelled';

export function getOrderEffectiveStage(order: {
  orderStatus?: string;
  paymentStatus?: string;
  paidAt?: string | null;
  toBePacked?: boolean;
  packedReady?: boolean;
}): Exclude<OrderStageKey, 'All'> {
  const st = String(order.orderStatus || 'New');
  const pay = String(order.paymentStatus || 'Pending');
  const paid = pay === 'Paid' || Boolean(order.paidAt);
  if (st === 'Cancelled' || st === 'Refunded' || pay === 'Refunded') return 'Cancelled';
  if (st === 'Dispatched') return 'Dispatched';
  if (st === 'PackedReady' || Boolean(order.packedReady)) return 'PackedReady';
  if (st === 'ToBePacked' || Boolean(order.toBePacked)) return 'ToBePacked';
  if (paid || st === 'Confirmed' || st === 'Paid') return 'Confirmed';
  return 'New';
}

