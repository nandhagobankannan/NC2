import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BAG_STORAGE_KEY,
  BAG_SYNCED_CUSTOMER_KEY,
  CUST_BEARER_KEY,
  CUST_PENDING_KEY,
  type CustomerApiError,
  GUEST_BAG_DIRTY_KEY,
  LEGACY_UNMIGRATED_PATHS,
  LOGIN_NEXT_KEY,
  PENDING_CHECKOUT_KEY,
  customerApiRequest,
  readCustToken,
  readLocalGuestBag,
  sanitizeNextTarget,
  writeCustToken,
} from '../lib/customerAuth';
import { createOAuthClientChallenge, usePortalPageMeta } from '../lib/portalAuth';
import type { CustomerProfile } from '../types/store';

interface PendingGoogleProfile {
  email: string;
  name?: string;
  picture?: string;
}

interface ExistingAccountMatch {
  matchType?: string;
  maskedMobile?: string;
  maskedEmail?: string;
  phoneAccount?: { maskedMobile?: string; maskedEmail?: string };
  emailAccount?: { maskedMobile?: string; maskedEmail?: string };
}

interface ErrorBannerState {
  message: string;
  existingAccount?: ExistingAccountMatch | null;
  registeredEmail?: string;
  showSignInAction?: boolean;
  cookieBlocked?: { targetPath: string; label: string } | null;
}

interface PhoneOwnerVerifyState {
  message: string;
  canVerifyWithRecoveryPin: boolean;
  canVerifyWithOrderDetails: boolean;
  requiresExistingGoogleVerification: boolean;
}

interface RebindConflictData {
  rebindToken: string;
  error?: string;
  conflict?: {
    distinctAccountCount?: number;
    matchedByGoogle?: boolean;
    matchedByPhone?: boolean;
  };
  preview?: {
    googleEmail?: string;
    fullName?: string;
    whatsappNumber?: string;
    upiNumber?: string;
    avatarUrl?: string;
  };
}

type PolicyTabKey = 'terms' | 'returns' | 'shipping' | 'privacy';

const POLICY_TAB_TITLES: Record<PolicyTabKey, string> = {
  terms: 'Terms & Conditions',
  returns: 'Return & Refund Policy',
  shipping: 'Shipping & Delivery Policy',
  privacy: 'Privacy Policy',
};

const POLICY_TAB_FIELDS: Record<PolicyTabKey, string> = {
  terms: 'termsAndConditions',
  returns: 'returnAndRefund',
  shipping: 'shippingAndDelivery',
  privacy: 'privacyPolicy',
};

const POLICY_TAB_SHORT_LABELS: Record<PolicyTabKey, string> = {
  terms: 'Terms',
  returns: 'Returns & Refunds',
  shipping: 'Shipping',
  privacy: 'Privacy',
};

const RECOVERY_MAILTO =
  'mailto:support@neydhalclothing.in?subject=Account%20Recovery%20%26%20Sync%20Request&body=Hello%20Neydhal%20Clothing%20Support%2C%0A%0AI%20forgot%20my%20Account%20Recovery%20PIN%20and%20need%20help%20syncing%20with%20my%20old%20account.%0A%0AOld%20Account%20Details%20(Name%20%2F%20Old%20Email%20%2F%20Order%20ID)%3A%20%0AOld%20Phone%20Number%3A%20%0ANew%20Gmail%20ID%20to%20Link%3A%20%0ANew%20Phone%20Number%20to%20Link%20(Optional)%3A%20%0A%0AThank%20you.';

function isHttpsUrl(raw?: string): boolean {
  return Boolean(raw && /^https:\/\//i.test(raw.trim()));
}

function renderPolicyMarkdownBlocks(rawText: string): React.ReactNode[] {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let bullets: string[] = [];
  let keyCounter = 0;

  const flushBullets = () => {
    if (!bullets.length) return;
    const listItems = bullets.map((b, idx) => <li key={idx}>{b}</li>);
    blocks.push(
      <ul key={`ul-${keyCounter++}`} className="list-disc pl-5 space-y-1">
        {listItems}
      </ul>
    );
    bullets = [];
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    if (line.startsWith('## ') || line.startsWith('# ')) {
      flushBullets();
      blocks.push(
        <h3 key={`h-${keyCounter++}`} className="font-display text-sm font-semibold text-[#431067] pt-1">
          {line.replace(/^#+\s*/, '')}
        </h3>
      );
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*•]\s+/, '').trim());
      continue;
    }
    flushBullets();
    blocks.push(<p key={`p-${keyCounter++}`}>{line}</p>);
  }
  flushBullets();
  return blocks;
}

const GoogleIcon: React.FC = () => (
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
);

