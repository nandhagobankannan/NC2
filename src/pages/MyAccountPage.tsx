import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useBagWishlist } from '../context/BagWishlistContext';
import {
  BAG_STORAGE_KEY,
  BAG_SYNCED_CUSTOMER_KEY,
  CUSTOMER_ORDERS_KEY,
  CUST_BEARER_KEY,
  GUEST_BAG_DIRTY_KEY,
  INDIA_STATES_AND_UTS,
  formatCustomerDisplayCode,
  getCustomerAuthHeaders,
  writeCustToken,
} from '../lib/customerAuth';
import { usePortalPageMeta } from '../lib/portalAuth';
import type { CustomerProfile, CustomerSavedAddress } from '../types/store';

interface RecoveryPinState {
  loaded: boolean;
  hasRecoveryPin: boolean;
  canReveal: boolean;
  pin: string;
  revealed: boolean;
}

interface AddressFormState {
  label: string;
  recipientName: string;
  phone: string;
  doorNumber: string;
  streetName: string;
  townVillage: string;
  cityName: string;
  deliveryState: string;
  pincode: string;
  isDefault: boolean;
}

const EMPTY_ADDRESS_FORM: AddressFormState = {
  label: '',
  recipientName: '',
  phone: '',
  doorNumber: '',
  streetName: '',
  townVillage: '',
  cityName: '',
  deliveryState: '',
  pincode: '',
  isDefault: true,
};

const RECOVERY_SUPPORT_MAILTO =
  'mailto:support@neydhalclothing.in?subject=Account%20Recovery%20%26%20Sync%20Request&body=Hello%20Neydhal%20Clothing%20Support%2C%0A%0AI%20forgot%20my%20Account%20Recovery%20PIN%20and%20need%20help%20syncing%20with%20my%20old%20account.%0A%0AOld%20Account%20Details%20(Name%20%2F%20Old%20Email%20%2F%20Order%20ID)%3A%20%0AOld%20Phone%20Number%3A%20%0ANew%20Gmail%20ID%20to%20Link%3A%20%0ANew%20Phone%20Number%20to%20Link%20(Optional)%3A%20%0A%0AThank%20you.';

const INDIAN_STATES = INDIA_STATES_AND_UTS.filter((entry) => entry.type === 'State');
const UNION_TERRITORIES = INDIA_STATES_AND_UTS.filter((entry) => entry.type === 'UT');

