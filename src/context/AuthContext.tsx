import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getCustomerAuthHeaders } from '../lib/customerAuth';
import type { CustomerProfile } from '../types/store';

interface AuthStatusResponse {
  authenticated: boolean;
  customer: CustomerProfile | null;
}

interface AuthContextValue {
  loading: boolean;
  authenticated: boolean;
  customer: CustomerProfile | null;
  refreshAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [customer, setCustomer] = useState<CustomerProfile | null>(null);

  const refreshAuth = useCallback(async () => {
    try {
      const res = await fetch('/api/customer/auth/status', {
        credentials: 'include',
        cache: 'no-store',
        headers: getCustomerAuthHeaders(),
      });
      const data = (await res.json().catch(() => ({}))) as AuthStatusResponse;
      setCustomer(res.ok && data.authenticated && data.customer ? data.customer : null);
    } catch {
      setCustomer(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
    const onAuthUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ authenticated?: boolean; customer?: CustomerProfile | null }>)?.detail;
      if (detail && typeof detail.authenticated === 'boolean') {
        setCustomer(detail.authenticated && detail.customer ? detail.customer : null);
        setLoading(false);
      } else {
        void refreshAuth();
      }
    };
    window.addEventListener('nc:customer-auth-updated', onAuthUpdated);
    return () => window.removeEventListener('nc:customer-auth-updated', onAuthUpdated);
  }, [refreshAuth]);

  const value = useMemo<AuthContextValue>(
    () => ({
      loading,
      authenticated: Boolean(customer),
      customer,
      refreshAuth,
    }),
    [loading, customer, refreshAuth]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