export const CustomerLoginPage: React.FC = () => {
  usePortalPageMeta('Customer Sign In & Register — Neydhal Clothing');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<'signin' | 'register'>(() =>
    searchParams.get('tab') === 'register' ? 'register' : 'signin'
  );
  const [checkoutBannerText, setCheckoutBannerText] = useState('');
  const [errorBanner, setErrorBanner] = useState<ErrorBannerState | null>(null);
  const [infoMessage, setInfoMessage] = useState('');

  const [pendingGoogle, setPendingGoogle] = useState<PendingGoogleProfile | null>(null);
  const [ownerVerifyToken, setOwnerVerifyToken] = useState('');
  const [phoneOwnerVerify, setPhoneOwnerVerify] = useState<PhoneOwnerVerifyState | null>(null);
  const [ownerInlineError, setOwnerInlineError] = useState('');
  const [ownerRecoveryPin, setOwnerRecoveryPin] = useState('');
  const [ownerOrderNumber, setOwnerOrderNumber] = useState('');
  const [ownerOrderPincode, setOwnerOrderPincode] = useState('');
  const [ownerVerifyBusy, setOwnerVerifyBusy] = useState<'' | 'pin' | 'order'>('');

  const [regFullName, setRegFullName] = useState('');
  const [regWhatsapp, setRegWhatsapp] = useState('');
  const [regRecoveryPin, setRegRecoveryPin] = useState('');
  const [showRegPin, setShowRegPin] = useState(false);
  const [regAcceptPolicies, setRegAcceptPolicies] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [pinRecoveryOpen, setPinRecoveryOpen] = useState(
    () => searchParams.get('tab') !== 'register' && searchParams.get('recovery') === 'pin'
  );
  const [pinRecIdentifier, setPinRecIdentifier] = useState('');
  const [pinRecPin, setPinRecPin] = useState('');
  const [showPinRecPin, setShowPinRecPin] = useState(false);
  const [pinRecNewEmail, setPinRecNewEmail] = useState('');
  const [pinRecNewPhone, setPinRecNewPhone] = useState('');
  const [pinRecError, setPinRecError] = useState('');
  const [pinRecSubmitting, setPinRecSubmitting] = useState(false);

  const [pendingRebind, setPendingRebind] = useState<RebindConflictData | null>(null);
  const [isRebinding, setIsRebinding] = useState(false);
  const [rebindAvatarHidden, setRebindAvatarHidden] = useState(false);

  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyModalTab, setPolicyModalTab] = useState<PolicyTabKey>('terms');
  const [cachedPolicies, setCachedPolicies] = useState<Record<string, unknown> | null>(null);
  const [policyLoading, setPolicyLoading] = useState(false);

  const googleIntentSourceRef = useRef<'default' | 'pin_recovery'>('default');
  const ownerVerifyTokenRef = useRef('');
  const pendingGoogleRef = useRef<PendingGoogleProfile | null>(null);
  const oauthCleanupRef = useRef<(() => void) | null>(null);

  const regFullNameRef = useRef<HTMLInputElement | null>(null);
  const regWhatsappRef = useRef<HTMLInputElement | null>(null);
  const regRecoveryPinRef = useRef<HTMLInputElement | null>(null);
  const regAcceptPoliciesRef = useRef<HTMLInputElement | null>(null);
  const googleSigninBtnRef = useRef<HTMLButtonElement | null>(null);
  const pinRecoveryPanelRef = useRef<HTMLFormElement | null>(null);
  const pinRecIdentifierRef = useRef<HTMLInputElement | null>(null);
  const pinRecPinRef = useRef<HTMLInputElement | null>(null);
  const pinRecNewEmailRef = useRef<HTMLInputElement | null>(null);
  const ownerPinInputRef = useRef<HTMLInputElement | null>(null);
  const ownerOrderNumRef = useRef<HTMLInputElement | null>(null);
  const ownerOrderPinRef = useRef<HTMLInputElement | null>(null);
  const rebindCancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    ownerVerifyTokenRef.current = ownerVerifyToken;
  }, [ownerVerifyToken]);

  useEffect(() => {
    pendingGoogleRef.current = pendingGoogle;
  }, [pendingGoogle]);

  useEffect(() => {
    return () => {
      if (oauthCleanupRef.current) oauthCleanupRef.current();
    };
  }, []);

  const clearBanners = useCallback(() => {
    setErrorBanner(null);
    setInfoMessage('');
    setPhoneOwnerVerify(null);
    setOwnerInlineError('');
    setOwnerRecoveryPin('');
    setOwnerOrderNumber('');
    setOwnerOrderPincode('');
  }, []);

  const showError = useCallback(
    (
      message: string,
      options?: {
        existingAccount?: ExistingAccountMatch | null;
        registeredEmail?: string;
        showSignInAction?: boolean;
      }
    ) => {
      setInfoMessage('');
      setErrorBanner({
        message,
        existingAccount: options?.existingAccount || null,
        registeredEmail: options?.registeredEmail ? String(options.registeredEmail).trim() : '',
        showSignInAction: Boolean(options?.showSignInAction),
        cookieBlocked: null,
      });
    },
    []
  );

  const showInfo = useCallback((message: string) => {
    setErrorBanner(null);
    setInfoMessage(message);
  }, []);

  const switchTab = useCallback(
    (tab: 'signin' | 'register', keepMessages = false) => {
      setActiveTab(tab);
      if (!keepMessages) {
        clearBanners();
      }
    },
    [clearBanners]
  );

  const resolvePostLoginTarget = useCallback((): string => {
    const params = new URLSearchParams(window.location.search);
    const fromParam = sanitizeNextTarget(params.get('next') || '');
    if (fromParam) {
      try {
        window.sessionStorage.setItem(LOGIN_NEXT_KEY, fromParam);
      } catch {
        // ignore
      }
      return fromParam;
    }
    try {
      const stored = sanitizeNextTarget(window.sessionStorage.getItem(LOGIN_NEXT_KEY) || '');
      if (stored) return stored;
    } catch {
      // ignore
    }
    if (params.get('reason') === 'checkout') {
      return '/place-order';
    }
    return '/my-account';
  }, []);

  const consumePostLoginTarget = useCallback((): string => {
    const target = resolvePostLoginTarget();
    try {
      window.sessionStorage.removeItem(LOGIN_NEXT_KEY);
    } catch {
      // ignore
    }
    return target || '/my-account';
  }, [resolvePostLoginTarget]);

  const syncCustomerBagBeforeRedirect = useCallback(async (customerObj: CustomerProfile | null) => {
    const guestBag = readLocalGuestBag();
    let prevSyncedCid = '';
    let guestDirty = false;
    try {
      prevSyncedCid = String(window.localStorage.getItem(BAG_SYNCED_CUSTOMER_KEY) || '');
      guestDirty = window.localStorage.getItem(GUEST_BAG_DIRTY_KEY) === '1';
    } catch {
      // ignore
    }
    const customerId = customerObj?.id ? String(customerObj.id) : '';
    let finalBag: unknown[] = Array.isArray(customerObj?.bagItems) ? customerObj.bagItems : guestBag;

    try {
      if (guestBag.length > 0 && (guestDirty || !prevSyncedCid || prevSyncedCid !== customerId)) {
        const mergeRes = await customerApiRequest<{ bag?: unknown[] }>('/api/customer/bag/merge', 'POST', {
          items: guestBag,
        });
        if (mergeRes && Array.isArray(mergeRes.bag)) {
          finalBag = mergeRes.bag;
        }
      } else if (!Array.isArray(customerObj?.bagItems)) {
        const bagRes = await customerApiRequest<{ bag?: unknown[] }>('/api/customer/bag', 'GET');
        if (bagRes && Array.isArray(bagRes.bag)) {
          finalBag = bagRes.bag;
        }
      }
    } catch {
      // keep existing bag intact
    }

    try {
      const safeBag = Array.isArray(finalBag) ? finalBag : [];
      window.localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(safeBag));
      if (customerId) window.localStorage.setItem(BAG_SYNCED_CUSTOMER_KEY, customerId);
      window.localStorage.removeItem(GUEST_BAG_DIRTY_KEY);
      const rawPending = window.localStorage.getItem(PENDING_CHECKOUT_KEY);
      if (rawPending) {
        const parsedPending = JSON.parse(rawPending) as { source?: string; items?: unknown[] };
        if (parsedPending && parsedPending.source === 'bag') {
          parsedPending.items = safeBag;
          window.localStorage.setItem(PENDING_CHECKOUT_KEY, JSON.stringify(parsedPending));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const completeLoginAndRedirect = useCallback(
    async (customerObj: CustomerProfile | null) => {
      await syncCustomerBagBeforeRedirect(customerObj);
      try {
        window.dispatchEvent(
          new CustomEvent('nc:customer-auth-updated', {
            detail: { authenticated: true, customer: customerObj },
          })
        );
      } catch {
        // ignore
      }
      const nextTarget = consumePostLoginTarget();
      try {
        const parsed = new URL(nextTarget, window.location.origin);
        if (LEGACY_UNMIGRATED_PATHS.includes(parsed.pathname)) {
          window.location.replace(`${parsed.pathname}${parsed.search}${parsed.hash}`);
          return;
        }
        const cleanPath =
          parsed.pathname === '/my-account.html'
            ? '/my-account'
            : parsed.pathname === '/index.html'
              ? '/'
              : parsed.pathname.replace(/\.html$/i, '');
        navigate(`${cleanPath}${parsed.search}${parsed.hash}`, { replace: true });
      } catch {
        navigate('/my-account', { replace: true });
      }
    },
    [consumePostLoginTarget, navigate, syncCustomerBagBeforeRedirect]
  );

  const syncPendingGoogleUi = useCallback((profile: PendingGoogleProfile | null) => {
    setPendingGoogle(profile || null);
    if (profile?.email) {
      if (profile.name) {
        setRegFullName((prev) => (prev.trim() ? prev : profile.name || ''));
      }
      setPinRecNewEmail((prev) => (prev.trim() ? prev : profile.email));
    }
  }, []);

  const getRegistrationValidationError = useCallback(
    (overrides?: { fullName?: string; whatsapp?: string; pin?: string; accepted?: boolean }) => {
      const fullName = (overrides?.fullName ?? regFullName).trim();
      const whatsappDigits = (overrides?.whatsapp ?? regWhatsapp).replace(/\D+/g, '');
      const recoveryPin = (overrides?.pin ?? regRecoveryPin).trim();
      const accepted = overrides?.accepted ?? regAcceptPolicies;

      if (fullName.length < 2) {
        return {
          message: 'Please enter your full name (at least 2 characters) before signing up with Google.',
          focus: () => regFullNameRef.current?.focus(),
        };
      }
      if (whatsappDigits.length < 10 || whatsappDigits.length > 15) {
        return {
          message: 'Please enter a valid 10-digit mobile number before signing up with Google.',
          focus: () => regWhatsappRef.current?.focus(),
        };
      }
      if (!/^\d{6}$/.test(recoveryPin)) {
        return {
          message: 'Please set a 6-digit numeric Account Recovery PIN before signing up with Google.',
          focus: () => regRecoveryPinRef.current?.focus(),
        };
      }
      if (!accepted) {
        return {
          message:
            'Please accept the Terms & Conditions, Return & Refund, Shipping, and Privacy Policies to register.',
          focus: () => regAcceptPoliciesRef.current?.focus(),
        };
      }
      return null;
    },
    [regAcceptPolicies, regFullName, regRecoveryPin, regWhatsapp]
  );

  const regValuesRef = useRef({
    fullName: '',
    whatsapp: '',
    pin: '',
    accepted: false,
  });
  regValuesRef.current = {
    fullName: regFullName,
    whatsapp: regWhatsapp,
    pin: regRecoveryPin,
    accepted: regAcceptPolicies,
  };

  const showPhoneOwnerVerifyBox = useCallback((data: Record<string, unknown>) => {
    setErrorBanner(null);
    setInfoMessage('');
    setOwnerInlineError('');
    setPhoneOwnerVerify({
      message:
        typeof data.error === 'string' && data.error
          ? data.error
          : 'This mobile number is already registered with another account. Verify ownership automatically below, or use a different mobile number.',
      canVerifyWithRecoveryPin: Boolean(data.canVerifyWithRecoveryPin),
      canVerifyWithOrderDetails: Boolean(data.canVerifyWithOrderDetails),
      requiresExistingGoogleVerification: Boolean(data.requiresExistingGoogleVerification),
    });
    window.setTimeout(() => {
      if (data.canVerifyWithRecoveryPin) ownerPinInputRef.current?.focus();
      else if (data.canVerifyWithOrderDetails) ownerOrderNumRef.current?.focus();
    }, 30);
  }, []);

  const exchangePopupHandoff = useCallback(async (handoffCode: string) => {
    if (!handoffCode) return null;
    try {
      const data = await customerApiRequest<{
        role?: string;
        token?: string;
        pendingToken?: string;
        ownerVerifyToken?: string;
      }>('/api/auth/exchange-handoff', 'POST', { handoffCode });
      if (data?.role === 'customer' && data.token) {
        writeCustToken(CUST_BEARER_KEY, data.token);
        writeCustToken(CUST_PENDING_KEY, '');
      } else if (data?.role === 'customer_pending' && data.pendingToken) {
        writeCustToken(CUST_PENDING_KEY, data.pendingToken);
      } else if (data?.role === 'customer_owner_verify' && data.ownerVerifyToken) {
        setOwnerVerifyToken(data.ownerVerifyToken);
        ownerVerifyTokenRef.current = data.ownerVerifyToken;
      }
      return data;
    } catch {
      return null;
    }
  }, []);

  const submitRegistrationForm = useCallback(
    async (explicitOwnerToken?: string) => {
      clearBanners();
      const latest = regValuesRef.current;
      const validationError = getRegistrationValidationError(latest);
      if (validationError) {
        showError(validationError.message);
        validationError.focus();
        return;
      }

      const fullName = latest.fullName.trim();
      const whatsappNumber = latest.whatsapp.trim();
      const recoveryPin = latest.pin.trim();
      const activePendingGoogle = pendingGoogleRef.current;
      const activeOwnerToken = explicitOwnerToken ?? ownerVerifyTokenRef.current;

      setIsSubmitting(true);
      try {
        const regRes = await customerApiRequest<{ token?: string; customer?: CustomerProfile }>(
          '/api/customer/auth/register',
          'POST',
          {
            fullName,
            whatsappNumber,
            upiNumber: '',
            recoveryPin,
            useBothForCheckout: true,
            acceptedPolicies: Boolean(latest.accepted),
            email: activePendingGoogle?.email || '',
            usePendingGoogle: Boolean(activePendingGoogle),
            ...(activeOwnerToken ? { ownerVerifyToken: activeOwnerToken } : {}),
          }
        );
        if (regRes?.token) {
          writeCustToken(CUST_BEARER_KEY, regRes.token);
        }
        writeCustToken(CUST_PENDING_KEY, '');
        setOwnerVerifyToken('');
        ownerVerifyTokenRef.current = '';
        await completeLoginAndRedirect(regRes?.customer || null);
      } catch (errRaw) {
        const err = errRaw as CustomerApiError;
        if (err?.status === 409 && err.code === 'ACCOUNT_ALREADY_EXISTS' && err.data) {
          writeCustToken(CUST_PENDING_KEY, '');
          await customerApiRequest('/api/customer/auth/google-pending', 'DELETE').catch(() => {});
          syncPendingGoogleUi(null);
          showError(err.message || 'Account already exists. Please sign in with Google.', {
            existingAccount: (err.data.existingAccount as ExistingAccountMatch) || null,
            showSignInAction: true,
          });
          return;
        }
        if (
          err?.status === 409 &&
          (err.code === 'ACCOUNT_CONFLICT_RECOVER_PIN' || Boolean(err.data?.redirectToPinRecovery))
        ) {
          const existingAcc = (err.data?.existingAccount as ExistingAccountMatch) || null;
          if (existingAcc?.matchType === 'email') {
            setPinRecNewPhone((prev) => (prev.trim() ? prev : whatsappNumber));
          }
          if (existingAcc?.matchType === 'phone' && activePendingGoogle?.email) {
            setPinRecNewEmail((prev) => (prev.trim() ? prev : activePendingGoogle.email));
          }
          switchTab('signin', true);
          setPinRecoveryOpen(true);
          try {
            window.history.replaceState(null, '', '/customer-login?tab=signin&recovery=pin');
          } catch {
            // ignore
          }
          showError(
            err.message ||
              'An existing account was found with conflicting details. Please recover your account with your 6-digit PIN below.',
            { existingAccount: existingAcc }
          );
          window.setTimeout(() => {
            pinRecoveryPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            pinRecIdentifierRef.current?.focus();
          }, 50);
          return;
        }
        if (
          err?.status === 409 &&
          err.data?.requiresRebindConfirmation &&
          typeof err.data.rebindToken === 'string'
        ) {
          setRebindAvatarHidden(false);
          setPendingRebind(err.data as unknown as RebindConflictData);
          window.setTimeout(() => rebindCancelBtnRef.current?.focus(), 30);
          return;
        }
        if (err?.status === 409 && err.code === 'PHONE_OWNERSHIP_VERIFICATION_REQUIRED' && err.data) {
          showPhoneOwnerVerifyBox(err.data);
          return;
        }
        if (err?.code === 'PHONE_OWNER_MISMATCH') {
          setOwnerVerifyToken('');
          ownerVerifyTokenRef.current = '';
          showPhoneOwnerVerifyBox({
            error: err.message,
            requiresExistingGoogleVerification: true,
          });
          return;
        }
        showError(err?.message || 'Could not register account.', {
          registeredEmail: err?.registeredEmail || '',
          showSignInAction: err?.status === 409,
        });
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      clearBanners,
      completeLoginAndRedirect,
      getRegistrationValidationError,
      showError,
      showPhoneOwnerVerifyBox,
      switchTab,
      syncPendingGoogleUi,
    ]
  );

  const launchGoogleOAuth = useCallback(
    async (intent: 'login' | 'register' | 'verify_owner') => {
      clearBanners();
      const popupWidth = 520;
      const popupHeight = 640;
      const left = Math.max(0, Math.round((window.screen.width - popupWidth) / 2));
      const top = Math.max(0, Math.round((window.screen.height - popupHeight) / 2));
      const popup = window.open(
        '',
        'neydhal_customer_google_oauth',
        `width=${popupWidth},height=${popupHeight},left=${left},top=${top}`
      );

      if (!popup) {
        showError('Please allow pop-ups in your browser to continue with Google Sign-In.');
        return;
      }

      if (oauthCleanupRef.current) oauthCleanupRef.current();

      let authHandled = false;
      let closedPoll: number | null = null;
      let pendingChallenge: { state: string; clientNonce: string; challengeToken: string } | null = null;

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        if (closedPoll !== null) {
          window.clearInterval(closedPoll);
          closedPoll = null;
        }
        if (oauthCleanupRef.current === cleanup) oauthCleanupRef.current = null;
      };
      oauthCleanupRef.current = cleanup;

      const onMessage = async (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        if (event.source !== popup) return;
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
              // ignore
            }
          }
          return;
        }

        if (msg.type === 'OAUTH_AUTH_SUCCESS' && msg.role === 'customer') {
          authHandled = true;
          cleanup();
          if (typeof msg.handoffCode === 'string' && msg.handoffCode) {
            await exchangePopupHandoff(msg.handoffCode);
          }
          try {
            const status = await customerApiRequest<{
              authenticated?: boolean;
              customer?: CustomerProfile;
            }>('/api/customer/auth/status', 'GET');
            if (status.authenticated) {
              await completeLoginAndRedirect(status.customer || null);
              return;
            }
          } catch {
            // fall through to cookie-blocked notice
          }
          const fallbackTarget = resolvePostLoginTarget();
          const fallbackLabel = fallbackTarget.startsWith('/place-order')
            ? 'open Place Order in a new tab'
            : 'open My Account in a new tab';
          setInfoMessage('');
          setErrorBanner({
            message:
              'Google Sign-In succeeded, but your browser is blocking third-party cookies inside this preview frame. Allow third-party cookies or ',
            cookieBlocked: { targetPath: fallbackTarget, label: fallbackLabel },
          });
          return;
        }

        if (msg.type === 'OAUTH_AUTH_NEEDS_REGISTER' && msg.role === 'customer') {
          authHandled = true;
          cleanup();
          if (typeof msg.handoffCode === 'string' && msg.handoffCode) {
            await exchangePopupHandoff(msg.handoffCode);
          }
          const intentSource = googleIntentSourceRef.current;
          googleIntentSourceRef.current = 'default';
          const profile = (msg.profile as PendingGoogleProfile) || null;
          syncPendingGoogleUi(profile);
          if (intentSource === 'pin_recovery') {
            switchTab('signin', true);
            setPinRecoveryOpen(true);
            showInfo(
              'New Google account verified. Enter your registered contact, 6-digit Recovery PIN, and submit to map it onto your account.'
            );
            window.setTimeout(() => pinRecIdentifierRef.current?.focus(), 30);
          } else {
            switchTab('register', true);
            showInfo(
              'No customer account was found for that Google email. Please complete your details below to register.'
            );
            window.setTimeout(() => regWhatsappRef.current?.focus(), 30);
          }
          return;
        }

        if (msg.type === 'OAUTH_GOOGLE_PROFILE_READY' && msg.role === 'customer') {
          authHandled = true;
          cleanup();
          if (typeof msg.handoffCode === 'string' && msg.handoffCode) {
            await exchangePopupHandoff(msg.handoffCode);
          }
          const intentSource = googleIntentSourceRef.current;
          googleIntentSourceRef.current = 'default';
          const profile = (msg.profile as PendingGoogleProfile) || null;
          pendingGoogleRef.current = profile;
          syncPendingGoogleUi(profile);
          if (intentSource === 'pin_recovery') {
            switchTab('signin', true);
            setPinRecoveryOpen(true);
            showInfo('New Google account verified. Complete the Recovery PIN form below to link it.');
            window.setTimeout(() => pinRecIdentifierRef.current?.focus(), 30);
            return;
          }
          switchTab('register', true);
          if (!getRegistrationValidationError(regValuesRef.current)) {
            await submitRegistrationForm();
          } else {
            showInfo('Google account verified. Please complete your Full Name and Mobile Number to finish.');
          }
          return;
        }

        if (msg.type === 'OAUTH_OWNER_VERIFIED' && msg.role === 'customer') {
          authHandled = true;
          cleanup();
          if (typeof msg.handoffCode === 'string' && msg.handoffCode) {
            await exchangePopupHandoff(msg.handoffCode);
          }
          switchTab('register', true);
          if (ownerVerifyTokenRef.current && !getRegistrationValidationError(regValuesRef.current)) {
            await submitRegistrationForm(ownerVerifyTokenRef.current);
          } else {
            showError('Could not complete Google ownership verification. Please try again.');
          }
          return;
        }

        if (msg.type === 'OAUTH_AUTH_ERROR') {
          authHandled = true;
          cleanup();
          if (msg.alreadyRegistered) {
            writeCustToken(CUST_PENDING_KEY, '');
            syncPendingGoogleUi(null);
          }
          showError(
            typeof msg.error === 'string' && msg.error ? msg.error : 'Google authentication failed.',
            {
              registeredEmail: typeof msg.registeredEmail === 'string' ? msg.registeredEmail : '',
              showSignInAction: Boolean(msg.alreadyRegistered),
            }
          );
        }
      };

      window.addEventListener('message', onMessage);

      try {
        const pair = await createOAuthClientChallenge().catch(() => null);
        const urlEndpoint =
          `/api/customer/auth/google/url?intent=${encodeURIComponent(intent)}` +
          (pair ? `&challenge=${encodeURIComponent(pair.challenge)}` : '');
        const data = await customerApiRequest<{ url: string; state?: string; challengeToken?: string }>(
          urlEndpoint,
          'GET'
        );
        if (pair && data.state && data.challengeToken) {
          pendingChallenge = {
            state: data.state,
            clientNonce: pair.clientNonce,
            challengeToken: data.challengeToken,
          };
        }
        popup.location.href = data.url;
      } catch (errRaw) {
        cleanup();
        try {
          popup.close();
        } catch {
          // ignore
        }
        showError(errRaw instanceof Error ? errRaw.message : 'Could not start Google Sign-In.');
        return;
      }

      closedPoll = window.setInterval(async () => {
        if (!popup.closed) return;
        cleanup();
        if (authHandled) return;
        try {
          const status = await customerApiRequest<{
            authenticated?: boolean;
            customer?: CustomerProfile;
            pendingGoogle?: PendingGoogleProfile;
          }>('/api/customer/auth/status', 'GET');
          if (status.authenticated) {
            await completeLoginAndRedirect(status.customer || null);
          } else if (status.pendingGoogle) {
            pendingGoogleRef.current = status.pendingGoogle;
            switchTab('register', true);
            syncPendingGoogleUi(status.pendingGoogle);
            if (!getRegistrationValidationError(regValuesRef.current)) {
              await submitRegistrationForm();
            } else {
              showInfo(
                'Google account verified. Please complete your Full Name and WhatsApp Number to finish registration.'
              );
            }
          }
        } catch {
          // ignore poll errors
        }
      }, 500);
    },
    [
      clearBanners,
      completeLoginAndRedirect,
      exchangePopupHandoff,
      getRegistrationValidationError,
      resolvePostLoginTarget,
      showError,
      showInfo,
      submitRegistrationForm,
      switchTab,
      syncPendingGoogleUi,
    ]
  );

  // Initial page setup & auth status check
  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const postLoginTarget = resolvePostLoginTarget();
        const isCheckoutRedirect =
          params.get('reason') === 'checkout' || postLoginTarget.startsWith('/place-order');
        if (isCheckoutRedirect) {
          const guestBag = readLocalGuestBag();
          const totalPieces = guestBag.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
          setCheckoutBannerText(
            totalPieces > 0
              ? `Sign in or create an account to continue placing your order. Your ${totalPieces} ${totalPieces === 1 ? 'item' : 'items'} in the bag will reflect in your account and you will return straight to checkout.`
              : 'Sign in or create an account to continue placing your order. Once signed in, you will be taken straight to the checkout page.'
          );
        }

        const oauthErrParam = params.get('oauthError');
        const regEmailParam = params.get('registeredEmail') || '';
        if (oauthErrParam) {
          showError(oauthErrParam, {
            registeredEmail: regEmailParam,
            showSignInAction: Boolean(regEmailParam || oauthErrParam.includes('already registered')),
          });
        }

        const status = await customerApiRequest<{
          authenticated?: boolean;
          customer?: CustomerProfile;
          pendingGoogle?: PendingGoogleProfile;
        }>('/api/customer/auth/status', 'GET');
        if (!active) return;
        if (status.authenticated) {
          await completeLoginAndRedirect(status.customer || null);
          return;
        }
        if (status.pendingGoogle && !oauthErrParam) {
          switchTab('register', true);
          syncPendingGoogleUi(status.pendingGoogle);
          showInfo('Google account verified. Please complete your registration details below.');
        }
      } catch {
        // Keep login page usable when DB/API is temporarily unavailable.
      }
    };
    void init();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeRebindConfirmModal = useCallback(
    (cancelled = false) => {
      if (isRebinding) return;
      setPendingRebind(null);
      if (cancelled) {
        showInfo('Account update cancelled. No existing data was changed.');
      }
    },
    [isRebinding, showInfo]
  );

  const confirmRebindAccount = async () => {
    if (!pendingRebind?.rebindToken || isRebinding) return;
    setIsRebinding(true);
    try {
      const res = await customerApiRequest<{ token?: string; customer?: CustomerProfile }>(
        '/api/customer/auth/rebind',
        'POST',
        { rebindToken: pendingRebind.rebindToken }
      );
      if (res?.token) {
        writeCustToken(CUST_BEARER_KEY, res.token);
      }
      writeCustToken(CUST_PENDING_KEY, '');
      setOwnerVerifyToken('');
      ownerVerifyTokenRef.current = '';
      setPendingRebind(null);
      await completeLoginAndRedirect(res?.customer || null);
    } catch (errRaw) {
      setIsRebinding(false);
      setPendingRebind(null);
      showError(
        errRaw instanceof Error ? errRaw.message : 'Could not rebind account. Please try again.'
      );
    }
  };

  const openPolicyPreviewModal = async (tabKey: PolicyTabKey) => {
    setPolicyModalTab(tabKey);
    setPolicyModalOpen(true);
    if (!cachedPolicies) {
      setPolicyLoading(true);
      try {
        const resp = await fetch('/api/store/policies', { cache: 'no-cache' });
        if (resp.ok) {
          const data = (await resp.json()) as { storePolicies?: Record<string, unknown> };
          if (data?.storePolicies) {
            setCachedPolicies(data.storePolicies);
          }
        }
      } catch {
        // leave empty fallback message
      } finally {
        setPolicyLoading(false);
      }
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingRebind) closeRebindConfirmModal(true);
      if (policyModalOpen) setPolicyModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closeRebindConfirmModal, pendingRebind, policyModalOpen]);

  const handleVerifyPhoneOwnerRecovery = async (method: 'pin' | 'order') => {
    setOwnerInlineError('');
    const whatsappNumber = regWhatsapp.trim();
    const payload: Record<string, string> = { method, whatsappNumber };
    if (method === 'pin') {
      const pin = ownerRecoveryPin.trim();
      if (!/^\d{6}$/.test(pin)) {
        setOwnerInlineError('Please enter your 6-digit numeric Recovery PIN.');
        ownerPinInputRef.current?.focus();
        return;
      }
      payload.recoveryPin = pin;
    } else {
      const orderNumber = ownerOrderNumber.trim();
      const pincode = ownerOrderPincode.replace(/\D+/g, '');
      if (orderNumber.length < 3) {
        setOwnerInlineError('Please enter a past Order Number (e.g. NC-1001).');
        ownerOrderNumRef.current?.focus();
        return;
      }
      if (pincode.length !== 6) {
        setOwnerInlineError('Please enter the 6-digit Delivery Pincode used on that order.');
        ownerOrderPinRef.current?.focus();
        return;
      }
      payload.orderNumber = orderNumber;
      payload.pincode = pincode;
    }

    setOwnerVerifyBusy(method);
    try {
      const resp = await customerApiRequest<{ ownerVerifyToken?: string }>(
        '/api/customer/auth/verify-phone-owner-recovery',
        'POST',
        payload
      );
      if (!resp?.ownerVerifyToken) {
        throw new Error('Could not complete ownership verification.');
      }
      setOwnerVerifyToken(resp.ownerVerifyToken);
      ownerVerifyTokenRef.current = resp.ownerVerifyToken;
      await submitRegistrationForm(resp.ownerVerifyToken);
    } catch (errRaw) {
      setOwnerInlineError(
        errRaw instanceof Error ? errRaw.message : 'Verification failed. Please check and try again.'
      );
    } finally {
      setOwnerVerifyBusy('');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearBanners();
    const validationError = getRegistrationValidationError();
    if (validationError) {
      showError(validationError.message);
      validationError.focus();
      return;
    }
    if (pendingGoogle) {
      await submitRegistrationForm();
      return;
    }
    await launchGoogleOAuth('register');
  };

  const handlePinRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinRecError('');
    const identifier = pinRecIdentifier.trim();
    const recoveryPin = pinRecPin.trim();
    const newEmail = pinRecNewEmail.trim().toLowerCase();
    const newWhatsappNumber = pinRecNewPhone.trim();

    if (!identifier || identifier.length < 5) {
      setPinRecError('Please enter your registered mobile number or old email address.');
      pinRecIdentifierRef.current?.focus();
      return;
    }
    if (!/^\d{6}$/.test(recoveryPin)) {
      setPinRecError('Please enter the 6-digit numeric Recovery PIN you set while registering.');
      pinRecPinRef.current?.focus();
      return;
    }
    if (!newEmail && !pendingGoogle && !newWhatsappNumber) {
      setPinRecError(
        'Please enter a new email address (or new mobile number) to map onto your account.'
      );
      pinRecNewEmailRef.current?.focus();
      return;
    }

    setPinRecSubmitting(true);
    try {
      const resp = await customerApiRequest<{ token?: string; customer?: CustomerProfile }>(
        '/api/customer/auth/recover-with-pin',
        'POST',
        {
          identifier,
          recoveryPin,
          newEmail,
          newWhatsappNumber,
        }
      );
      if (resp?.token) {
        writeCustToken(CUST_BEARER_KEY, resp.token);
      }
      writeCustToken(CUST_PENDING_KEY, '');
      setOwnerVerifyToken('');
      ownerVerifyTokenRef.current = '';
      await completeLoginAndRedirect(resp?.customer || null);
    } catch (errRaw) {
      setPinRecError(
        errRaw instanceof Error
          ? errRaw.message
          : 'Could not recover your account. Please check your details and PIN.'
      );
    } finally {
      setPinRecSubmitting(false);
    }
  };

  const handleClearPendingGoogle = async () => {
    setOwnerVerifyToken('');
    ownerVerifyTokenRef.current = '';
    writeCustToken(CUST_PENDING_KEY, '');
    await customerApiRequest('/api/customer/auth/google-pending', 'DELETE').catch(() => {});
    syncPendingGoogleUi(null);
    clearBanners();
  };

  const handleClearPinRecGoogle = async () => {
    writeCustToken(CUST_PENDING_KEY, '');
    await customerApiRequest('/api/customer/auth/google-pending', 'DELETE').catch(() => {});
    syncPendingGoogleUi(null);
  };

  const regIncomplete = Boolean(getRegistrationValidationError());
  const regSignupDisabled = regIncomplete || isSubmitting;

  const googleSignupBtnLabel = pendingGoogle?.email
    ? isSubmitting
      ? 'Creating Your Account...'
      : 'Complete Registration with Google'
    : isSubmitting
      ? 'Connecting Google...'
      : 'Sign up with Google';

  const regGateHintText = pendingGoogle?.email
    ? regIncomplete
      ? 'Complete your Full Name, Mobile Number, 6-digit Recovery PIN, and accept the Store Policies above to finish registration.'
      : 'Google account verified. Click above to open My Account.'
    : regIncomplete
      ? 'Fill in your Full Name, Mobile Number, 6-digit Recovery PIN, and accept the Store Policies above to enable Google Sign-Up.'
      : 'Registration details complete. Click above to sign up with your Google account.';

  const rebindConflictSummary = (() => {
    if (!pendingRebind) return '';
    if ((pendingRebind.conflict?.distinctAccountCount || 0) > 1) {
      return 'Your Google account and WhatsApp number match two separate existing accounts. Continuing will merge and map them to your new data.';
    }
    if (pendingRebind.conflict?.matchedByGoogle && pendingRebind.conflict?.matchedByPhone) {
      return 'Your Google account and WhatsApp number match an existing registered account.';
    }
    return pendingRebind.error || 'An existing account matches your details.';
  })();

  const activePolicyText = cachedPolicies
    ? String(cachedPolicies[POLICY_TAB_FIELDS[policyModalTab]] || '')
    : '';
  const policyBlocks = cachedPolicies ? renderPolicyMarkdownBlocks(activePolicyText) : [];

  return (
    <div className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12 pb-28 sm:pb-12">
      <div className="w-full max-w-md bg-white border border-stonewarm rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 bg-[#431067] text-white">
          <p className="text-[11px] uppercase tracking-[0.16em] text-gold-soft font-semibold">
            Neydhal Clothing
          </p>
          <h1 className="font-display text-2xl font-semibold mt-0.5">Customer Account</h1>
          <p className="text-xs text-ivory/80 mt-1">
            Sign in with Google, or recover your account with your 6-digit PIN.
          </p>
        </div>

        {/* Tabs: Sign In | Register */}
        <div className="grid grid-cols-2 border-b border-stonewarm bg-sand/50">
          <button
            type="button"
            onClick={() => switchTab('signin')}
            className={
              activeTab === 'signin'
                ? 'py-3 text-xs sm:text-sm font-semibold border-b-2 border-[#431067] text-[#431067] bg-white transition-colors cursor-pointer'
                : 'py-3 text-xs sm:text-sm font-semibold border-b-2 border-transparent text-stone-600 hover:text-[#431067] transition-colors cursor-pointer'
            }
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchTab('register')}
            className={
              activeTab === 'register'
                ? 'py-3 text-xs sm:text-sm font-semibold border-b-2 border-[#431067] text-[#431067] bg-white transition-colors cursor-pointer'
                : 'py-3 text-xs sm:text-sm font-semibold border-b-2 border-transparent text-stone-600 hover:text-[#431067] transition-colors cursor-pointer'
            }
          >
            Register
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {checkoutBannerText && (
            <div className="rounded-xl border border-[#431067]/25 bg-sand/70 px-3.5 py-2.5 text-xs text-[#2F094B] flex items-start gap-2.5">
              <i className="fa-solid fa-bag-shopping text-[#431067] mt-0.5 shrink-0" aria-hidden="true" />
              <span className="leading-relaxed font-medium">{checkoutBannerText}</span>
            </div>
          )}

          {errorBanner && (
            <div className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
              <span>{errorBanner.message}</span>
              {errorBanner.cookieBlocked && (
                <a
                  href={errorBanner.cookieBlocked.targetPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-[#431067]"
                >
                  {errorBanner.cookieBlocked.label}
                </a>
              )}
              {errorBanner.existingAccount && (
                <div className="mt-2 rounded-lg border border-rose-200 bg-white/90 px-3 py-2 space-y-1 text-[11px] text-stone-800">
                  {errorBanner.existingAccount.matchType === 'split' &&
                  errorBanner.existingAccount.phoneAccount &&
                  errorBanner.existingAccount.emailAccount ? (
                    <>
                      <p className="text-[10px] uppercase tracking-wider font-semibold text-stone-500">
                        Account matched by Mobile
                      </p>
                      {errorBanner.existingAccount.phoneAccount.maskedMobile && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-stone-500 font-medium">Mobile Number</span>
                          <span className="font-mono font-semibold text-stone-900">
                            {errorBanner.existingAccount.phoneAccount.maskedMobile}
                          </span>
                        </div>
                      )}
                      {errorBanner.existingAccount.phoneAccount.maskedEmail && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-stone-500 font-medium">Email ID</span>
                          <span className="font-mono font-semibold text-stone-900">
                            {errorBanner.existingAccount.phoneAccount.maskedEmail}
                          </span>
                        </div>
                      )}
                      <p className="text-[10px] uppercase tracking-wider font-semibold text-stone-500 pt-1.5 border-t border-stone-200">
                        Account matched by Email
                      </p>
                      {errorBanner.existingAccount.emailAccount.maskedMobile && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-stone-500 font-medium">Mobile Number</span>
                          <span className="font-mono font-semibold text-stone-900">
                            {errorBanner.existingAccount.emailAccount.maskedMobile}
                          </span>
                        </div>
                      )}
                      {errorBanner.existingAccount.emailAccount.maskedEmail && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-stone-500 font-medium">Email ID</span>
                          <span className="font-mono font-semibold text-stone-900">
                            {errorBanner.existingAccount.emailAccount.maskedEmail}
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {errorBanner.existingAccount.maskedMobile && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-stone-500 font-medium">Existing Mobile Number</span>
                          <span className="font-mono font-semibold text-stone-900">
                            {errorBanner.existingAccount.maskedMobile}
                          </span>
                        </div>
                      )}
                      {errorBanner.existingAccount.maskedEmail && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-stone-500 font-medium">Existing Email ID</span>
                          <span className="font-mono font-semibold text-stone-900">
                            {errorBanner.existingAccount.maskedEmail}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              {(errorBanner.registeredEmail || errorBanner.showSignInAction) && (
                <span className="block mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const regEmail = errorBanner.registeredEmail || '';
                      switchTab('signin', true);
                      if (regEmail) {
                        showInfo(`Please click "Sign in with Google" and choose ${regEmail}.`);
                      }
                      window.setTimeout(() => googleSigninBtnRef.current?.focus(), 30);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-white text-[#431067] border border-rose-300 hover:bg-sand transition-colors cursor-pointer"
                  >
                    {errorBanner.registeredEmail
                      ? `Sign In with ${errorBanner.registeredEmail}`
                      : 'Go to Sign In'}
                  </button>
                </span>
              )}
            </div>
          )}

          {infoMessage && (
            <p className="text-xs font-medium text-[#431067] bg-sand border border-stonewarm rounded-lg px-3.5 py-2.5">
              {infoMessage}
            </p>
          )}

          {/* SIGN IN PANEL */}
          {activeTab === 'signin' && (
            <section className="space-y-4">
              <button
                ref={googleSigninBtnRef}
                type="button"
                onClick={() => {
                  googleIntentSourceRef.current = 'default';
                  void launchGoogleOAuth('login');
                }}
                className="w-full py-2.5 px-4 text-sm font-semibold text-stone-800 bg-white hover:bg-sand/60 border border-stonewarm rounded-lg shadow-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                <GoogleIcon />
                <span>Sign in with Google</span>
              </button>

              <div className="relative flex items-center pt-1">
                <div className="flex-grow border-t border-stonewarm" />
                <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                  Or account recovery
                </span>
                <div className="flex-grow border-t border-stonewarm" />
              </div>

              {/* Account Recovery via 6-Digit Recovery PIN */}
              <div className="rounded-xl border border-stonewarm bg-sand/30 overflow-hidden">
                <button
                  type="button"
                  aria-expanded={pinRecoveryOpen}
                  aria-controls="pin-recovery-panel"
                  onClick={() => {
                    const nextOpen = !pinRecoveryOpen;
                    setPinRecoveryOpen(nextOpen);
                    if (nextOpen) {
                      window.setTimeout(() => pinRecIdentifierRef.current?.focus(), 30);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-semibold text-[#431067] hover:bg-sand/60 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <i className="fa-solid fa-key text-[11px]" aria-hidden="true" />
                    <span>Lost both Google &amp; Email? Recover with PIN</span>
                  </span>
                  <i
                    className={`fa-solid fa-chevron-down text-[10px] text-stone-500 transition-transform ${pinRecoveryOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {pinRecoveryOpen && (
                  <form
                    ref={pinRecoveryPanelRef}
                    id="pin-recovery-panel"
                    onSubmit={handlePinRecoverySubmit}
                    className="border-t border-stonewarm bg-white px-3.5 py-3.5 space-y-3"
                    noValidate
                  >
                    <p className="text-[11px] leading-relaxed text-stone-600">
                      Use the 6-digit Account Recovery PIN you set while registering to map a new
                      email address, mobile number, or Google account onto your existing account. Old
                      sessions will be signed out automatically.
                    </p>

                    {pendingGoogle?.email ? (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-emerald-900 truncate">
                          Google ready to link: {pendingGoogle.email}
                        </span>
                        <button
                          type="button"
                          onClick={handleClearPinRecGoogle}
                          className="text-[11px] font-semibold text-stone-600 hover:text-rose-700 underline shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-stonewarm/80 bg-ivory px-3 py-2">
                        <span className="text-[11px] text-stone-600">
                          Optional: link a new Google account while recovering.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            googleIntentSourceRef.current = 'pin_recovery';
                            void launchGoogleOAuth('register');
                          }}
                          className="shrink-0 px-2.5 py-1 text-[11px] font-semibold text-[#431067] bg-white hover:bg-sand border border-[#431067]/30 rounded-md transition-colors cursor-pointer"
                        >
                          Verify Google
                        </button>
                      </div>
                    )}

                    {pinRecError && (
                      <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                        {pinRecError}
                      </p>
                    )}

                    <div>
                      <label
                        htmlFor="pin-rec-identifier"
                        className="block text-xs font-semibold text-stone-800 mb-1"
                      >
                        Registered Mobile Number or Old Email *
                      </label>
                      <input
                        ref={pinRecIdentifierRef}
                        id="pin-rec-identifier"
                        type="text"
                        required
                        autoComplete="username"
                        placeholder="10-digit mobile or old email"
                        value={pinRecIdentifier}
                        onChange={(e) => setPinRecIdentifier(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="pin-rec-pin"
                        className="block text-xs font-semibold text-stone-800 mb-1"
                      >
                        6-Digit Account Recovery PIN *
                      </label>
                      <div className="relative">
                        <input
                          ref={pinRecPinRef}
                          id="pin-rec-pin"
                          type={showPinRecPin ? 'text' : 'password'}
                          inputMode="numeric"
                          maxLength={6}
                          required
                          autoComplete="off"
                          placeholder="Enter 6-digit PIN"
                          value={pinRecPin}
                          onChange={(e) =>
                            setPinRecPin(e.target.value.replace(/\D+/g, '').slice(0, 6))
                          }
                          className="w-full px-3 py-2 pr-14 text-sm tracking-[0.2em] font-mono tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPinRecPin((prev) => !prev)}
                          className="absolute inset-y-0 right-2.5 my-auto px-2 py-1 text-[11px] font-semibold text-[#431067] hover:underline cursor-pointer"
                        >
                          {showPinRecPin ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="pin-rec-new-email"
                        className="block text-xs font-semibold text-stone-800 mb-1"
                      >
                        New Email Address *
                      </label>
                      <input
                        ref={pinRecNewEmailRef}
                        id="pin-rec-new-email"
                        type="email"
                        autoComplete="email"
                        placeholder="new-email@example.com"
                        value={pinRecNewEmail}
                        onChange={(e) => setPinRecNewEmail(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="pin-rec-new-phone"
                        className="block text-xs font-semibold text-stone-800 mb-1"
                      >
                        New Mobile / WhatsApp Number (optional)
                      </label>
                      <input
                        id="pin-rec-new-phone"
                        type="tel"
                        inputMode="tel"
                        placeholder="Leave blank to keep existing number"
                        value={pinRecNewPhone}
                        onChange={(e) => setPinRecNewPhone(e.target.value)}
                        className="w-full px-3 py-2 text-xs sm:text-sm tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={pinRecSubmitting}
                      className="w-full py-2.5 px-4 text-xs sm:text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {pinRecSubmitting ? 'Recovering Account...' : 'Recover & Update Account'}
                    </button>

                    <div className="rounded-lg border border-stonewarm/90 bg-sand/40 px-3 py-2.5 space-y-1.5 text-[11px] leading-relaxed text-stone-700">
                      <p className="font-semibold text-[#431067]">Forgot your Recovery PIN?</p>
                      <p>
                        To sync with your old account, please contact our store admin at{' '}
                        <a
                          href={RECOVERY_MAILTO}
                          className="font-semibold text-[#431067] underline underline-offset-2 hover:text-[#2F094B] break-all"
                        >
                          support@neydhalclothing.in
                        </a>{' '}
                        with:
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5 text-stone-600">
                        <li>Your old account details &amp; old phone number</li>
                        <li>New Gmail ID to link</li>
                        <li>New phone number to link (optional)</li>
                      </ul>
                    </div>
                  </form>
                )}
              </div>

              <p className="text-center text-xs text-stone-600 pt-1">
                New to Neydhal Clothing?{' '}
                <button
                  type="button"
                  onClick={() => switchTab('register')}
                  className="font-semibold text-[#431067] hover:underline underline-offset-2 cursor-pointer"
                >
                  Create an account
                </button>
              </p>
            </section>
          )}

          {/* REGISTER PANEL */}
          {activeTab === 'register' && (
            <section className="space-y-4">
              {pendingGoogle?.email && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {isHttpsUrl(pendingGoogle.picture) && (
                      <img
                        src={pendingGoogle.picture}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full border border-emerald-300 object-cover shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                        Google Account Verified
                      </p>
                      <p className="text-xs font-medium text-stone-800 truncate">
                        {pendingGoogle.email}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearPendingGoogle}
                    className="text-[11px] font-semibold text-stone-600 hover:text-rose-700 underline shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              )}

              {phoneOwnerVerify && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <i
                      className="fa-solid fa-shield-halved text-amber-700 text-sm mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-bold text-amber-900">
                        Verify Account Ownership Automatically
                      </p>
                      <p className="text-xs leading-relaxed text-amber-900/90">
                        {phoneOwnerVerify.message}
                      </p>
                    </div>
                  </div>

                  {ownerInlineError && (
                    <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                      {ownerInlineError}
                    </p>
                  )}

                  {phoneOwnerVerify.canVerifyWithRecoveryPin && (
                    <div className="rounded-lg border border-amber-200 bg-white/90 p-3 space-y-2">
                      <p className="text-xs font-semibold text-stone-800">
                        Option 1: Enter your 6-digit Account Recovery PIN
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          ref={ownerPinInputRef}
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="off"
                          placeholder="6-digit Recovery PIN"
                          value={ownerRecoveryPin}
                          onChange={(e) =>
                            setOwnerRecoveryPin(e.target.value.replace(/\D+/g, '').slice(0, 6))
                          }
                          className="flex-1 px-3 py-2 text-xs sm:text-sm tracking-[0.2em] font-mono tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                        />
                        <button
                          type="button"
                          disabled={Boolean(ownerVerifyBusy)}
                          onClick={() => handleVerifyPhoneOwnerRecovery('pin')}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          {ownerVerifyBusy === 'pin' ? 'Verifying...' : 'Verify PIN & Continue'}
                        </button>
                      </div>
                    </div>
                  )}

                  {phoneOwnerVerify.canVerifyWithOrderDetails && (
                    <div className="rounded-lg border border-amber-200 bg-white/90 p-3 space-y-2">
                      <p className="text-xs font-semibold text-stone-800">
                        Verify with a Past Order (if your old Google account was deleted)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          ref={ownerOrderNumRef}
                          type="text"
                          maxLength={40}
                          placeholder="Order Number (e.g. NC-1001)"
                          value={ownerOrderNumber}
                          onChange={(e) => setOwnerOrderNumber(e.target.value)}
                          className="px-3 py-2 text-xs sm:text-sm uppercase bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                        />
                        <input
                          ref={ownerOrderPinRef}
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="6-digit Delivery Pincode"
                          value={ownerOrderPincode}
                          onChange={(e) =>
                            setOwnerOrderPincode(e.target.value.replace(/\D+/g, '').slice(0, 6))
                          }
                          className="px-3 py-2 text-xs sm:text-sm tabular-nums font-mono bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(ownerVerifyBusy)}
                        onClick={() => handleVerifyPhoneOwnerRecovery('order')}
                        className="w-full sm:w-auto px-3.5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {ownerVerifyBusy === 'order' ? 'Verifying...' : 'Verify Order & Continue'}
                      </button>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-0.5">
                    {phoneOwnerVerify.requiresExistingGoogleVerification && (
                      <button
                        type="button"
                        onClick={() => void launchGoogleOAuth('verify_owner')}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#431067] bg-white hover:bg-sand border border-[#431067]/30 rounded-lg shadow-sm transition-colors cursor-pointer"
                      >
                        <i className="fa-brands fa-google text-[11px]" aria-hidden="true" />
                        <span>Verify Previous Google Account</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setOwnerVerifyToken('');
                        ownerVerifyTokenRef.current = '';
                        switchTab('signin');
                        showInfo('Click "Sign in with Google" to access your existing account.');
                        window.setTimeout(() => googleSigninBtnRef.current?.focus(), 30);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
                    >
                      <span>Sign In Instead</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOwnerVerifyToken('');
                        ownerVerifyTokenRef.current = '';
                        setPhoneOwnerVerify(null);
                        setOwnerInlineError('');
                        window.setTimeout(() => {
                          regWhatsappRef.current?.focus();
                          regWhatsappRef.current?.select();
                        }, 20);
                      }}
                      className="inline-flex items-center justify-center px-3 py-2 text-xs font-semibold text-stone-700 bg-white hover:bg-stone-100 border border-stonewarm rounded-lg transition-colors cursor-pointer"
                    >
                      Use Different Number
                    </button>
                  </div>
                </div>
              )}

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-stonewarm" />
                <span className="shrink mx-3 text-[11px] uppercase tracking-wider text-stone-400 font-semibold">
                  Registration Details
                </span>
                <div className="flex-grow border-t border-stonewarm" />
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="reg-full-name"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Full Name *
                  </label>
                  <input
                    ref={regFullNameRef}
                    id="reg-full-name"
                    type="text"
                    required
                    autoComplete="name"
                    placeholder="Enter your full name"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-whatsapp-number"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Mobile / WhatsApp Number *
                  </label>
                  <input
                    ref={regWhatsappRef}
                    id="reg-whatsapp-number"
                    type="tel"
                    required
                    inputMode="tel"
                    placeholder="10-digit mobile / WhatsApp number"
                    value={regWhatsapp}
                    onChange={(e) => {
                      setRegWhatsapp(e.target.value);
                      setOwnerVerifyToken('');
                      ownerVerifyTokenRef.current = '';
                      setPhoneOwnerVerify(null);
                      setOwnerInlineError('');
                    }}
                    className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-recovery-pin"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    6-Digit Account Recovery PIN *
                  </label>
                  <div className="relative">
                    <input
                      ref={regRecoveryPinRef}
                      id="reg-recovery-pin"
                      type={showRegPin ? 'text' : 'password'}
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoComplete="new-password"
                      placeholder="Enter 6-digit numeric PIN"
                      value={regRecoveryPin}
                      onChange={(e) =>
                        setRegRecoveryPin(e.target.value.replace(/\D+/g, '').slice(0, 6))
                      }
                      className="w-full px-3.5 py-2.5 pr-14 text-sm tracking-[0.2em] font-mono tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPin((prev) => !prev)}
                      className="absolute inset-y-0 right-2.5 my-auto px-2 py-1 text-[11px] font-semibold text-[#431067] hover:underline cursor-pointer"
                    >
                      {showRegPin ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">
                    Used to recover your account and map a new contact even if you ever lose access
                    to both Google and email.
                  </p>
                </div>

                <div className="rounded-xl border border-stonewarm bg-sand/50 p-3">
                  <label className="flex items-start gap-2.5 text-xs text-stone-800 cursor-pointer select-none">
                    <input
                      ref={regAcceptPoliciesRef}
                      id="reg-accept-policies"
                      type="checkbox"
                      required
                      checked={regAcceptPolicies}
                      onChange={(e) => setRegAcceptPolicies(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-stonewarm text-[#431067] focus:ring-[#431067] shrink-0"
                    />
                    <span className="leading-relaxed">
                      I agree to Neydhal Clothing&apos;s{' '}
                      <Link
                        to="/policies?tab=terms"
                        onClick={(e) => {
                          e.preventDefault();
                          void openPolicyPreviewModal('terms');
                        }}
                        className="font-semibold text-[#431067] hover:underline underline-offset-2"
                      >
                        Terms &amp; Conditions
                      </Link>
                      ,{' '}
                      <Link
                        to="/policies?tab=returns"
                        onClick={(e) => {
                          e.preventDefault();
                          void openPolicyPreviewModal('returns');
                        }}
                        className="font-semibold text-[#431067] hover:underline underline-offset-2"
                      >
                        Return &amp; Refund Policy
                      </Link>
                      ,{' '}
                      <Link
                        to="/policies?tab=shipping"
                        onClick={(e) => {
                          e.preventDefault();
                          void openPolicyPreviewModal('shipping');
                        }}
                        className="font-semibold text-[#431067] hover:underline underline-offset-2"
                      >
                        Shipping Policy
                      </Link>
                      , and{' '}
                      <Link
                        to="/policies?tab=privacy"
                        onClick={(e) => {
                          e.preventDefault();
                          void openPolicyPreviewModal('privacy');
                        }}
                        className="font-semibold text-[#431067] hover:underline underline-offset-2"
                      >
                        Privacy Policy
                      </Link>
                      . *
                    </span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={regSignupDisabled}
                  aria-disabled={regSignupDisabled}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-stone-800 bg-white hover:bg-sand/60 border border-stonewarm rounded-lg shadow-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
                >
                  <GoogleIcon />
                  <span>{googleSignupBtnLabel}</span>
                </button>
                <p
                  className={
                    regIncomplete
                      ? 'text-[11px] text-stone-500 text-center'
                      : 'text-[11px] text-emerald-700 font-medium text-center'
                  }
                >
                  {regGateHintText}
                </p>
              </form>

              <p className="text-center text-xs text-stone-600 pt-1">
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => switchTab('signin')}
                  className="font-semibold text-[#431067] hover:underline underline-offset-2 cursor-pointer"
                >
                  Sign In
                </button>
              </p>
            </section>
          )}
        </div>
      </div>

      {/* Account Rebinding Confirmation Modal */}
      {pendingRebind && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rebind-modal-title"
        >
          <div
            className="fixed inset-0 bg-stone-950/65 backdrop-blur-[2px]"
            onClick={() => closeRebindConfirmModal(true)}
          />
          <div className="relative z-10 w-full max-w-md bg-white border border-stonewarm rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#431067] text-white flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[#E6C77A] font-semibold">
                  Neydhal Clothing · Account Match
                </p>
                <h2 id="rebind-modal-title" className="font-display text-lg sm:text-xl font-semibold">
                  Existing Account Found
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => closeRebindConfirmModal(true)}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs font-medium text-stone-700 bg-sand/70 border border-stonewarm rounded-lg px-3 py-2">
                {rebindConflictSummary}
              </p>

              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs sm:text-[13px] leading-relaxed font-semibold text-rose-800">
                If you choose to go with the below data your old data will be mapped to the new data
                and your old data will be permanently deleted.
              </div>

              <div className="rounded-xl border border-stonewarm bg-ivory p-3.5 space-y-2.5">
                <p className="text-[11px] uppercase tracking-[0.12em] font-semibold text-stone-500">
                  New Registration Data Preview
                </p>
                <div className="flex items-center gap-2.5 pb-2 border-b border-stonewarm/70">
                  {isHttpsUrl(pendingRebind.preview?.avatarUrl) && !rebindAvatarHidden && (
                    <img
                      src={pendingRebind.preview?.avatarUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      onError={() => setRebindAvatarHidden(true)}
                      className="w-8 h-8 rounded-full object-cover border border-stonewarm shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-[11px] text-stone-500 font-medium">Google Account</p>
                    <p className="text-xs sm:text-sm font-semibold text-stone-900 truncate">
                      {String(pendingRebind.preview?.googleEmail || '')}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-stone-500 font-medium">Full Name</span>
                    <span className="font-semibold text-stone-900 text-right">
                      {String(pendingRebind.preview?.fullName || '')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-stone-500 font-medium">Mobile / WhatsApp</span>
                    <span className="font-semibold text-stone-900 tabular-nums text-right">
                      {String(pendingRebind.preview?.whatsappNumber || '')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-stone-500 font-medium">UPI Number / ID</span>
                    <span className="font-semibold text-stone-900 text-right">
                      {String(pendingRebind.preview?.upiNumber || '')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-1">
                <button
                  ref={rebindCancelBtnRef}
                  type="button"
                  disabled={isRebinding}
                  onClick={() => closeRebindConfirmModal(true)}
                  className="w-full sm:w-auto px-4 py-2.5 text-xs sm:text-sm font-semibold text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isRebinding}
                  onClick={confirmRebindAccount}
                  className="w-full sm:w-auto px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isRebinding ? 'Updating Account...' : 'Continue with New Data'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Store Policy Preview Modal */}
      {policyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="policy-preview-title"
        >
          <div
            className="fixed inset-0 bg-stone-950/65 backdrop-blur-[2px]"
            onClick={() => setPolicyModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-xl max-h-[85vh] bg-white border border-stonewarm rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-[#431067] text-white flex items-center justify-between gap-3 shrink-0">
              <div>
                <p className="text-[11px] uppercase tracking-[0.16em] text-[#E6C77A] font-semibold">
                  Neydhal Clothing · Policies
                </p>
                <h2 id="policy-preview-title" className="font-display text-lg font-semibold">
                  {POLICY_TAB_TITLES[policyModalTab]}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close policy preview"
                onClick={() => setPolicyModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="px-5 py-2.5 bg-ivory border-b border-stonewarm flex flex-wrap gap-1.5 shrink-0">
              {(['terms', 'returns', 'shipping', 'privacy'] as PolicyTabKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPolicyModalTab(key)}
                  className={
                    policyModalTab === key
                      ? 'px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#431067] text-white cursor-pointer'
                      : 'px-2.5 py-1 text-[11px] font-semibold rounded-md bg-white border border-stonewarm text-stone-700 cursor-pointer'
                  }
                >
                  {POLICY_TAB_SHORT_LABELS[key]}
                </button>
              ))}
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-xs sm:text-[13px] text-stone-700 leading-relaxed flex-1">
              {policyLoading || !cachedPolicies ? (
                <p className="text-stone-500">
                  {policyLoading ? 'Loading store policy…' : 'Policy details unavailable.'}
                </p>
              ) : policyBlocks.length > 0 ? (
                policyBlocks
              ) : (
                <p className="text-stone-500">Policy details unavailable.</p>
              )}
            </div>
            <div className="px-5 py-3.5 bg-ivory border-t border-stonewarm flex flex-wrap items-center justify-between gap-2 shrink-0">
              <Link
                to="/policies"
                onClick={() => setPolicyModalOpen(false)}
                className="text-xs font-semibold text-[#431067] hover:underline underline-offset-2"
              >
                Open Full Policies Page
              </Link>
              <button
                type="button"
                onClick={() => {
                  setRegAcceptPolicies(true);
                  setPolicyModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer"
              >
                Accept &amp; Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomerLoginPage;