function isHttpsAvatarUrl(raw?: string): boolean {
  return Boolean(raw && /^https:\/\//i.test(String(raw).trim()));
}

export const MyAccountPage: React.FC = () => {
  usePortalPageMeta('My Account — Neydhal Clothing');
  const navigate = useNavigate();
  const location = useLocation();
  const { bagCount, wishlistCount, openBag } = useBagWishlist();

  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState<CustomerProfile | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Profile form state
  const [profName, setProfName] = useState('');
  const [profEmail, setProfEmail] = useState('');
  const [profWhatsapp, setProfWhatsapp] = useState('');
  const [profSameUpi, setProfSameUpi] = useState(false);
  const [savedUpiNumber, setSavedUpiNumber] = useState('');
  const [profSaving, setProfSaving] = useState(false);
  const [profErr, setProfErr] = useState('');
  const [profOk, setProfOk] = useState('');

  // Recovery PIN state
  const [pinTab, setPinTab] = useState<'view' | 'update'>('view');
  const [pinState, setPinState] = useState<RecoveryPinState>({
    loaded: false,
    hasRecoveryPin: false,
    canReveal: false,
    pin: '',
    revealed: false,
  });
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [showNewPinInput, setShowNewPinInput] = useState(false);
  const [pinSaving, setPinSaving] = useState(false);
  const [pinErr, setPinErr] = useState('');
  const [pinOk, setPinOk] = useState('');

  // Address state
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addrFormVisible, setAddrFormVisible] = useState(true);
  const [addrForm, setAddrForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM);
  const [addrSaving, setAddrSaving] = useState(false);
  const [addrErr, setAddrErr] = useState('');
  const [addrOk, setAddrOk] = useState('');

  // Delete account modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteAck, setDeleteAck] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteCompleted, setDeleteCompleted] = useState(false);
  const [deleteSuccessCopy, setDeleteSuccessCopy] = useState('');
  const [deleteOrdersNote, setDeleteOrdersNote] = useState('');

  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const pinConfirmRef = useRef<HTMLInputElement | null>(null);
  const addrDoorRef = useRef<HTMLInputElement | null>(null);
  const addrPincodeRef = useRef<HTMLInputElement | null>(null);

  const resetAddressForm = useCallback(
    (sourceCustomer: CustomerProfile | null, prefill = true) => {
      setEditingAddressId(null);
      setAddrForm({
        ...EMPTY_ADDRESS_FORM,
        recipientName: prefill && sourceCustomer ? sourceCustomer.fullName || '' : '',
        phone: prefill && sourceCustomer ? sourceCustomer.whatsappNumber || '' : '',
        isDefault: true,
      });
    },
    []
  );

  const applyCustomer = useCallback(
    (nextCustomer: CustomerProfile, preserveEditingForm = false) => {
      setCustomer(nextCustomer);
      setAvatarFailed(false);
      setProfName(nextCustomer.fullName || '');
      setProfEmail(nextCustomer.email || '');
      setProfWhatsapp(nextCustomer.whatsappNumber || '');
      setSavedUpiNumber(nextCustomer.upiNumber || '');
      setProfSameUpi(
        Boolean(nextCustomer.whatsappNumber) &&
          nextCustomer.upiNumber === nextCustomer.whatsappNumber
      );

      const list = Array.isArray(nextCustomer.savedAddresses) ? nextCustomer.savedAddresses : [];
      if (list.length === 0) {
        setAddrFormVisible(true);
        if (!preserveEditingForm) {
          setEditingAddressId(null);
          setAddrForm((prev) =>
            prev.doorNumber.trim()
              ? prev
              : {
                  ...EMPTY_ADDRESS_FORM,
                  recipientName: nextCustomer.fullName || '',
                  phone: nextCustomer.whatsappNumber || '',
                  isDefault: true,
                }
          );
        }
      } else if (!preserveEditingForm) {
        setAddrFormVisible(false);
      }
    },
    []
  );

  const loadPresetRecoveryPin = useCallback(async (keepHidden = true) => {
    if (keepHidden) {
      setPinState((prev) => ({ ...prev, revealed: false }));
    }
    try {
      const res = await fetch('/api/customer/recovery-pin', {
        credentials: 'include',
        cache: 'no-store',
        headers: getCustomerAuthHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        hasRecoveryPin?: boolean;
        canReveal?: boolean;
        recoveryPin?: string;
      };
      if (res.ok && data?.ok) {
        setPinState((prev) => ({
          loaded: true,
          hasRecoveryPin: Boolean(data.hasRecoveryPin),
          canReveal: Boolean(data.canReveal),
          pin: typeof data.recoveryPin === 'string' ? data.recoveryPin : '',
          revealed: keepHidden ? false : prev.revealed,
        }));
      } else {
        setPinState((prev) => ({ ...prev, loaded: true }));
      }
    } catch {
      setPinState((prev) => ({ ...prev, loaded: true }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const res = await fetch('/api/customer/auth/status', {
          credentials: 'include',
          cache: 'no-store',
          headers: getCustomerAuthHeaders(),
        });
        const status = (await res.json().catch(() => ({}))) as {
          authenticated?: boolean;
          customer?: CustomerProfile;
        };
        if (!active) return;
        if (!status.authenticated || !status.customer) {
          writeCustToken(CUST_BEARER_KEY, '');
          navigate('/customer-login', { replace: true });
          return;
        }
        applyCustomer(status.customer);
        setLoading(false);
        void loadPresetRecoveryPin(true);
        try {
          window.dispatchEvent(
            new CustomEvent('nc:customer-auth-updated', {
              detail: { authenticated: true, customer: status.customer },
            })
          );
        } catch {
          // ignore
        }
      } catch {
        if (!active) return;
        writeCustToken(CUST_BEARER_KEY, '');
        navigate('/customer-login', { replace: true });
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [applyCustomer, loadPresetRecoveryPin, navigate]);

  // Smooth scroll to hash sections (e.g., #account-deletion or #saved-addresses)
  useEffect(() => {
    if (loading || !location.hash) return;
    const targetId = location.hash.replace(/^#/, '');
    if (!targetId) return;
    const timer = window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [loading, location.hash]);

  const handleClosePage = () => {
    try {
      if (document.referrer) {
        const refUrl = new URL(document.referrer);
        const blocked = new Set([
          '/customer-login',
          '/customer-login.html',
          '/my-account',
          '/my-account.html',
          '/auth/callback',
        ]);
        if (
          refUrl.origin === window.location.origin &&
          !blocked.has(refUrl.pathname) &&
          !refUrl.pathname.startsWith('/api/')
        ) {
          window.location.href = refUrl.toString();
          return;
        }
      }
    } catch {
      // fallback to home
    }
    navigate('/');
  };

  const handleSignOut = async () => {
    await fetch('/api/customer/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: getCustomerAuthHeaders({ 'X-Requested-With': 'XMLHttpRequest' }),
    }).catch(() => {});
    writeCustToken(CUST_BEARER_KEY, '');
    try {
      window.localStorage.removeItem(CUSTOMER_ORDERS_KEY);
      window.localStorage.removeItem('ananta_couture_wishlist_v1');
      window.localStorage.removeItem('nc_wishlist_synced_customer_v1');
      window.localStorage.removeItem('nc_guest_wishlist_dirty_v1');
      window.localStorage.removeItem(BAG_STORAGE_KEY);
      window.localStorage.removeItem(BAG_SYNCED_CUSTOMER_KEY);
      window.localStorage.removeItem(GUEST_BAG_DIRTY_KEY);
    } catch {
      // ignore
    }
    try {
      window.dispatchEvent(
        new CustomEvent('nc:customer-auth-updated', {
          detail: { authenticated: false, customer: null },
        })
      );
    } catch {
      // ignore
    }
    navigate('/customer-login', { replace: true });
  };

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfErr('');
    setProfOk('');
    setProfSaving(true);
    try {
      const res = await fetch('/api/customer/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify({
          fullName: profName.trim(),
          email: profEmail.trim(),
          whatsappNumber: profWhatsapp.trim(),
          upiNumber: profSameUpi
            ? profWhatsapp.trim()
            : savedUpiNumber || profWhatsapp.trim(),
          useBothForCheckout: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customer?: CustomerProfile;
      };
      if (!res.ok || !data.customer) {
        throw new Error(data.error || 'Could not update profile.');
      }
      applyCustomer(data.customer, Boolean(editingAddressId));
      try {
        window.dispatchEvent(
          new CustomEvent('nc:customer-auth-updated', {
            detail: { authenticated: true, customer: data.customer },
          })
        );
      } catch {
        // ignore
      }
      setProfOk('Account details updated successfully.');
    } catch (errRaw) {
      setProfErr(errRaw instanceof Error ? errRaw.message : 'Update failed.');
    } finally {
      setProfSaving(false);
    }
  };

  const handleRecoveryPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinErr('');
    setPinOk('');
    const pin = newPin.trim();
    const confirmPin = confirmNewPin.trim();
    if (!/^\d{6}$/.test(pin)) {
      setPinErr('Please enter a valid 6-digit numeric Recovery PIN.');
      pinInputRef.current?.focus();
      return;
    }
    if (pin !== confirmPin) {
      setPinErr('Both 6-digit Recovery PIN entries must match.');
      pinConfirmRef.current?.focus();
      return;
    }

    setPinSaving(true);
    try {
      const res = await fetch('/api/customer/recovery-pin', {
        method: 'POST',
        credentials: 'include',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify({ recoveryPin: pin }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customer?: CustomerProfile;
      };
      if (!res.ok || !data.customer) {
        throw new Error(data.error || 'Could not save Recovery PIN.');
      }
      setNewPin('');
      setConfirmNewPin('');
      setShowNewPinInput(false);
      setPinState({
        loaded: true,
        hasRecoveryPin: true,
        canReveal: true,
        pin,
        revealed: false,
      });
      applyCustomer(data.customer, Boolean(editingAddressId));
      void loadPresetRecoveryPin(true);
      setPinOk(
        'Account Recovery PIN saved securely. View Preset PIN now reflects your updated PIN.'
      );
    } catch (errRaw) {
      setPinErr(errRaw instanceof Error ? errRaw.message : 'Could not save Recovery PIN.');
    } finally {
      setPinSaving(false);
    }
  };

  const openAddressForm = (addressObj: CustomerSavedAddress | null) => {
    setAddrErr('');
    setAddrOk('');
    if (addressObj) {
      setEditingAddressId(addressObj.id);
      setAddrForm({
        label: addressObj.label || '',
        recipientName: addressObj.recipientName || customer?.fullName || '',
        phone: addressObj.phone || customer?.whatsappNumber || '',
        doorNumber: addressObj.doorNumber || '',
        streetName: addressObj.streetName || '',
        townVillage: addressObj.townVillage || '',
        cityName: addressObj.cityName || '',
        deliveryState: addressObj.deliveryState || '',
        pincode: addressObj.pincode || '',
        isDefault: Boolean(addressObj.isDefault),
      });
    } else {
      resetAddressForm(customer, true);
    }
    setAddrFormVisible(true);
    window.setTimeout(() => addrDoorRef.current?.focus(), 30);
  };

  const handleSetDefaultAddress = async (addrId: string) => {
    setAddrErr('');
    setAddrOk('');
    try {
      const res = await fetch(`/api/customer/addresses/${encodeURIComponent(addrId)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify({ isDefault: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customer?: CustomerProfile;
      };
      if (!res.ok || !data.customer) {
        throw new Error(data.error || 'Could not update default address.');
      }
      applyCustomer(data.customer, Boolean(editingAddressId));
      setAddrOk('Default delivery address updated.');
    } catch (errRaw) {
      setAddrErr(errRaw instanceof Error ? errRaw.message : 'Could not update default address.');
    }
  };

  const handleDeleteAddress = async (addrId: string) => {
    setAddrErr('');
    setAddrOk('');
    try {
      const res = await fetch(`/api/customer/addresses/${encodeURIComponent(addrId)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getCustomerAuthHeaders({ 'X-Requested-With': 'XMLHttpRequest' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customer?: CustomerProfile;
      };
      if (!res.ok || !data.customer) {
        throw new Error(data.error || 'Could not remove address.');
      }
      const nextPreserve = editingAddressId !== null && editingAddressId !== addrId;
      if (editingAddressId === addrId) {
        setEditingAddressId(null);
      }
      applyCustomer(data.customer, nextPreserve);
      setAddrOk('Saved address removed.');
    } catch (errRaw) {
      setAddrErr(errRaw instanceof Error ? errRaw.message : 'Could not remove address.');
    }
  };

  const handleAddressSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrErr('');
    setAddrOk('');
    const pincodeDigits = addrForm.pincode.replace(/\D+/g, '');
    if (pincodeDigits.length !== 6) {
      setAddrErr('Please enter a valid 6-digit pincode.');
      addrPincodeRef.current?.focus();
      return;
    }

    const payload = {
      label: addrForm.label.trim(),
      recipientName: addrForm.recipientName.trim(),
      phone: addrForm.phone.trim(),
      doorNumber: addrForm.doorNumber.trim(),
      streetName: addrForm.streetName.trim(),
      townVillage: addrForm.townVillage.trim(),
      cityName: addrForm.cityName.trim(),
      deliveryState: addrForm.deliveryState.trim(),
      pincode: pincodeDigits,
      isDefault: Boolean(addrForm.isDefault),
    };

    setAddrSaving(true);
    try {
      const wasEdit = Boolean(editingAddressId);
      const url = editingAddressId
        ? `/api/customer/addresses/${encodeURIComponent(editingAddressId)}`
        : '/api/customer/addresses';
      const method = editingAddressId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customer?: CustomerProfile;
      };
      if (!res.ok || !data.customer) {
        throw new Error(data.error || 'Could not save delivery address.');
      }
      setEditingAddressId(null);
      applyCustomer(data.customer, false);
      setAddrOk(wasEdit ? 'Delivery address updated.' : 'Delivery address saved for checkout.');
    } catch (errRaw) {
      setAddrErr(errRaw instanceof Error ? errRaw.message : 'Could not save delivery address.');
    } finally {
      setAddrSaving(false);
    }
  };

  const openDeleteModal = () => {
    setDeleteCompleted(false);
    setDeleteAck(false);
    setDeleteConfirmText('');
    setDeleteError('');
    setDeleteOrdersNote('');
    setDeleteSuccessCopy('');
    setDeleteModalOpen(true);
  };

  const closeDeleteModal = useCallback(() => {
    if (deleteCompleted) {
      navigate('/', { replace: true });
      return;
    }
    setDeleteModalOpen(false);
  }, [deleteCompleted, navigate]);

  useEffect(() => {
    if (!deleteModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDeleteModal();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closeDeleteModal, deleteModalOpen]);

  const handleConfirmDeleteAccount = async () => {
    const confirmText = deleteConfirmText.trim().toUpperCase();
    if (!deleteAck || confirmText !== 'DELETE') return;
    setDeleteSubmitting(true);
    setDeleteError('');
    try {
      const res = await fetch('/api/customer/account/request-deletion', {
        method: 'POST',
        credentials: 'include',
        headers: getCustomerAuthHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        }),
        body: JSON.stringify({ confirmText }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        scheduledFor?: string;
        activeOrdersCount?: number;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not process account deletion request.');
      }
      setDeleteCompleted(true);
      writeCustToken(CUST_BEARER_KEY, '');
      try {
        window.dispatchEvent(
          new CustomEvent('nc:customer-auth-updated', {
            detail: { authenticated: false, customer: null },
          })
        );
      } catch {
        // ignore
      }
      let deadlineText = 'in 15 days';
      if (data.scheduledFor) {
        const d = new Date(data.scheduledFor);
        if (!Number.isNaN(d.getTime())) {
          deadlineText =
            'on ' +
            d.toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            });
        }
      }
      setDeleteSuccessCopy(
        `Your account has been deactivated and signed out immediately. Sign back in with the same email or WhatsApp number before ${deadlineText} to restore it. After that date, your personal data will be permanently deleted.`
      );
      const cnt = Number(data.activeOrdersCount) || 0;
      if (cnt > 0) {
        setDeleteOrdersNote(
          `Note: You have ${cnt} ${cnt === 1 ? 'active order' : 'active orders'} in progress. Order fulfillment and GST invoice records will be retained as required by law.`
        );
      } else {
        setDeleteOrdersNote('');
      }
    } catch (errRaw) {
      setDeleteError(
        errRaw instanceof Error
          ? errRaw.message
          : 'Could not delete account. Please try again.'
      );
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const savedAddresses = Array.isArray(customer?.savedAddresses) ? customer.savedAddresses : [];
  const custCode = formatCustomerDisplayCode(customer?.whatsappNumber, customer?.customerCode);
  const avatarValid = isHttpsAvatarUrl(customer?.avatarUrl) && !avatarFailed;
  const deleteReady = deleteAck && deleteConfirmText.trim().toUpperCase() === 'DELETE';

  return (
    <div className="flex-1 w-full lg:max-w-[94%] 2xl:max-w-[90%] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-28 sm:py-8 lg:pb-12">
      <div className="flex items-center justify-between gap-3 mb-4">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#431067]/80">
          My Account
        </span>
        <button
          type="button"
          onClick={handleClosePage}
          aria-label="Close My Account page"
          title="Close My Account"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-white hover:bg-sand hover:text-[#431067] border border-stonewarm rounded-lg shadow-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#431067]"
        >
          <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
          <span>Close</span>
        </button>
      </div>

      {loading || !customer ? (
        <div className="bg-white border border-stonewarm rounded-2xl p-8 text-center shadow-sm">
          <div className="w-10 h-10 rounded-full border-2 border-[#431067] border-t-transparent animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-stone-600">Opening your Neydhal account...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Profile Header Card */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-7 shadow-sm flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 sm:gap-4 min-w-0 flex-1">
              {avatarValid ? (
                <img
                  src={customer.avatarUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border border-stonewarm object-cover shrink-0 mt-0.5"
                />
              ) : (
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#431067] text-gold-soft flex items-center justify-center font-display text-lg sm:text-xl font-bold shrink-0 mt-0.5">
                  {(customer.fullName || 'N').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-xl sm:text-2xl font-semibold text-stone-900 break-words leading-snug">
                    {customer.fullName || 'Customer Account'}
                  </h1>
                  {custCode && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#F3ECF8] border border-[#431067]/25 font-mono text-xs font-bold text-[#431067] tracking-wide shrink-0">
                      Customer ID: {custCode}
                    </span>
                  )}
                  {customer.googleLinked && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800 shrink-0">
                      <i className="fa-brands fa-google text-[10px]" aria-hidden="true" />
                      <span>Google Linked</span>
                    </span>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1 sm:gap-x-4 text-xs sm:text-sm text-stone-600 leading-relaxed">
                  {customer.email && (
                    <span className="inline-flex items-center gap-1.5 break-all">
                      <i
                        className="fa-regular fa-envelope text-[11px] text-[#431067] shrink-0"
                        aria-hidden="true"
                      />
                      <span>{customer.email}</span>
                    </span>
                  )}
                  {customer.whatsappNumber && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                      <i
                        className="fa-brands fa-whatsapp text-xs text-emerald-700 shrink-0"
                        aria-hidden="true"
                      />
                      <span>WhatsApp: {customer.whatsappNumber}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
            >
              <i className="fa-solid fa-right-from-bracket text-xs" aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          </section>

          {/* Quick Shortcuts */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Link
              to="/my-orders"
              className="bg-white hover:bg-sand/40 border border-stonewarm rounded-xl p-3.5 shadow-sm flex items-center gap-3 transition-colors"
            >
              <div className="w-8 h-8 rounded-lg bg-sand text-[#431067] flex items-center justify-center shrink-0">
                <i className="fa-solid fa-box-open text-xs" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-stone-900">My Orders</p>
                <p className="text-xs text-stone-500">Track status &amp; invoices</p>
              </div>
            </Link>
            <Link
              to="/wishlist"
              className="bg-white hover:bg-sand/40 border border-stonewarm rounded-xl p-3.5 shadow-sm flex items-center gap-3 transition-colors"
            >
              <div className="w-8 h-8 rounded-lg bg-sand text-[#431067] flex items-center justify-center shrink-0">
                <i className="fa-solid fa-heart text-xs" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-stone-900">My Wishlist</p>
                  {wishlistCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-sand text-[#431067] text-[10px] font-bold tabular-nums">
                      {wishlistCount}
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-500">Saved favourites</p>
              </div>
            </Link>
            <button
              type="button"
              onClick={openBag}
              className="w-full text-left bg-white hover:bg-sand/40 border border-stonewarm rounded-xl p-3.5 shadow-sm flex items-center gap-3 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-lg bg-sand text-[#431067] flex items-center justify-center shrink-0">
                <i className="fa-solid fa-bag-shopping text-xs" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-semibold text-stone-900">My Bag</p>
                  {bagCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-sand text-[#431067] text-[10px] font-bold tabular-nums">
                      {bagCount}
                    </span>
                  )}
                </div>
                <p className="text-xs text-stone-500">Review items &amp; checkout</p>
              </div>
            </button>
          </section>

          {/* Saved Profile & Checkout Preferences */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-7 shadow-sm space-y-5">
            <div className="border-b border-stonewarm/70 pb-3.5">
              <h2 className="font-display text-xl font-semibold text-stone-900">
                Saved Profile &amp; Checkout Preferences
              </h2>
              <p className="text-xs text-stone-500 mt-1">
                Manage your WhatsApp and UPI numbers used during checkout.
              </p>
            </div>

            {profErr && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
                {profErr}
              </p>
            )}
            {profOk && (
              <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                {profOk}
              </p>
            )}

            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="prof-full-name"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Full Name *
                  </label>
                  <input
                    id="prof-full-name"
                    type="text"
                    required
                    value={profName}
                    onChange={(e) => setProfName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="prof-email"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Email Address
                  </label>
                  <input
                    id="prof-email"
                    type="email"
                    value={profEmail}
                    onChange={(e) => setProfEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label
                    htmlFor="prof-whatsapp"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    WhatsApp Number *
                  </label>
                  <input
                    id="prof-whatsapp"
                    type="tel"
                    required
                    value={profWhatsapp}
                    onChange={(e) => setProfWhatsapp(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-stonewarm bg-sand/50 p-3.5">
                <label className="flex items-start gap-2.5 text-xs text-stone-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={profSameUpi}
                    onChange={(e) => setProfSameUpi(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-stonewarm text-[#431067]"
                  />
                  <span>UPI number is the same as my WhatsApp number</span>
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={profSaving}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  Save Account Details
                </button>
              </div>
            </form>
          </section>

          {/* Account Recovery PIN */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-7 shadow-sm space-y-4">
            <div className="border-b border-stonewarm/70 pb-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-semibold text-stone-900">
                  Account Recovery PIN
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  Primary sign-in uses Google OAuth 2.0. If you ever lose access to your Google
                  account or email, this 6-digit PIN lets you remap a new email, mobile number, or
                  Google account onto your existing account record. If you forget your PIN and need
                  to sync with an old account, email{' '}
                  <a
                    href={RECOVERY_SUPPORT_MAILTO}
                    className="font-semibold text-[#431067] hover:underline underline-offset-2"
                  >
                    support@neydhalclothing.in
                  </a>{' '}
                  with your old account details, old phone number, new Gmail ID, and optional new
                  phone number to link.
                </p>
              </div>
              <span
                className={
                  customer.hasRecoveryPin
                    ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-amber-300 bg-amber-50 text-amber-900'
                }
              >
                {customer.hasRecoveryPin ? 'PIN Configured' : 'Not Set Yet'}
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Recovery PIN options"
              className="inline-flex flex-wrap gap-1.5 p-1 rounded-xl bg-sand/70 border border-stonewarm"
            >
              <button
                type="button"
                role="tab"
                aria-selected={pinTab === 'view'}
                aria-controls="recovery-panel-view"
                onClick={() => {
                  setPinErr('');
                  setPinOk('');
                  setPinTab('view');
                  if (!pinState.loaded) void loadPresetRecoveryPin(true);
                }}
                className={
                  pinTab === 'view'
                    ? 'px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-white text-[#431067] border border-stonewarm shadow-xs transition-colors cursor-pointer'
                    : 'px-3.5 py-1.5 text-xs font-semibold rounded-lg text-stone-600 hover:text-[#431067] border border-transparent transition-colors cursor-pointer'
                }
              >
                View Preset PIN
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={pinTab === 'update'}
                aria-controls="recovery-panel-update"
                onClick={() => {
                  setPinErr('');
                  setPinOk('');
                  setPinTab('update');
                  window.setTimeout(() => pinInputRef.current?.focus(), 30);
                }}
                className={
                  pinTab === 'update'
                    ? 'px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-white text-[#431067] border border-stonewarm shadow-xs transition-colors cursor-pointer'
                    : 'px-3.5 py-1.5 text-xs font-semibold rounded-lg text-stone-600 hover:text-[#431067] border border-transparent transition-colors cursor-pointer'
                }
              >
                Update PIN
              </button>
            </div>

            {pinErr && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
                {pinErr}
              </p>
            )}
            {pinOk && (
              <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                {pinOk}
              </p>
            )}

            {pinTab === 'view' ? (
              <div id="recovery-panel-view" role="tabpanel" className="space-y-3">
                {!pinState.loaded ? (
                  <div className="rounded-xl border border-stonewarm bg-ivory/70 px-4 py-4 text-xs text-stone-600">
                    Loading your saved Recovery PIN...
                  </div>
                ) : !pinState.hasRecoveryPin ? (
                  <div className="rounded-xl border border-stonewarm bg-sand/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-stone-900">No Recovery PIN set yet</p>
                      <p className="text-xs text-stone-600">
                        Set a 6-digit PIN so you can view it here and recover access if your Google
                        account changes.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPinTab('update');
                        window.setTimeout(() => pinInputRef.current?.focus(), 30);
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      Set PIN Now
                    </button>
                  </div>
                ) : !pinState.canReveal || !pinState.pin ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-950">
                        Earlier PIN protected in one-way encrypted format
                      </p>
                      <p className="text-xs text-amber-900">
                        Your earlier Recovery PIN is active for verification, though it cannot be
                        displayed because it was stored before PIN viewing was enabled. Set a new
                        PIN in Update PIN to view or hide it here anytime.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setPinTab('update');
                        window.setTimeout(() => pinInputRef.current?.focus(), 30);
                      }}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors shrink-0 self-start sm:self-center cursor-pointer"
                    >
                      Update PIN
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-stonewarm bg-ivory/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-stone-800">
                        Registered / Preset 6-Digit PIN
                      </p>
                      <p className="font-mono text-lg sm:text-xl font-bold tracking-[0.28em] text-[#431067] tabular-nums select-none">
                        {pinState.revealed ? pinState.pin : '••••••'}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {pinState.revealed
                          ? 'Showing your active 6-digit Recovery PIN. Click Hide PIN to mask it.'
                          : 'Hidden for your privacy. Click Show PIN to view it.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPinState((prev) => ({ ...prev, revealed: !prev.revealed }))
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
                      >
                        <i
                          className={
                            pinState.revealed
                              ? 'fa-regular fa-eye-slash text-xs'
                              : 'fa-regular fa-eye text-xs'
                          }
                          aria-hidden="true"
                        />
                        <span>{pinState.revealed ? 'Hide PIN' : 'Show PIN'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div id="recovery-panel-update" role="tabpanel">
                <form onSubmit={handleRecoveryPinSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="acct-recovery-pin-input"
                        className="block text-xs font-semibold text-stone-800 mb-1"
                      >
                        New 6-Digit Recovery PIN *
                      </label>
                      <div className="relative">
                        <input
                          ref={pinInputRef}
                          id="acct-recovery-pin-input"
                          type={showNewPinInput ? 'text' : 'password'}
                          inputMode="numeric"
                          maxLength={6}
                          required
                          autoComplete="new-password"
                          placeholder="Enter 6-digit PIN"
                          value={newPin}
                          onChange={(e) =>
                            setNewPin(e.target.value.replace(/\D+/g, '').slice(0, 6))
                          }
                          className="w-full px-3.5 py-2.5 pr-14 text-sm tracking-[0.2em] font-mono tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPinInput((prev) => !prev)}
                          className="absolute inset-y-0 right-2.5 my-auto px-2 py-1 text-[11px] font-semibold text-[#431067] hover:underline cursor-pointer"
                        >
                          {showNewPinInput ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="acct-recovery-pin-confirm"
                        className="block text-xs font-semibold text-stone-800 mb-1"
                      >
                        Confirm 6-Digit Recovery PIN *
                      </label>
                      <input
                        ref={pinConfirmRef}
                        id="acct-recovery-pin-confirm"
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        autoComplete="new-password"
                        placeholder="Re-enter 6-digit PIN"
                        value={confirmNewPin}
                        onChange={(e) =>
                          setConfirmNewPin(e.target.value.replace(/\D+/g, '').slice(0, 6))
                        }
                        className="w-full px-3.5 py-2.5 text-sm tracking-[0.2em] font-mono tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={pinSaving}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {customer.hasRecoveryPin ? 'Update Recovery PIN' : 'Save Recovery PIN'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </section>

          {/* Saved Delivery Addresses */}
          <section
            id="saved-addresses"
            className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-7 shadow-sm space-y-5"
          >
            <div className="border-b border-stonewarm/70 pb-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-stone-900">
                  Saved Delivery Addresses
                </h2>
                <p className="text-xs text-stone-500 mt-1">
                  Save your delivery address here to select it directly during checkout.
                </p>
              </div>
              {savedAddresses.length > 0 && savedAddresses.length < 5 && !addrFormVisible && (
                <button
                  type="button"
                  onClick={() => openAddressForm(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/70 border border-[#431067]/25 rounded-lg transition-colors cursor-pointer"
                >
                  <i className="fa-solid fa-plus text-[11px]" aria-hidden="true" />
                  <span>Add New Address</span>
                </button>
              )}
            </div>

            {addrErr && (
              <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2.5">
                {addrErr}
              </p>
            )}
            {addrOk && (
              <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                {addrOk}
              </p>
            )}

            {savedAddresses.length > 0 && (
              <div className="space-y-3">
                {savedAddresses.map((addr) => {
                  const recName = addr.recipientName || customer.fullName || '';
                  const recPhone = addr.phone || customer.whatsappNumber || '';
                  const namePhone = [recName, recPhone].filter(Boolean).join(' · ');
                  return (
                    <div
                      key={addr.id}
                      className={
                        addr.isDefault
                          ? 'rounded-xl border border-[#431067]/40 bg-[#FAF5FF]/70 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3'
                          : 'rounded-xl border border-stonewarm bg-ivory/60 p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3'
                      }
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {addr.label && (
                            <span className="px-2 py-0.5 rounded bg-sand border border-stonewarm text-[11px] font-semibold text-[#431067]">
                              {addr.label}
                            </span>
                          )}
                          {addr.isDefault && (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                              Default
                            </span>
                          )}
                          {namePhone && (
                            <span className="text-xs font-semibold text-stone-900">{namePhone}</span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-stone-700 leading-relaxed">
                          {addr.doorNumber}, {addr.streetName}, {addr.townVillage}, {addr.cityName},{' '}
                          {addr.deliveryState} - {addr.pincode}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {!addr.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultAddress(addr.id)}
                            className="px-2.5 py-1.5 text-[11px] font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
                          >
                            Set Default
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openAddressForm(addr)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAddress(addr.id)}
                          className="px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {addrFormVisible && (
              <form onSubmit={handleAddressSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="addr-label"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Address Label <span className="font-normal text-stone-500">(Optional)</span>
                    </label>
                    <input
                      id="addr-label"
                      type="text"
                      maxLength={40}
                      placeholder="e.g. Home, Office"
                      value={addrForm.label}
                      onChange={(e) => setAddrForm((prev) => ({ ...prev, label: e.target.value }))}
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="addr-recipient-name"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Recipient Full Name
                    </label>
                    <input
                      id="addr-recipient-name"
                      type="text"
                      maxLength={100}
                      placeholder="Full name for delivery"
                      value={addrForm.recipientName}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, recipientName: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="addr-phone"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Delivery Contact Mobile
                    </label>
                    <input
                      id="addr-phone"
                      type="tel"
                      maxLength={15}
                      placeholder="10-digit mobile number"
                      value={addrForm.phone}
                      onChange={(e) => setAddrForm((prev) => ({ ...prev, phone: e.target.value }))}
                      className="w-full px-3.5 py-2.5 text-sm tabular-nums bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="addr-door"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Door / Flat / House Number *
                    </label>
                    <input
                      ref={addrDoorRef}
                      id="addr-door"
                      type="text"
                      required
                      placeholder="e.g. No. 12B / Flat 304"
                      value={addrForm.doorNumber}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, doorNumber: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="addr-street"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Street Name / Colony Name *
                    </label>
                    <input
                      id="addr-street"
                      type="text"
                      required
                      placeholder="e.g. Gandhi Road / Anna Nagar"
                      value={addrForm.streetName}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, streetName: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="addr-town"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Town / Village Name *
                    </label>
                    <input
                      id="addr-town"
                      type="text"
                      required
                      placeholder="Enter town or village name"
                      value={addrForm.townVillage}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, townVillage: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="addr-city"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      City Name *
                    </label>
                    <input
                      id="addr-city"
                      type="text"
                      required
                      placeholder="Enter city / district name"
                      value={addrForm.cityName}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, cityName: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="addr-state"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      State / Union Territory (India) *
                    </label>
                    <select
                      id="addr-state"
                      required
                      value={addrForm.deliveryState}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, deliveryState: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm bg-ivory border border-stonewarm rounded-lg text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    >
                      <option value="">Select State / Union Territory…</option>
                      <optgroup label="Indian States">
                        {INDIAN_STATES.map((entry) => (
                          <option key={entry.name} value={entry.name}>
                            {entry.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Union Territories">
                        {UNION_TERRITORIES.map((entry) => (
                          <option key={entry.name} value={entry.name}>
                            {entry.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="addr-pincode"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Pincode *
                    </label>
                    <input
                      ref={addrPincodeRef}
                      id="addr-pincode"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      placeholder="6-digit PIN"
                      value={addrForm.pincode}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, pincode: e.target.value }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm tabular-nums font-mono bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-stonewarm bg-sand/50 p-3">
                  <label className="flex items-start gap-2.5 text-xs text-stone-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={addrForm.isDefault}
                      onChange={(e) =>
                        setAddrForm((prev) => ({ ...prev, isDefault: e.target.checked }))
                      }
                      className="mt-0.5 w-4 h-4 rounded border-stonewarm text-[#431067]"
                    />
                    <span>Set as default delivery address on checkout</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  {savedAddresses.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAddressId(null);
                        setAddrErr('');
                        setAddrFormVisible(false);
                      }}
                      className="px-4 py-2.5 text-xs sm:text-sm font-semibold text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-lg transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={addrSaving}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {editingAddressId ? 'Update Address' : 'Save Delivery Address'}
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Self-Service Account Deletion */}
          <section
            id="account-deletion"
            className="bg-white border border-rose-200 rounded-2xl p-5 sm:p-7 shadow-sm space-y-4"
          >
            <div className="border-b border-rose-100 pb-3.5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rose-700">
                  Privacy &amp; Data Control
                </p>
                <h2 className="font-display text-xl font-semibold text-stone-900 mt-0.5">
                  Delete Account
                </h2>
                <p className="text-xs text-stone-600 mt-1 max-w-2xl leading-relaxed">
                  You can deactivate and delete your Neydhal Clothing account directly here at any
                  time. Your account signs out immediately with a{' '}
                  <strong>15-day restore window</strong> — sign back in with the same email or
                  WhatsApp number within 15 days to restore it. After 15 days, your personal data is
                  permanently deleted.
                </p>
              </div>
              <button
                type="button"
                onClick={openDeleteModal}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              >
                <i className="fa-solid fa-user-xmark text-[11px]" aria-hidden="true" />
                <span>Delete My Account</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-stone-700">
              <div className="rounded-xl bg-rose-50/60 border border-rose-100 p-3.5 space-y-1">
                <p className="font-semibold text-rose-900">1. Immediate Deactivation</p>
                <p className="leading-relaxed">
                  All active sessions are signed out and push alerts stop right away.
                </p>
              </div>
              <div className="rounded-xl bg-ivory border border-stonewarm p-3.5 space-y-1">
                <p className="font-semibold text-[#431067]">2. 15-Day Restore Window</p>
                <p className="leading-relaxed">
                  Sign back in within 15 days to cancel deletion and restore your account.
                </p>
              </div>
              <div className="rounded-xl bg-ivory border border-stonewarm p-3.5 space-y-1">
                <p className="font-semibold text-stone-900">3. Legal GST Exceptions</p>
                <p className="leading-relaxed">
                  Completed GST invoices, credit notes, and payment records stay as required by law.
                </p>
              </div>
            </div>

            <p className="text-[11px] text-stone-500">
              Prefer to read the full policy first?{' '}
              <Link
                to="/account-deletion"
                className="font-semibold text-[#431067] hover:underline underline-offset-2"
              >
                View Account &amp; Data Deletion Policy
              </Link>{' '}
              &middot;{' '}
              <Link
                to="/policies?tab=privacy"
                className="font-semibold text-[#431067] hover:underline underline-offset-2"
              >
                Privacy Policy
              </Link>
            </p>
          </section>
        </div>
      )}

      {/* Delete Account Confirmation Modal */}
      {deleteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="acct-delete-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDeleteModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 backdrop-blur-xs p-4"
        >
          <div className="w-full max-w-md bg-white border border-stonewarm rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-rose-700 text-white flex items-center justify-between gap-3">
              <h3 id="acct-delete-modal-title" className="font-display text-lg font-semibold">
                Confirm Account Deletion
              </h3>
              <button
                type="button"
                aria-label="Close delete account dialog"
                onClick={closeDeleteModal}
                className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 cursor-pointer"
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            </div>

            {!deleteCompleted ? (
              <div className="p-5 space-y-4">
                <p className="text-xs text-stone-700 leading-relaxed">
                  Your account will be <strong>deactivated immediately</strong> and signed out from
                  all devices. You have <strong>15 days</strong> to restore it by signing back in
                  with your same email or mobile number. After 15 days, your profile, saved
                  addresses, bag, and login details are permanently deleted.
                </p>

                <label className="flex items-start gap-2.5 text-xs text-stone-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deleteAck}
                    onChange={(e) => setDeleteAck(e.target.checked)}
                    className="mt-0.5 rounded border-stone-300 text-rose-700 focus:ring-rose-500"
                  />
                  <span>
                    I understand my account will be deactivated now and permanently deleted after 15
                    days (GST invoices and required legal records are retained).
                  </span>
                </label>

                <div>
                  <label
                    htmlFor="acct-delete-confirm-input"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Type <span className="font-mono text-rose-700">DELETE</span> to confirm
                  </label>
                  <input
                    id="acct-delete-confirm-input"
                    type="text"
                    autoComplete="off"
                    placeholder="DELETE"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono uppercase bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-600"
                  />
                </div>

                {deleteError && (
                  <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                    {deleteError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={closeDeleteModal}
                    className="px-4 py-2 text-xs font-semibold text-stone-700 bg-sand hover:bg-stonewarm/70 rounded-lg transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!deleteReady || deleteSubmitting}
                    onClick={handleConfirmDeleteAccount}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                  >
                    <i className="fa-solid fa-trash-can text-[11px]" aria-hidden="true" />
                    <span>Deactivate &amp; Delete</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-4 text-center">
                <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-700 border border-rose-200 mx-auto flex items-center justify-center">
                  <i className="fa-solid fa-check text-lg" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="font-display text-lg font-semibold text-stone-900">
                    Account Deactivated
                  </h4>
                  <p className="text-xs text-stone-700 leading-relaxed">{deleteSuccessCopy}</p>
                  {deleteOrdersNote && (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      {deleteOrdersNote}
                    </p>
                  )}
                </div>
                <Link
                  to="/"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg transition-colors"
                >
                  <i className="fa-solid fa-house text-[11px] text-gold-soft" aria-hidden="true" />
                  <span>Back to Home</span>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default MyAccountPage;
