import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import {
  adminApiRequest,
  hasAdminPerm,
} from './adminApi';
import {
  INDIAN_STATES,
  type AdminBanner,
  type AdminConsoleSession,
  type AdminCourier,
  type AdminGstCategory,
  type AdminNotice,
  type AdminSellerTaxProfile,
  type AdminStoreSettings,
  type AdminYouTubeShort,
} from './adminTypes';

interface AdminSettingsTabProps {
  session: AdminConsoleSession;
  settings: AdminStoreSettings;
  notices: AdminNotice[];
  couriers: AdminCourier[];
  gstCategories: AdminGstCategory[];
  onRefresh: () => Promise<void>;
  onUnauthorized: () => void;
  onOpenShippingPackaging?: () => void;
}

type SettingsSubTab = 'delivery' | 'storefront' | 'permissions' | 'system';

const STAFF_PERM_KEYS: Array<{ key: string; label: string }> = [
  { key: 'staff_buckets', label: 'Orders & Staff Buckets' },
  { key: 'inventory', label: 'Inventory & Categories' },
  { key: 'offers', label: 'Offer Zone' },
  { key: 'analytics', label: 'Analytics, GST & Vault' },
  { key: 'notifications', label: 'Notifications & Alerts' },
  { key: 'settings_banners', label: 'Banners, Social & Policies' },
  { key: 'settings_delivery', label: 'Shipping, Packaging, Tax & Couriers' },
  { key: 'ledger_staffs', label: 'Ledger Directory' },
];

const EXTRA_ADMIN_PERM_KEYS: Array<{ key: string; label: string }> = [
  ...STAFF_PERM_KEYS,
  { key: 'order_deletion', label: 'Order Deletion Control' },
  { key: 'staff_permissions', label: 'Staff Permissions Matrix' },
  { key: 'settings_system', label: 'System & Integrations' },
];

