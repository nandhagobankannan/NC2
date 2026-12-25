import React, { useEffect } from 'react';
import {
  STAFF_BEARER_KEY,
  readPortalToken,
  usePortalPageMeta,
  writePortalToken,
} from '../lib/portalAuth';

export const StaffRedirectPage: React.FC = () => {
  usePortalPageMeta('Staff Console — Neydhal Clothing');

  useEffect(() => {
    const bearer = readPortalToken(STAFF_BEARER_KEY);
    fetch('/api/staff/auth/status', {
      credentials: 'include',
      cache: 'no-store',
      headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
    })
      .then((res) => res.json())
      .then((data: { authenticated?: boolean }) => {
        if (data && data.authenticated) {
          window.location.replace('/admin.html?portal=staff');
        } else {
          writePortalToken(STAFF_BEARER_KEY, '');
          window.location.replace('/staff-login');
        }
      })
      .catch(() => {
        window.location.replace('/staff-login');
      });
  }, []);

  return (
    <div className="min-h-screen bg-[#FAF7FC] text-[#1B1224] flex items-center justify-center px-4">
      <div className="text-center space-y-2">
        <i className="fa-solid fa-spinner fa-spin text-xl text-[#431067]" aria-hidden="true" />
        <p className="text-sm font-semibold text-[#431067]">Opening operations console...</p>
      </div>
    </div>
  );
};
