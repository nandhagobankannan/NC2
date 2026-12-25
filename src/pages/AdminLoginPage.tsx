import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BRAND_LOGO_URL } from '../lib/api';
import {
  ADMIN_BEARER_KEY,
  createOAuthClientChallenge,
  portalApiJson,
  usePortalPageMeta,
  writePortalToken,
} from '../lib/portalAuth';

type AdminGateMode = 'loading' | 'setup' | 'login' | 'reset';

interface AdminStatusResponse {
  authenticated?: boolean;
  needsSetup?: boolean;
}

interface TokenResponse {
  token?: string;
}

interface OAuthUrlResponse {
  url: string;
  state?: string;
  challengeToken?: string;
}

export const AdminLoginPage: React.FC = () => {
  usePortalPageMeta('Admin Sign In — Neydhal Clothing');

  const [mode, setMode] = useState<AdminGateMode>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [cookieBlockedTarget, setCookieBlockedTarget] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Setup state
  const [setupUsername, setSetupUsername] = useState('');
  const [setupGoogle, setSetupGoogle] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupPasscode, setSetupPasscode] = useState('');

  // Login state
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Reset state
  const [resetUsername, setResetUsername] = useState('');
  const [resetPasscode, setResetPasscode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const status = await portalApiJson<AdminStatusResponse>(
          ADMIN_BEARER_KEY,
          '/api/admin/auth/status',
          'GET'
        );
        if (!active) return;
        if (status.authenticated) {
          window.location.replace('/admin.html');
          return;
        }
        setMode(status.needsSetup ? 'setup' : 'login');
      } catch {
        if (active) setMode('login');
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const clearMessages = () => {
    setErrorMsg('');
    setSuccessMsg('');
    setCookieBlockedTarget(null);
  };

  const handleSetupSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearMessages();
    setSubmitting(true);
    try {
      const data = await portalApiJson<TokenResponse>(
        ADMIN_BEARER_KEY,
        '/api/admin/auth/setup',
        'POST',
        {
          username: setupUsername.trim(),
          googleEmail: setupGoogle.trim(),
          password: setupPassword,
          resetPasscode: setupPasscode.trim(),
        }
      );
      if (data?.token) writePortalToken(ADMIN_BEARER_KEY, data.token);
      window.location.replace('/admin.html');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not complete setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearMessages();
    setSubmitting(true);
    try {
      const data = await portalApiJson<TokenResponse>(
        ADMIN_BEARER_KEY,
        '/api/admin/auth/login',
        'POST',
        {
          username: loginUsername.trim(),
          password: loginPassword,
        }
      );
      if (data?.token) writePortalToken(ADMIN_BEARER_KEY, data.token);
      window.location.replace('/admin.html');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearMessages();
    setSubmitting(true);
    const uname = resetUsername.trim();
    try {
      await portalApiJson(ADMIN_BEARER_KEY, '/api/admin/auth/reset-password', 'POST', {
        username: uname,
        resetPasscode: resetPasscode.trim(),
        newPassword: resetNewPassword,
      });
      setLoginUsername(uname);
      setLoginPassword('');
      setResetUsername('');
      setResetPasscode('');
      setResetNewPassword('');
      setMode('login');
      setSuccessMsg('Password reset successfully. Please sign in.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    clearMessages();
    const w = 520;
    const h = 640;
    const left = Math.max(0, Math.round((window.screen.width - w) / 2));
    const top = Math.max(0, Math.round((window.screen.height - h) / 2));
    const popup = window.open(
      '',
      'neydhal_admin_google_oauth',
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

      if (msg.type === 'OAUTH_AUTH_SUCCESS' && msg.role === 'admin') {
        done = true;
        cleanup();
        if (typeof msg.handoffCode === 'string' && msg.handoffCode) {
          try {
            const exchanged = await portalApiJson<TokenResponse>(
              ADMIN_BEARER_KEY,
              '/api/auth/exchange-handoff',
              'POST',
              { handoffCode: msg.handoffCode }
            );
            if (exchanged?.token) writePortalToken(ADMIN_BEARER_KEY, exchanged.token);
          } catch {
            // fall through to status check
          }
        }
        try {
          const status = await portalApiJson<AdminStatusResponse>(
            ADMIN_BEARER_KEY,
            '/api/admin/auth/status',
            'GET'
          );
          if (status.authenticated) {
            window.location.replace('/admin.html');
            return;
          }
        } catch {
          // fall through to cookie-blocked notice
        }
        setSuccessMsg('');
        setCookieBlockedTarget('/admin.html');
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
        '/api/admin/auth/google/url' +
        (pair ? `?challenge=${encodeURIComponent(pair.challenge)}` : '');
      const data = await portalApiJson<OAuthUrlResponse>(ADMIN_BEARER_KEY, urlEndpoint, 'GET');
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
      setErrorMsg(err instanceof Error ? err.message : 'Could not start Google Sign-In.');
      return;
    }

    poll = window.setInterval(async () => {
      if (!popup.closed) return;
      cleanup();
      if (done) return;
      try {
        const status = await portalApiJson<AdminStatusResponse>(
          ADMIN_BEARER_KEY,
          '/api/admin/auth/status',
          'GET'
        );
        if (status.authenticated) {
          window.location.replace('/admin.html');
        }
      } catch {
        // ignore poll error
      }
    }, 500);
  };

  const title =
    mode === 'setup'
      ? 'Permanent Admin Setup'
      : mode === 'reset'
        ? 'Reset Admin Password'
        : 'Admin Sign In';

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
              Neydhal Clothing
            </p>
            <h1 id="admin-gate-title" className="font-display text-2xl font-semibold">
              {title}
            </h1>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {mode === 'loading' && (
            <div id="admin-gate-loading" className="py-8 text-center space-y-2">
              <i className="fa-solid fa-spinner fa-spin text-xl text-[#431067]" aria-hidden="true" />
              <p className="text-xs font-medium text-stone-600">Checking session…</p>
            </div>
          )}

          {(errorMsg || cookieBlockedTarget) && (
            <p
              id="admin-gate-error"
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
                    open Admin Console in a new tab
                  </a>
                </>
              ) : (
                errorMsg
              )}
            </p>
          )}

          {successMsg && (
            <p
              id="admin-gate-success"
              role="status"
              className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5"
            >
              {successMsg}
            </p>
          )}

          {mode === 'setup' && (
            <form id="admin-setup-form" onSubmit={handleSetupSubmit} className="space-y-3.5">
              <div className="bg-sand/70 border border-stonewarm rounded-lg px-3.5 py-2.5 text-xs text-stone-700">
                Configure your permanent admin username, password, Google account for Google Sign-In,
                and a password reset passcode.
              </div>
              <div>
                <label htmlFor="setup-username" className="block text-xs font-semibold text-stone-800 mb-1">
                  Permanent Admin Username *
                </label>
                <input
                  id="setup-username"
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="e.g. admin"
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label htmlFor="setup-google" className="block text-xs font-semibold text-stone-800 mb-1">
                  Permanent Admin Google Email / ID{' '}
                  <span className="font-normal text-stone-500">(for Google Sign-In)</span>
                </label>
                <input
                  id="setup-google"
                  type="text"
                  autoComplete="email"
                  placeholder="owner@gmail.com"
                  value={setupGoogle}
                  onChange={(e) => setSetupGoogle(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label htmlFor="setup-password" className="block text-xs font-semibold text-stone-800 mb-1">
                  Password (min 6 chars) *
                </label>
                <input
                  id="setup-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  placeholder="Create admin password"
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label htmlFor="setup-passcode" className="block text-xs font-semibold text-stone-800 mb-1">
                  Password Reset Passcode (min 4 chars) *
                </label>
                <input
                  id="setup-passcode"
                  type="password"
                  required
                  autoComplete="off"
                  placeholder="Secret passcode for password reset"
                  value={setupPasscode}
                  onChange={(e) => setSetupPasscode(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                {submitting ? 'Saving…' : 'Save & Open Admin Console'}
              </button>
            </form>
          )}

          {mode === 'login' && (
            <div id="admin-login-section" className="space-y-4">
              <form id="admin-login-form" onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div>
                  <label htmlFor="login-username" className="block text-xs font-semibold text-stone-800 mb-1">
                    Admin Username *
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    required
                    autoComplete="username"
                    placeholder="Enter admin username"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-stone-800 mb-1">
                    Password *
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  {submitting ? 'Signing In…' : 'Sign In to Admin Console'}
                </button>
              </form>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-stonewarm" />
                <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                  Or
                </span>
                <div className="flex-grow border-t border-stonewarm" />
              </div>

              <button
                id="admin-google-btn"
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

              <div className="pt-1 text-center">
                <button
                  id="goto-reset-btn"
                  type="button"
                  onClick={() => {
                    clearMessages();
                    setMode('reset');
                  }}
                  className="text-xs font-medium text-[#431067] hover:underline underline-offset-2 cursor-pointer"
                >
                  Forgot password? Reset with Passcode
                </button>
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <form id="admin-reset-form" onSubmit={handleResetSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="reset-username" className="block text-xs font-semibold text-stone-800 mb-1">
                  Admin Username *
                </label>
                <input
                  id="reset-username"
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="Enter admin username"
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label htmlFor="reset-passcode" className="block text-xs font-semibold text-stone-800 mb-1">
                  Password Reset Passcode *
                </label>
                <input
                  id="reset-passcode"
                  type="password"
                  required
                  autoComplete="off"
                  placeholder="Enter reset passcode"
                  value={resetPasscode}
                  onChange={(e) => setResetPasscode(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-semibold text-stone-800 mb-1"
                >
                  New Password (min 6 chars) *
                </label>
                <input
                  id="reset-new-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  placeholder="Enter new password"
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                {submitting ? 'Resetting…' : 'Reset Admin Password'}
              </button>
              <div className="pt-1 text-center">
                <button
                  id="back-to-login-btn"
                  type="button"
                  onClick={() => {
                    clearMessages();
                    setMode('login');
                  }}
                  className="text-xs font-medium text-stone-600 hover:text-[#431067] hover:underline underline-offset-2 cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          <div className="pt-3 border-t border-stonewarm/80 text-center">
            <Link
              to="/"
              className="text-xs font-medium text-stone-600 hover:text-[#431067] underline underline-offset-2"
            >
              &larr; Return to Storefront
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