const DEFAULT_SELLER_PROFILE: AdminSellerTaxProfile = {
  legalName: 'Neydhal Clothing',
  tradeName: 'Neydhal Clothing',
  gstin: '',
  phone: '',
  email: '',
  address: '',
  shipFromAddress: '',
  state: 'Tamil Nadu',
  stateCode: '33',
  signatureImageUrl: '',
  termsAndConditions: '',
};

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({
  session,
  settings,
  notices,
  couriers,
  gstCategories,
  onRefresh,
  onUnauthorized,
  onOpenShippingPackaging,
}) => {
  const { showToast } = useToast();

  const canViewDelivery = hasAdminPerm(session, 'settings_delivery', 'view');
  const canWriteDelivery = hasAdminPerm(session, 'settings_delivery', 'write');
  const canViewBanners = hasAdminPerm(session, 'settings_banners', 'view');
  const canWriteBanners = hasAdminPerm(session, 'settings_banners', 'write');
  const canViewOrderLock = hasAdminPerm(session, 'order_deletion', 'view');
  const canWriteOrderLock = hasAdminPerm(session, 'order_deletion', 'write');
  const canViewStaffPerms = hasAdminPerm(session, 'staff_permissions', 'view');
  const canWriteStaffPerms = hasAdminPerm(session, 'staff_permissions', 'write');
  const isPermanentAdmin = session.role === 'admin' && Boolean(session.isPermanent);
  const canViewSystem = hasAdminPerm(session, 'settings_system', 'view') || isPermanentAdmin;
  const canWriteSystem = hasAdminPerm(session, 'settings_system', 'write') || isPermanentAdmin;

  const firstSubTab: SettingsSubTab = canViewDelivery
    ? 'delivery'
    : canViewBanners
      ? 'storefront'
      : canViewOrderLock || canViewStaffPerms || isPermanentAdmin
        ? 'permissions'
        : 'system';

  const [subTab, setSubTab] = useState<SettingsSubTab>(firstSubTab);
  const [saving, setSaving] = useState(false);

  // Tax & Seller Profile state (delivery & packaging rules live in the dedicated Shipping & Packaging tab)
  const [shipGstMode, setShipGstMode] = useState<'highest_item_rate' | 'custom'>(
    settings.shippingGstRule?.mode || 'highest_item_rate'
  );
  const [shipGstRate, setShipGstRate] = useState(String(settings.shippingGstRule?.customRate ?? 5));
  const [seller, setSeller] = useState<AdminSellerTaxProfile>({
    ...DEFAULT_SELLER_PROFILE,
    ...(settings.sellerTaxProfile || {}),
  });

  // Couriers form
  const [courName, setCourName] = useState('');
  const [courTrackingUrl, setCourTrackingUrl] = useState('');
  const [courPhone, setCourPhone] = useState('');
  const [courEmail, setCourEmail] = useState('');

  // GST Category form
  const [gstName, setGstName] = useState('');
  const [gstHsn, setGstHsn] = useState('5007');
  const [gstRuleType, setGstRuleType] = useState<'fixed' | 'threshold'>('fixed');
  const [gstFixedRate, setGstFixedRate] = useState('5');
  const [gstThreshAmt, setGstThreshAmt] = useState('2500');
  const [gstLowRate, setGstLowRate] = useState('5');
  const [gstHighRate, setGstHighRate] = useState('12');

  // Storefront state
  const [noticeLines, setNoticeLines] = useState(
    notices.map((n) => (typeof n === 'string' ? n : n.text || '')).filter(Boolean).join('\n')
  );
  const [banners, setBanners] = useState<AdminBanner[]>(
    Array.isArray(settings.homeBanners) ? settings.homeBanners : []
  );
  const [shorts, setShorts] = useState<AdminYouTubeShort[]>(
    Array.isArray(settings.youtubeShorts) ? settings.youtubeShorts : []
  );
  const [whatsappNumber, setWhatsappNumber] = useState(settings.whatsappNumber || '');
  const [socialLinks, setSocialLinks] = useState(settings.socialLinks || {});
  const [footerInfo, setFooterInfo] = useState(settings.storeFooterInfo || {});
  const [policies, setPolicies] = useState(settings.storePolicies || {});

  // Permissions state
  const [orderDeletionLocked, setOrderDeletionLocked] = useState(Boolean(settings.orderDeletionLocked));
  const [staffPermsConfig, setStaffPermsConfig] = useState<Record<string, unknown> | null>(null);
  const [staffMembers, setStaffMembers] = useState<Array<{ id: string; username: string; fullName?: string }>>([]);
  const [adminPermsConfig, setAdminPermsConfig] = useState<Record<string, unknown> | null>(null);
  const [otherAdmins, setOtherAdmins] = useState<Array<{ id: string; username: string }>>([]);

  // System status state
  const [r2Status, setR2Status] = useState<{
    configured?: boolean;
    bucketName?: string;
    invoiceVaultConfigured?: boolean;
    invoiceVaultBucketName?: string;
    stats?: { base64Products: number; base64Categories: number; base64Orders: number };
  } | null>(null);
  const [rzpStatus, setRzpStatus] = useState<{
    configured?: boolean;
    webhookConfigured?: boolean;
    mode?: string;
    maskedKeyId?: string;
  } | null>(null);
  const [healthStatus, setHealthStatus] = useState<Record<string, unknown> | null>(null);
  const [sysLoading, setSysLoading] = useState(false);

  // Sync local state when bootstrap refreshes
  useEffect(() => {
    setShipGstMode(settings.shippingGstRule?.mode || 'highest_item_rate');
    setShipGstRate(String(settings.shippingGstRule?.customRate ?? 5));
    setSeller({ ...DEFAULT_SELLER_PROFILE, ...(settings.sellerTaxProfile || {}) });
    setBanners(Array.isArray(settings.homeBanners) ? settings.homeBanners : []);
    setShorts(Array.isArray(settings.youtubeShorts) ? settings.youtubeShorts : []);
    setWhatsappNumber(settings.whatsappNumber || '');
    setSocialLinks(settings.socialLinks || {});
    setFooterInfo(settings.storeFooterInfo || {});
    setPolicies(settings.storePolicies || {});
    setOrderDeletionLocked(Boolean(settings.orderDeletionLocked));
  }, [settings]);

  useEffect(() => {
    setNoticeLines(
      notices
        .map((n) => (typeof n === 'string' ? n : n.text || (n as unknown as { message?: string }).message || ''))
        .filter(Boolean)
        .join('\n')
    );
  }, [notices]);

  const loadPermissions = useCallback(async () => {
    if (canViewStaffPerms) {
      try {
        const res = await adminApiRequest<{
          permissionsConfig?: Record<string, unknown>;
          staffs?: Array<{ id: string; username: string; fullName?: string }>;
        }>('/api/admin/staff-permissions', { roleHint: session.role, onUnauthorized });
        setStaffPermsConfig(res.permissionsConfig || {});
        setStaffMembers(Array.isArray(res.staffs) ? res.staffs : []);
      } catch {
        // ignore
      }
    }
    if (isPermanentAdmin) {
      try {
        const res = await adminApiRequest<{
          permissionsConfig?: Record<string, unknown>;
          admins?: Array<{ id: string; username: string }>;
        }>('/api/admin/admin-permissions', { roleHint: session.role, onUnauthorized });
        setAdminPermsConfig(res.permissionsConfig || {});
        setOtherAdmins(Array.isArray(res.admins) ? res.admins : []);
      } catch {
        // ignore
      }
    }
  }, [canViewStaffPerms, isPermanentAdmin, session.role, onUnauthorized]);

  const loadSystemStatus = useCallback(async (scan = false) => {
    setSysLoading(true);
    try {
      const [r2, rzp, health] = await Promise.all([
        adminApiRequest<typeof r2Status>(`/api/admin/r2/status${scan ? '?scan=1' : ''}`, {
          roleHint: session.role,
          onUnauthorized,
        }).catch(() => null),
        adminApiRequest<typeof rzpStatus>('/api/admin/razorpay/status', {
          roleHint: session.role,
          onUnauthorized,
        }).catch(() => null),
        adminApiRequest<Record<string, unknown>>('/api/health', { roleHint: session.role }).catch(() => null),
      ]);
      setR2Status(r2);
      setRzpStatus(rzp);
      setHealthStatus(health);
    } finally {
      setSysLoading(false);
    }
  }, [session.role, onUnauthorized]);

  useEffect(() => {
    if (subTab === 'permissions') void loadPermissions();
    if (subTab === 'system') void loadSystemStatus(false);
  }, [subTab, loadPermissions, loadSystemStatus]);

  const saveSettingsPatch = async (patch: Record<string, unknown>, successMsg: string) => {
    setSaving(true);
    try {
      await adminApiRequest('/api/admin/settings', {
        method: 'PUT',
        body: patch,
        roleHint: session.role,
        onUnauthorized,
      });
      await onRefresh();
      showToast(successMsg, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTaxProfile = () => {
    void saveSettingsPatch(
      {
        shippingGstRule: {
          mode: shipGstMode,
          customRate: Math.max(0, Math.min(100, Number(shipGstRate) || 0)),
        },
        sellerTaxProfile: seller,
      },
      'Seller tax profile saved.'
    );
  };

  const handleAddCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courName.trim()) return;
    setSaving(true);
    try {
      await adminApiRequest('/api/admin/couriers', {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: {
          name: courName.trim(),
          trackingLink: courTrackingUrl.trim(),
          customerCarePhone: courPhone.trim(),
          supportEmail: courEmail.trim(),
        },
      });
      setCourName('');
      setCourTrackingUrl('');
      setCourPhone('');
      setCourEmail('');
      await onRefresh();
      showToast('Courier partner added.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add courier.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCourier = async (id: string) => {
    try {
      await adminApiRequest(`/api/admin/couriers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      await onRefresh();
      showToast('Courier removed.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete courier.', 'error');
    }
  };

  const handleAddGstCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gstName.trim() || !gstHsn.trim()) return;
    setSaving(true);
    try {
      await adminApiRequest('/api/admin/gst-categories', {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: {
          name: gstName.trim(),
          hsn_code: gstHsn.trim().toUpperCase(),
          rule_type: gstRuleType,
          fixed_rate: gstRuleType === 'fixed' ? Number(gstFixedRate) : null,
          threshold_amount: Number(gstThreshAmt) || 2500,
          low_rate: Number(gstLowRate) || 5,
          high_rate: Number(gstHighRate) || 12,
        },
      });
      setGstName('');
      await onRefresh();
      showToast('GST category rule created.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not create GST rule.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGstCategory = async (id: string) => {
    try {
      await adminApiRequest(`/api/admin/gst-categories/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      await onRefresh();
      showToast('GST category deleted.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete GST rule.', 'error');
    }
  };

  const handleSaveNotices = async () => {
    setSaving(true);
    try {
      const list = noticeLines
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await adminApiRequest('/api/admin/notices', {
        method: 'PUT',
        body: { notices: list },
        roleHint: session.role,
        onUnauthorized,
      });
      await onRefresh();
      showToast('Notice marquee updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update notices.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const togglePermValue = (
    config: Record<string, unknown> | null,
    setter: (next: Record<string, unknown>) => void,
    scope: 'defaultPermissions' | 'overrides',
    accountId: string | null,
    featureKey: string,
    mode: 'view' | 'write'
  ) => {
    const base = { ...(config || {}) } as Record<string, unknown>;
    if (scope === 'defaultPermissions') {
      const defs = { ...((base.defaultPermissions as Record<string, Record<string, boolean>>) || {}) };
      const entry = { ...(defs[featureKey] || { view: false, write: false }) };
      const nextVal = !entry[mode];
      entry[mode] = nextVal;
      if (mode === 'write' && nextVal) entry.view = true;
      if (mode === 'view' && !nextVal) entry.write = false;
      defs[featureKey] = entry;
      base.defaultPermissions = defs;
    } else if (accountId) {
      const overrides = {
        ...((base.overrides as Record<string, Record<string, Record<string, boolean>>>) || {}),
      };
      const userMap = { ...(overrides[accountId] || {}) };
      const defEntry =
        ((base.defaultPermissions as Record<string, Record<string, boolean>>) || {})[featureKey] || {
          view: false,
          write: false,
        };
      const entry = { ...defEntry, ...(userMap[featureKey] || {}) };
      const nextVal = !entry[mode];
      entry[mode] = nextVal;
      if (mode === 'write' && nextVal) entry.view = true;
      if (mode === 'view' && !nextVal) entry.write = false;
      userMap[featureKey] = entry;
      overrides[accountId] = userMap;
      base.overrides = overrides;
    }
    setter(base);
  };

  const handleSavePermissions = async (kind: 'staff' | 'admin') => {
    setSaving(true);
    try {
      const url = kind === 'staff' ? '/api/admin/staff-permissions' : '/api/admin/admin-permissions';
      const payload = kind === 'staff' ? staffPermsConfig : adminPermsConfig;
      await adminApiRequest(url, {
        method: 'PUT',
        body: { permissionsConfig: payload },
        roleHint: session.role,
        onUnauthorized,
      });
      showToast(`${kind === 'staff' ? 'Staff' : 'Other Admin'} permissions saved.`, 'success');
      await loadPermissions();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save permissions.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMigrateR2 = async () => {
    setSaving(true);
    try {
      const res = await adminApiRequest<{ migratedProducts?: number; migratedCategories?: number }>(
        '/api/admin/r2/migrate-existing',
        { method: 'POST', body: {}, roleHint: session.role, onUnauthorized }
      );
      showToast(
        `Migrated ${res.migratedProducts || 0} products & ${res.migratedCategories || 0} categories to R2.`,
        'success'
      );
      await loadSystemStatus(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'R2 migration failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Configuration &amp; Governance
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Store Settings
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Configure GST tax profile, couriers, banners, policies, access permissions, and system health.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-sand border border-stonewarm p-1 rounded-xl shrink-0">
            {canViewDelivery && (
              <button
                type="button"
                onClick={() => setSubTab('delivery')}
                className={`px-3 py-1.5 text-xs rounded-lg cursor-pointer ${
                  subTab === 'delivery' ? 'font-semibold bg-[#431067] text-white' : 'font-medium text-stone-700'
                }`}
              >
                Tax &amp; Couriers
              </button>
            )}
            {canViewBanners && (
              <button
                type="button"
                onClick={() => setSubTab('storefront')}
                className={`px-3 py-1.5 text-xs rounded-lg cursor-pointer ${
                  subTab === 'storefront' ? 'font-semibold bg-[#431067] text-white' : 'font-medium text-stone-700'
                }`}
              >
                Banners, Social &amp; Policies
              </button>
            )}
            {(canViewOrderLock || canViewStaffPerms || isPermanentAdmin) && (
              <button
                type="button"
                onClick={() => setSubTab('permissions')}
                className={`px-3 py-1.5 text-xs rounded-lg cursor-pointer ${
                  subTab === 'permissions' ? 'font-semibold bg-[#431067] text-white' : 'font-medium text-stone-700'
                }`}
              >
                Permissions &amp; Safety
              </button>
            )}
            {canViewSystem && (
              <button
                type="button"
                onClick={() => setSubTab('system')}
                className={`px-3 py-1.5 text-xs rounded-lg cursor-pointer ${
                  subTab === 'system' ? 'font-semibold bg-[#431067] text-white' : 'font-medium text-stone-700'
                }`}
              >
                System &amp; Integrations
              </button>
            )}
          </div>
        </div>
      </section>

      {/* TAX & COURIERS */}
      {subTab === 'delivery' && canViewDelivery && (
        <div className="space-y-6">
          {onOpenShippingPackaging && (
            <section className="bg-sand/60 border border-[#431067]/20 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#431067] text-gold-soft flex items-center justify-center shrink-0">
                  <i className="fa-solid fa-truck-ramp-box text-sm" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-stone-900">
                    Delivery &amp; Packaging Rules have a dedicated unified tab
                  </p>
                  <p className="text-[11px] text-stone-600">
                    Manage courier weight slabs, packaging fees, GST mode, free shipping threshold, and live preview under <strong>Shipping &amp; Packaging</strong>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenShippingPackaging}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer shrink-0"
              >
                <span>Open Shipping &amp; Packaging</span>
                <i className="fa-solid fa-arrow-right text-[10px]" aria-hidden="true" />
              </button>
            </section>
          )}

          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Seller Tax Profile
              </h2>
              {canWriteDelivery && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveTaxProfile}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <i className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-floppy-disk'} text-[11px]`} aria-hidden="true" />
                  <span>Save Changes</span>
                </button>
              )}
            </div>

            {/* Seller Tax Profile */}
            <div className="pt-3 border-t border-stonewarm/60 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Legal Business Name</span>
                  <input
                    type="text"
                    disabled={!canWriteDelivery}
                    value={seller.legalName}
                    onChange={(e) => setSeller({ ...seller, legalName: e.target.value })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Trade Name</span>
                  <input
                    type="text"
                    disabled={!canWriteDelivery}
                    value={seller.tradeName}
                    onChange={(e) => setSeller({ ...seller, tradeName: e.target.value })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">GSTIN</span>
                  <input
                    type="text"
                    disabled={!canWriteDelivery}
                    value={seller.gstin}
                    onChange={(e) => setSeller({ ...seller, gstin: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono uppercase"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Business Phone</span>
                  <input
                    type="text"
                    disabled={!canWriteDelivery}
                    value={seller.phone}
                    onChange={(e) => setSeller({ ...seller, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Business Email</span>
                  <input
                    type="email"
                    disabled={!canWriteDelivery}
                    value={seller.email}
                    onChange={(e) => setSeller({ ...seller, email: e.target.value })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Seller State</span>
                  <select
                    disabled={!canWriteDelivery}
                    value={seller.state}
                    onChange={(e) => setSeller({ ...seller, state: e.target.value })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                  <span className="font-medium text-stone-700">Registered Address</span>
                  <input
                    type="text"
                    disabled={!canWriteDelivery}
                    value={seller.address}
                    onChange={(e) => setSeller({ ...seller, address: e.target.value })}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-medium text-stone-700">Shipping GST Rule</span>
                  <select
                    disabled={!canWriteDelivery}
                    value={shipGstMode}
                    onChange={(e) => setShipGstMode(e.target.value as 'highest_item_rate' | 'custom')}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    <option value="highest_item_rate">Highest Item Rate</option>
                    <option value="custom">Custom Flat Rate</option>
                  </select>
                </label>
                {shipGstMode === 'custom' && (
                  <label className="space-y-1">
                    <span className="font-medium text-stone-700">Custom Shipping GST %</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={!canWriteDelivery}
                      value={shipGstRate}
                      onChange={(e) => setShipGstRate(e.target.value)}
                      className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums"
                    />
                  </label>
                )}
              </div>
            </div>
          </section>

          {/* Couriers & GST Categories */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Courier Partners ({couriers.length})
              </h2>
              <div className="space-y-2 text-xs">
                {couriers.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 bg-ivory border border-stonewarm rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-900">{c.name}</p>
                      <p className="text-[11px] text-stone-500 truncate">
                        {c.trackingUrl || c.tracking_url || 'No tracking template'}
                      </p>
                    </div>
                    {canWriteDelivery && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteCourier(c.id)}
                        className="text-rose-700 hover:bg-rose-50 px-2 py-1 rounded cursor-pointer"
                        aria-label={`Delete ${c.name}`}
                      >
                        <i className="fa-regular fa-trash-can" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {canWriteDelivery && (
                <form onSubmit={(e) => void handleAddCourier(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-2 border-t border-stonewarm/60">
                  <input
                    required
                    value={courName}
                    onChange={(e) => setCourName(e.target.value)}
                    placeholder="Courier Name (e.g. ST Courier)"
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                  <input
                    value={courPhone}
                    onChange={(e) => setCourPhone(e.target.value)}
                    placeholder="Support Phone"
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                  <input
                    value={courTrackingUrl}
                    onChange={(e) => setCourTrackingUrl(e.target.value)}
                    placeholder="Tracking URL ({awb})"
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg sm:col-span-2"
                  />
                  <input
                    type="email"
                    value={courEmail}
                    onChange={(e) => setCourEmail(e.target.value)}
                    placeholder="Support Email (optional)"
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-3 py-2 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                  >
                    Add Courier
                  </button>
                </form>
              )}
            </section>

            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <h2 className="font-display text-lg font-semibold text-stone-900">
                GST Tax Rules ({gstCategories.length})
              </h2>
              <div className="space-y-2 text-xs">
                {gstCategories.map((g) => {
                  const hsn = g.hsn_code || g.hsnCode || '';
                  const isThresh = (g.rule_type || g.ruleType) === 'threshold';
                  const rateLabel = isThresh
                    ? `${g.low_rate ?? g.lowRate ?? 5}% ≤ ₹${g.threshold_amount ?? g.thresholdAmount ?? 2500} < ${g.high_rate ?? g.highRate ?? 12}%`
                    : `${g.fixed_rate ?? g.fixedRate ?? g.gstRate ?? 5}% fixed`;
                  return (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2 bg-ivory border border-stonewarm rounded-lg px-3 py-2"
                    >
                      <div>
                        <p className="font-semibold text-stone-900">
                          {g.name} <span className="font-mono text-[10px] text-[#431067]">HSN {hsn}</span>
                        </p>
                        <p className="text-[11px] text-stone-500">{rateLabel}</p>
                      </div>
                      {canWriteDelivery && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteGstCategory(g.id)}
                          className="text-rose-700 hover:bg-rose-50 px-2 py-1 rounded cursor-pointer"
                          aria-label={`Delete ${g.name}`}
                        >
                          <i className="fa-regular fa-trash-can" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {canWriteDelivery && (
                <form onSubmit={(e) => void handleAddGstCategory(e)} className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-stonewarm/60">
                  <input
                    required
                    value={gstName}
                    onChange={(e) => setGstName(e.target.value)}
                    placeholder="Rule Name"
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg col-span-2"
                  />
                  <input
                    required
                    value={gstHsn}
                    onChange={(e) => setGstHsn(e.target.value)}
                    placeholder="HSN (e.g. 5007)"
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                  />
                  <select
                    value={gstRuleType}
                    onChange={(e) => setGstRuleType(e.target.value as 'fixed' | 'threshold')}
                    className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                  >
                    <option value="fixed">Fixed %</option>
                    <option value="threshold">Threshold Slab</option>
                  </select>
                  {gstRuleType === 'fixed' ? (
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={gstFixedRate}
                      onChange={(e) => setGstFixedRate(e.target.value)}
                      placeholder="GST %"
                      className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                    />
                  ) : (
                    <>
                      <input
                        type="number"
                        value={gstThreshAmt}
                        onChange={(e) => setGstThreshAmt(e.target.value)}
                        placeholder="Threshold ₹"
                        className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                      />
                      <input
                        type="number"
                        value={gstLowRate}
                        onChange={(e) => setGstLowRate(e.target.value)}
                        placeholder="Low %"
                        className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                      />
                      <input
                        type="number"
                        value={gstHighRate}
                        onChange={(e) => setGstHighRate(e.target.value)}
                        placeholder="High %"
                        className="px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                      />
                    </>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-3 py-2 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer col-span-2"
                  >
                    Add GST Rule
                  </button>
                </form>
              )}
            </section>
          </div>
        </div>
      )}

      {/* BANNERS, SOCIAL & POLICIES */}
      {subTab === 'storefront' && canViewBanners && (
        <div className="space-y-6">
          {/* Notices */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-stone-900">Notice Marquee</h2>
              {canWriteBanners && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveNotices()}
                  className="px-4 py-1.5 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                >
                  Save Notices
                </button>
              )}
            </div>
            <textarea
              rows={3}
              disabled={!canWriteBanners}
              value={noticeLines}
              onChange={(e) => setNoticeLines(e.target.value)}
              placeholder="One marquee announcement per line…"
              className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
            />
          </section>

          {/* Banners & Shorts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-stone-900">Home Banners</h2>
                {canWriteBanners && (
                  <button
                    type="button"
                    onClick={() => setBanners((prev) => [...prev, { title: '', imageUrl: '', linkUrl: '' }])}
                    className="px-2.5 py-1 font-semibold text-[#431067] bg-sand border border-[#431067]/25 rounded-lg cursor-pointer"
                  >
                    + Add
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                {banners.map((b, i) => (
                  <div key={i} className="bg-ivory border border-stonewarm rounded-xl p-3 space-y-2">
                    <div className="flex gap-2">
                      <input
                        disabled={!canWriteBanners}
                        value={b.title || ''}
                        onChange={(e) =>
                          setBanners((prev) => prev.map((x, idx) => (idx === i ? { ...x, title: e.target.value } : x)))
                        }
                        placeholder="Title"
                        className="flex-1 px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                      />
                      {canWriteBanners && (
                        <button
                          type="button"
                          onClick={() => setBanners((prev) => prev.filter((_, idx) => idx !== i))}
                          className="text-rose-700 px-2 cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                    <input
                      disabled={!canWriteBanners}
                      value={b.imageUrl || b.image_url || ''}
                      onChange={(e) =>
                        setBanners((prev) => prev.map((x, idx) => (idx === i ? { ...x, imageUrl: e.target.value } : x)))
                      }
                      placeholder="Image URL"
                      className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                    />
                    <input
                      disabled={!canWriteBanners}
                      value={b.linkUrl || b.link_url || ''}
                      onChange={(e) =>
                        setBanners((prev) => prev.map((x, idx) => (idx === i ? { ...x, linkUrl: e.target.value } : x)))
                      }
                      placeholder="Target Link (e.g. /sarees)"
                      className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                    />
                  </div>
                ))}
              </div>
              {canWriteBanners && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveSettingsPatch({ homeBanners: banners }, 'Home banners saved.')}
                  className="px-4 py-1.5 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                >
                  Save Banners
                </button>
              )}
            </section>

            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-stone-900">YouTube Shorts</h2>
                {canWriteBanners && (
                  <button
                    type="button"
                    onClick={() => setShorts((prev) => [...prev, { title: '', url: '' }])}
                    className="px-2.5 py-1 font-semibold text-[#431067] bg-sand border border-[#431067]/25 rounded-lg cursor-pointer"
                  >
                    + Add
                  </button>
                )}
              </div>
              <div className="space-y-2.5">
                {shorts.map((s, i) => (
                  <div key={i} className="bg-ivory border border-stonewarm rounded-xl p-3 flex gap-2 items-center">
                    <div className="flex-1 space-y-1.5">
                      <input
                        disabled={!canWriteBanners}
                        value={s.title || ''}
                        onChange={(e) =>
                          setShorts((prev) => prev.map((x, idx) => (idx === i ? { ...x, title: e.target.value } : x)))
                        }
                        placeholder="Short Title"
                        className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                      />
                      <input
                        disabled={!canWriteBanners}
                        value={s.url || ''}
                        onChange={(e) =>
                          setShorts((prev) => prev.map((x, idx) => (idx === i ? { ...x, url: e.target.value } : x)))
                        }
                        placeholder="https://youtube.com/shorts/..."
                        className="w-full px-2.5 py-1.5 bg-white border border-stonewarm rounded-lg"
                      />
                    </div>
                    {canWriteBanners && (
                      <button
                        type="button"
                        onClick={() => setShorts((prev) => prev.filter((_, idx) => idx !== i))}
                        className="text-rose-700 px-2 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {canWriteBanners && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveSettingsPatch({ youtubeShorts: shorts }, 'YouTube Shorts saved.')}
                  className="px-4 py-1.5 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                >
                  Save Shorts
                </button>
              )}
            </section>
          </div>

          {/* Social, Footer & Policies */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Social Links, Footer Contact &amp; Policies
              </h2>
              {canWriteBanners && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void saveSettingsPatch(
                      {
                        whatsappNumber,
                        socialLinks,
                        storeFooterInfo: footerInfo,
                        storePolicies: policies,
                      },
                      'Social links, footer & policies saved.'
                    )
                  }
                  className="px-4 py-2 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                >
                  Save Contact &amp; Policies
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="font-medium text-stone-700">WhatsApp Order Number</span>
                <input
                  disabled={!canWriteBanners}
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-stone-700">Instagram URL</span>
                <input
                  disabled={!canWriteBanners}
                  value={socialLinks.instagram || ''}
                  onChange={(e) => setSocialLinks({ ...socialLinks, instagram: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-stone-700">Facebook URL</span>
                <input
                  disabled={!canWriteBanners}
                  value={socialLinks.facebook || ''}
                  onChange={(e) => setSocialLinks({ ...socialLinks, facebook: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-stone-700">YouTube URL</span>
                <input
                  disabled={!canWriteBanners}
                  value={socialLinks.youtube || ''}
                  onChange={(e) => setSocialLinks({ ...socialLinks, youtube: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-stone-700">Support Email</span>
                <input
                  disabled={!canWriteBanners}
                  value={footerInfo.supportEmail || ''}
                  onChange={(e) => setFooterInfo({ ...footerInfo, supportEmail: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-stone-700">Footer GSTIN</span>
                <input
                  disabled={!canWriteBanners}
                  value={footerInfo.gstNumber || ''}
                  onChange={(e) => setFooterInfo({ ...footerInfo, gstNumber: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg font-mono"
                />
              </label>
              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-medium text-stone-700">Return &amp; Refund Policy</span>
                <textarea
                  rows={3}
                  disabled={!canWriteBanners}
                  value={policies.returnAndRefund || ''}
                  onChange={(e) => setPolicies({ ...policies, returnAndRefund: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-medium text-stone-700">Shipping &amp; Delivery Policy</span>
                <textarea
                  rows={3}
                  disabled={!canWriteBanners}
                  value={policies.shippingAndDelivery || ''}
                  onChange={(e) => setPolicies({ ...policies, shippingAndDelivery: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-medium text-stone-700">Terms &amp; Conditions</span>
                <textarea
                  rows={3}
                  disabled={!canWriteBanners}
                  value={policies.termsAndConditions || ''}
                  onChange={(e) => setPolicies({ ...policies, termsAndConditions: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
              <label className="space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-medium text-stone-700">Privacy Policy</span>
                <textarea
                  rows={3}
                  disabled={!canWriteBanners}
                  value={policies.privacyPolicy || ''}
                  onChange={(e) => setPolicies({ ...policies, privacyPolicy: e.target.value })}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg"
                />
              </label>
            </div>
          </section>
        </div>
      )}

      {/* PERMISSIONS & SAFETY */}
      {subTab === 'permissions' && (
        <div className="space-y-6">
          {canViewOrderLock && (
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-stone-900">Order Deletion Lock</h2>
                <p className="text-xs text-stone-600">
                  When locked, orders cannot be permanently deleted from Staff Buckets — preventing accidental loss of tax records.
                </p>
              </div>
              <button
                type="button"
                disabled={!canWriteOrderLock || saving}
                onClick={() => {
                  const next = !orderDeletionLocked;
                  setOrderDeletionLocked(next);
                  void saveSettingsPatch(
                    { orderDeletionLocked: next },
                    next ? 'Order deletion locked.' : 'Order deletion unlocked.'
                  );
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border cursor-pointer disabled:opacity-60 ${
                  orderDeletionLocked
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                <i className={`fa-solid ${orderDeletionLocked ? 'fa-lock' : 'fa-lock-open'}`} aria-hidden="true" />
                <span>{orderDeletionLocked ? 'Locked (Protected)' : 'Unlocked (Deletion Allowed)'}</span>
              </button>
            </section>
          )}

          {canViewStaffPerms && staffPermsConfig && (
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-semibold text-stone-900">
                    Staff Default Permissions ({staffMembers.length} staff accounts)
                  </h2>
                  <p className="text-xs text-stone-500">Controls default view &amp; write access for staff portal users.</p>
                </div>
                {canWriteStaffPerms && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSavePermissions('staff')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                  >
                    Save Staff Matrix
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {STAFF_PERM_KEYS.map(({ key, label }) => {
                  const entry =
                    ((staffPermsConfig.defaultPermissions as Record<string, { view?: boolean; write?: boolean }>) || {})[
                      key
                    ] || {};
                  return (
                    <div key={key} className="bg-ivory border border-stonewarm rounded-xl p-3 space-y-2">
                      <p className="font-semibold text-stone-900">{label}</p>
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!canWriteStaffPerms}
                            checked={Boolean(entry.view)}
                            onChange={() =>
                              togglePermValue(
                                staffPermsConfig,
                                setStaffPermsConfig,
                                'defaultPermissions',
                                null,
                                key,
                                'view'
                              )
                            }
                          />
                          <span>View</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={!canWriteStaffPerms}
                            checked={Boolean(entry.write)}
                            onChange={() =>
                              togglePermValue(
                                staffPermsConfig,
                                setStaffPermsConfig,
                                'defaultPermissions',
                                null,
                                key,
                                'write'
                              )
                            }
                          />
                          <span>Edit</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {isPermanentAdmin && adminPermsConfig && (
            <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-lg font-semibold text-stone-900">
                    Other Admin Permissions ({otherAdmins.length} non-permanent admins)
                  </h2>
                  <p className="text-xs text-stone-500">Permanent admin always retains full access.</p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSavePermissions('admin')}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                >
                  Save Admin Matrix
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {EXTRA_ADMIN_PERM_KEYS.map(({ key, label }) => {
                  const entry =
                    ((adminPermsConfig.defaultPermissions as Record<string, { view?: boolean; write?: boolean }>) || {})[
                      key
                    ] || {};
                  return (
                    <div key={key} className="bg-ivory border border-stonewarm rounded-xl p-3 space-y-2">
                      <p className="font-semibold text-stone-900">{label}</p>
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(entry.view)}
                            onChange={() =>
                              togglePermValue(
                                adminPermsConfig,
                                setAdminPermsConfig,
                                'defaultPermissions',
                                null,
                                key,
                                'view'
                              )
                            }
                          />
                          <span>View</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(entry.write)}
                            onChange={() =>
                              togglePermValue(
                                adminPermsConfig,
                                setAdminPermsConfig,
                                'defaultPermissions',
                                null,
                                key,
                                'write'
                              )
                            }
                          />
                          <span>Edit</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* SYSTEM & INTEGRATIONS */}
      {subTab === 'system' && canViewSystem && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-stone-900">Cloudflare R2 Storage</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  r2Status?.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                }`}
              >
                {r2Status?.configured ? 'Connected' : 'Not Configured'}
              </span>
            </div>
            <p className="text-stone-600">
              Media Bucket: <strong className="font-mono">{r2Status?.bucketName || '—'}</strong>
            </p>
            <p className="text-stone-600">
              Invoice Vault:{' '}
              <strong className="font-mono">
                {r2Status?.invoiceVaultConfigured ? r2Status.invoiceVaultBucketName : 'Disabled'}
              </strong>
            </p>
            {r2Status?.stats && (
              <p className="text-stone-600">
                Base64 remaining — Products: {r2Status.stats.base64Products}, Categories:{' '}
                {r2Status.stats.base64Categories}, Orders: {r2Status.stats.base64Orders}
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                disabled={sysLoading}
                onClick={() => void loadSystemStatus(true)}
                className="px-3 py-1.5 font-semibold text-[#431067] bg-sand border border-[#431067]/25 rounded-lg cursor-pointer"
              >
                Scan Base64 Images
              </button>
              {canWriteSystem && (
                <button
                  type="button"
                  disabled={saving || !r2Status?.configured}
                  onClick={() => void handleMigrateR2()}
                  className="px-3 py-1.5 font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  Migrate Existing to R2
                </button>
              )}
            </div>
          </section>

          <section className="bg-white border border-stonewarm rounded-2xl p-5 shadow-sm space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-stone-900">Razorpay &amp; Health</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  rzpStatus?.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                }`}
              >
                {rzpStatus?.configured ? rzpStatus.mode || 'Active' : 'Not Configured'}
              </span>
            </div>
            <p className="text-stone-600">
              Key ID: <strong className="font-mono">{rzpStatus?.maskedKeyId || '—'}</strong>
            </p>
            <p className="text-stone-600">
              Webhook: <strong>{rzpStatus?.webhookConfigured ? 'Configured' : 'Missing'}</strong>
            </p>
            <p className="text-stone-600">
              API Health:{' '}
              <strong className="text-emerald-700">
                {healthStatus ? String(healthStatus.status || 'ok').toUpperCase() : 'Checking…'}
              </strong>
            </p>
            <div className="pt-2 flex flex-wrap gap-2">
              <a
                href="/api/admin/supabase/schema.sql"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-[#431067] bg-sand border border-[#431067]/25 rounded-lg"
              >
                <i className="fa-solid fa-database text-[11px]" aria-hidden="true" />
                <span>View SQL Schema</span>
              </a>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
