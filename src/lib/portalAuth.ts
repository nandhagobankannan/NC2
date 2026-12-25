import { useEffect } from 'react';

export const ADMIN_BEARER_KEY = 'nc_admin_bearer_v1';
export const STAFF_BEARER_KEY = 'nc_staff_bearer_v1';

export function readPortalToken(storageKey: string): string {
  try {
    return window.sessionStorage.getItem(storageKey) || '';
  } catch {
    return '';
  }
}

export function writePortalToken(storageKey: string, value: string): void {
  try {
    if (value) window.sessionStorage.setItem(storageKey, value);
    else window.sessionStorage.removeItem(storageKey);
  } catch {
    // ignore storage errors
  }
}

export async function portalApiJson<T = Record<string, unknown>>(
  storageKey: string,
  url: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown
): Promise<T> {
  const bearer = readPortalToken(storageKey);
  const res = await fetch(url, {
    method,
    credentials: 'include',
    cache: method === 'GET' ? 'no-store' : undefined,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data?.error || 'Request failed');
  }
  return data;
}

export interface OAuthClientChallengePair {
  clientNonce: string;
  challenge: string;
}

export async function createOAuthClientChallenge(): Promise<OAuthClientChallengePair | null> {
  if (!window.crypto || !window.crypto.getRandomValues || !window.crypto.subtle) {
    return null;
  }
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  const clientNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await window.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(clientNonce)
  );
  const challenge = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  return { clientNonce, challenge };
}

export function usePortalPageMeta(title: string): void {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = title;

    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const createdMeta = !robotsMeta;
    const prevRobots = robotsMeta?.getAttribute('content') ?? null;

    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute('content', 'noindex, nofollow');

    return () => {
      document.title = prevTitle;
      if (createdMeta && robotsMeta?.parentNode) {
        robotsMeta.parentNode.removeChild(robotsMeta);
      } else if (robotsMeta && prevRobots !== null) {
        robotsMeta.setAttribute('content', prevRobots);
      }
    };
  }, [title]);
}
