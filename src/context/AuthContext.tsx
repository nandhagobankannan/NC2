import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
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
      const data = await apiFetch<AuthStatusResponse>('/api/customer/auth/status');
      setCustomer(data.authenticated && data.customer ? data.customer : null);
    } catch {
      setCustomer(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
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
