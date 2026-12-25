import React, { useEffect, useState } from 'react';
import { BRAND_LOGO_URL } from '../lib/api';
import {
  STAFF_BEARER_KEY,
  createOAuthClientChallenge,
  portalApiJson,
  usePortalPageMeta,
  writePortalToken,
} from '../lib/portalAuth';

interface AuthStatusResponse {
  authenticated?: boolean;
}

interface LoginResponse {
  token?: string;
}

interface OAuthUrlResponse {
  url: string;
  state?: string;
  challengeToken?: string;
}

export const StaffLoginPage: React.FC = () => {
  usePortalPageMeta('Staff Portal Sign In — Neydhal Clothing');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [cookieBlockedTarget, setCookieBlockedTarget] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const status = await portalApiJson<AuthStatusResponse>(
          STAFF_BEARER_KEY,
          '/api/staff/auth/status',
          'GET'
        );
        if (active && status.authenticated) {
          window.location.replace('/admin.html?portal=staff');
        }
      } catch {
        // Stay on sign-in screen
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg('');
    setCookieBlockedTarget(null);
    setSubmitting(true);
    try {
      const data = await portalApiJson<LoginResponse>(
        STAFF_BEARER_KEY,
        '/api/staff/auth/login',
        'POST',
        { username: username.trim(), password }
      );
      if (data?.token) writePortalToken(STAFF_BEARER_KEY, data.token);
      window.location.replace('/admin.html?portal=staff');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setCookieBlockedTarget(null);

    const w = 520;
    const h = 640;
    const left = Math.max(0, Math.round((window.screen.width - w) / 2));
    const top = Math.max(0, Math.round((window.screen.height - h) / 2));
    const popup = window.open(
      '',
      'neydhal_staff_google_oauth',
      `width=${w},height=${h},left=${left},top=${top}`
    );
    if (!popup) {
      setErrorMsg('Please allow pop-ups in your browser to sign in with Google.');
      return;
    }

    let done = false;
    let poll: number | null = null;
    let pendingChallenge: {
      state: string;
      clientNonce: string;
      challengeToken: string;
    } | null = null;

    const cleanup = () => {
      window.removeEventListener('message', onMsg);
      if (poll !== null) {
        window.clearInterval(poll);
        poll = null;
      }
    };

    const onMsg = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== popup) return;
      const msg = event.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'OAUTH_CHALLENGE_REQUEST') {
        if (
          pendingChallenge &&
          msg.state === pendingChallenge.state &&
          pendingChallenge.clientNonce &&
          pendingChallenge.challengeToken
        ) {
          try {
            popup.postMessage(
              {
                type: 'OAUTH_CHALLENGE_RESPONSE',
                state: pendingChallenge.state,
                clientNonce: pendingChallenge.clientNonce,
                challengeToken: pendingChallenge.challengeToken,
              },
              window.location.origin
            );
          } catch {
            // ignore closed popup
          }
        }
        return;
      }

      if (msg.type === 'OAUTH_AUTH_SUCCESS' && msg.role === 'staff') {
        done = true;
        cleanup();
        if (typeof msg.handoffCode === 'string' && msg.handoffCode) {
          try {
            const exchanged = await portalApiJson<LoginResponse>(
              STAFF_BEARER_KEY,
              '/api/auth/exchange-handoff',
              'POST',
              { handoffCode: msg.handoffCode }
            );
            if (exchanged?.token) writePortalToken(STAFF_BEARER_KEY, exchanged.token);
          } catch {
            // fall through to status check
          }
        }
        try {
          const status = await portalApiJson<AuthStatusResponse>(
            STAFF_BEARER_KEY,
            '/api/staff/auth/status',
            'GET'
          );
          if (status.authenticated) {
            window.location.replace('/admin.html?portal=staff');
            return;
          }
        } catch {
          // fall through to cookie-blocked notice
        }
        setCookieBlockedTarget('/admin.html?portal=staff');
      } else if (msg.type === 'OAUTH_AUTH_ERROR') {
        done = true;
        cleanup();
        setErrorMsg(
          typeof msg.error === 'string' && msg.error
            ? msg.error
            : 'Google sign-in is not authorized for this account.'
        );
      }
    };

    window.addEventListener('message', onMsg);

    try {
      const pair = await createOAuthClientChallenge().catch(() => null);
      const urlEndpoint =
        '/api/staff/auth/google/url' +
        (pair ? `?challenge=${encodeURIComponent(pair.challenge)}` : '');
      const data = await portalApiJson<OAuthUrlResponse>(STAFF_BEARER_KEY, urlEndpoint, 'GET');
      if (pair && data.state && data.challengeToken) {
        pendingChallenge = {
          state: data.state,
          clientNonce: pair.clientNonce,
          challengeToken: data.challengeToken,
        };
      }
      popup.location.href = data.url;
    } catch (err) {
      cleanup();
      try {
        popup.close();
      } catch {
        // ignore close error
      }
      setErrorMsg(err instanceof Error ? err.message : 'Could not initiate Google Sign-In.');
      return;
    }

    poll = window.setInterval(async () => {
      if (!popup.closed) return;
      cleanup();
      if (done) return;
      try {
        const status = await portalApiJson<AuthStatusResponse>(
          STAFF_BEARER_KEY,
          '/api/staff/auth/status',
          'GET'
        );
        if (status.authenticated) {
          window.location.replace('/admin.html?portal=staff');
        }
      } catch {
        // ignore poll error
      }
    }, 500);
  };

  return (
    <div className="min-h-screen bg-[#FAF7FC] text-[#1B1224] flex flex-col items-center justify-center px-4 py-10 selection:bg-[#431067] selection:text-white">
      <div className="w-full max-w-md bg-white border border-stonewarm rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 bg-[#431067] text-white flex items-center gap-3.5">
          <img
            src={BRAND_LOGO_URL}
            alt="Neydhal Clothing"
            className="w-14 h-14 rounded-full bg-white p-1 object-contain shrink-0 ring-2 ring-gold-soft/85 shadow-md"
          />
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-gold-soft font-semibold">
              Neydhal Operations
            </p>
            <h1 className="font-display text-2xl font-semibold">Staff Sign In</h1>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {(errorMsg || cookieBlockedTarget) && (
            <p
              id="staff-login-error"
              role="alert"
              className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5"
            >
              {cookieBlockedTarget ? (
                <>
                  Google Sign-In succeeded, but your browser is blocking third-party cookies inside
                  this preview frame. Allow third-party cookies or{' '}
                  <a
                    href={cookieBlockedTarget}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-semibold text-[#431067]"
                  >
                    open Staff Portal in a new tab
                  </a>
                </>
              ) : (
                errorMsg
              )}
            </p>
          )}

          <form id="staff-login-form" onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="staff-username" className="block text-xs font-semibold text-stone-800 mb-1">
                Staff Username *
              </label>
              <input
                id="staff-username"
                type="text"
                required
                autoComplete="username"
                placeholder="Enter staff username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
              />
            </div>
            <div>
              <label htmlFor="staff-password" className="block text-xs font-semibold text-stone-800 mb-1">
                Password *
              </label>
              <input
                id="staff-password"
                type="password"
                required
                autoComplete="current-password"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
              />
            </div>
            <button
              id="staff-submit-btn"
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              {submitting ? 'Signing In…' : 'Sign In to Console'}
            </button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-stonewarm" />
            <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
              Or
            </span>
            <div className="flex-grow border-t border-stonewarm" />
          </div>

          <button
            id="staff-google-btn"
            type="button"
            onClick={() => void handleGoogleSignIn()}
            className="w-full py-2.5 px-4 text-sm font-semibold text-stone-800 bg-white hover:bg-sand/60 border border-stonewarm rounded-lg shadow-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Sign in with Google</span>
          </button>

          <p className="text-[11px] text-center text-stone-500">
            Use your assigned staff credentials or authorized Google account.
          </p>
        </div>
      </div>
    </div>
  );
};
