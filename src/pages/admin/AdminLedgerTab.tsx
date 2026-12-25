import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { adminApiRequest, formatAdminTimestamp, hasAdminPerm } from './adminApi';
import type {
  AdminAccount,
  AdminAccountsResponse,
  AdminConsoleSession,
  AdminStaffsResponse,
  StaffAccount,
} from './adminTypes';

interface AdminLedgerTabProps {
  session: AdminConsoleSession;
  onUnauthorized: () => void;
}

export const AdminLedgerTab: React.FC<AdminLedgerTabProps> = ({ session, onUnauthorized }) => {
  const { showToast } = useToast();
  const [subtab, setSubtab] = useState<'staffs' | 'admins'>('staffs');

  // Staffs state
  const [staffs, setStaffs] = useState<StaffAccount[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editStaffGoogle, setEditStaffGoogle] = useState('');
  const [editStaffPass, setEditStaffPass] = useState('');
  const [confirmRemoveStaffId, setConfirmRemoveStaffId] = useState<string | null>(null);
  const [newStaffUsername, setNewStaffUsername] = useState('');
  const [newStaffFullName, setNewStaffFullName] = useState('');
  const [newStaffGoogle, setNewStaffGoogle] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffPasswordConfirm, setNewStaffPasswordConfirm] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  // Admins state
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [permanentAdminId, setPermanentAdminId] = useState<string | null>(null);
  const [currentAdminUsername, setCurrentAdminUsername] = useState('');
  const [hasResetPasscode, setHasResetPasscode] = useState(false);
  const [envPasscodeActive, setEnvPasscodeActive] = useState(false);
  const [resetPasscodeUpdatedAt, setResetPasscodeUpdatedAt] = useState<string | null>(null);
  const [adminLoading, setAdminLoading] = useState(false);

  const [permAdminGoogle, setPermAdminGoogle] = useState('');
  const [permAdminPassword, setPermAdminPassword] = useState('');
  const [savingPermAdmin, setSavingPermAdmin] = useState(false);

  const [newAdminUsername, setNewAdminUsername] = useState('');
  const [newAdminGoogle, setNewAdminGoogle] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminPasswordConfirm, setNewAdminPasswordConfirm] = useState('');
  const [savingNewAdmin, setSavingNewAdmin] = useState(false);

  const [editingAdminId, setEditingAdminId] = useState<string | null>(null);
  const [editAdminGoogle, setEditAdminGoogle] = useState('');
  const [editAdminPass, setEditAdminPass] = useState('');
  const [confirmRemoveAdminId, setConfirmRemoveAdminId] = useState<string | null>(null);

  const [definePasscode, setDefinePasscode] = useState('');
  const [definePasscodeConfirm, setDefinePasscodeConfirm] = useState('');
  const [savingPasscode, setSavingPasscode] = useState(false);

  const canViewStaffs = Boolean(session.isPermanent || hasAdminPerm(session, 'ledger_staffs', 'view'));
  const canManageAdmins = session.role === 'admin' && Boolean(session.isPermanent);

  const loadStaffs = useCallback(async () => {
    if (!canViewStaffs) return;
    setStaffLoading(true);
    try {
      const data = await adminApiRequest<AdminStaffsResponse>('/api/admin/staffs', {
        roleHint: session.role,
        onUnauthorized,
      });
      setStaffs(Array.isArray(data.staffs) ? data.staffs : []);
    } catch (err) {
      if (!(err instanceof Error && /sign-in/i.test(err.message))) {
        showToast(err instanceof Error ? err.message : 'Could not load staff ledger.', 'error');
      }
    } finally {
      setStaffLoading(false);
    }
  }, [canViewStaffs, session.role, onUnauthorized, showToast]);

  const loadAdmins = useCallback(async () => {
    if (!canManageAdmins) return;
    setAdminLoading(true);
    try {
      const data = await adminApiRequest<AdminAccountsResponse>('/api/admin/accounts', {
        roleHint: session.role,
        onUnauthorized,
      });
      const list = Array.isArray(data.admins) ? data.admins : [];
      setAdmins(list);
      const perm = list.find((a) => Boolean(a.isPermanent)) || list[0] || null;
      setPermanentAdminId(data.permanentAdminId || perm?.id || null);
      setCurrentAdminUsername(data.currentUsername || session.username || '');
      setHasResetPasscode(Boolean(data.hasResetPasscode));
      setEnvPasscodeActive(Boolean(data.envPasscodeActive));
      setResetPasscodeUpdatedAt(data.resetPasscodeUpdatedAt || null);
      if (perm) {
        setPermAdminGoogle(perm.googleEmail || perm.googleSub || '');
      }
    } catch (err) {
      if (!(err instanceof Error && /sign-in/i.test(err.message))) {
        showToast(err instanceof Error ? err.message : 'Could not load admin ledger.', 'error');
      }
    } finally {
      setAdminLoading(false);
    }
  }, [canManageAdmins, session.role, session.username, onUnauthorized, showToast]);

  useEffect(() => {
    void loadStaffs();
    void loadAdmins();
  }, [loadStaffs, loadAdmins]);

  const handleAddStaff = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (newStaffPassword !== newStaffPasswordConfirm) {
      showToast('Staff passwords do not match.', 'error');
      return;
    }
    setSavingStaff(true);
    try {
      await adminApiRequest('/api/admin/staffs', {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: {
          username: newStaffUsername.trim(),
          fullName: newStaffFullName.trim(),
          googleAccount: newStaffGoogle.trim(),
          password: newStaffPassword,
        },
      });
      const added = newStaffUsername.trim();
      setNewStaffUsername('');
      setNewStaffFullName('');
      setNewStaffGoogle('');
      setNewStaffPassword('');
      setNewStaffPasswordConfirm('');
      await loadStaffs();
      showToast(`Added staff "${added}" to Ledger.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add staff account.', 'error');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleToggleStaffActive = async (stf: StaffAccount) => {
    try {
      await adminApiRequest(`/api/admin/staffs/${encodeURIComponent(stf.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: { isActive: !stf.isActive },
      });
      await loadStaffs();
      showToast(`${stf.username} ${stf.isActive ? 'disabled' : 'enabled'}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update staff status.', 'error');
    }
  };

  const handleSaveStaffEdit = async (stf: StaffAccount) => {
    try {
      await adminApiRequest(`/api/admin/staffs/${encodeURIComponent(stf.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: {
          googleAccount: editStaffGoogle.trim(),
          ...(editStaffPass ? { password: editStaffPass } : {}),
        },
      });
      setEditingStaffId(null);
      setEditStaffPass('');
      await loadStaffs();
      showToast(`Updated staff "${stf.username}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update staff.', 'error');
    }
  };

  const handleRemoveStaff = async (stf: StaffAccount) => {
    try {
      await adminApiRequest(`/api/admin/staffs/${encodeURIComponent(stf.id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      setConfirmRemoveStaffId(null);
      await loadStaffs();
      showToast(`Removed staff "${stf.username}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove staff.', 'error');
    }
  };

  const handleSavePermAdmin = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!permanentAdminId) {
      showToast('No permanent admin found.', 'error');
      return;
    }
    setSavingPermAdmin(true);
    try {
      await adminApiRequest(`/api/admin/accounts/${encodeURIComponent(permanentAdminId)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: {
          googleAccount: permAdminGoogle.trim(),
          ...(permAdminPassword ? { password: permAdminPassword } : {}),
        },
      });
      setPermAdminPassword('');
      await loadAdmins();
      showToast('Permanent admin account updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update permanent admin.', 'error');
    } finally {
      setSavingPermAdmin(false);
    }
  };

  const handleAddAdmin = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (newAdminPassword !== newAdminPasswordConfirm) {
      showToast('Admin passwords do not match.', 'error');
      return;
    }
    setSavingNewAdmin(true);
    try {
      await adminApiRequest('/api/admin/accounts', {
        method: 'POST',
        roleHint: session.role,
        onUnauthorized,
        body: {
          username: newAdminUsername.trim(),
          googleAccount: newAdminGoogle.trim(),
          password: newAdminPassword,
        },
      });
      const added = newAdminUsername.trim();
      setNewAdminUsername('');
      setNewAdminGoogle('');
      setNewAdminPassword('');
      setNewAdminPasswordConfirm('');
      await loadAdmins();
      showToast(`Added admin "${added}" to Ledger.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add admin account.', 'error');
    } finally {
      setSavingNewAdmin(false);
    }
  };

  const handleSaveAdminEdit = async (adm: AdminAccount) => {
    try {
      await adminApiRequest(`/api/admin/accounts/${encodeURIComponent(adm.id)}`, {
        method: 'PATCH',
        roleHint: session.role,
        onUnauthorized,
        body: {
          googleAccount: editAdminGoogle.trim(),
          ...(editAdminPass ? { password: editAdminPass } : {}),
        },
      });
      setEditingAdminId(null);
      setEditAdminPass('');
      await loadAdmins();
      showToast(`Updated admin "${adm.username}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update admin.', 'error');
    }
  };

  const handleRemoveAdmin = async (adm: AdminAccount) => {
    try {
      await adminApiRequest(`/api/admin/accounts/${encodeURIComponent(adm.id)}`, {
        method: 'DELETE',
        roleHint: session.role,
        onUnauthorized,
      });
      setConfirmRemoveAdminId(null);
      await loadAdmins();
      showToast(`Removed admin "${adm.username}".`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not remove admin.', 'error');
    }
  };

  const handleSavePasscode = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const code = definePasscode.trim();
    if (code !== definePasscodeConfirm.trim()) {
      showToast('Reset passcodes do not match.', 'error');
      return;
    }
    setSavingPasscode(true);
    try {
      await adminApiRequest('/api/admin/reset-passcode', {
        method: 'PUT',
        roleHint: session.role,
        onUnauthorized,
        body: { resetPasscode: code },
      });
      setDefinePasscode('');
      setDefinePasscodeConfirm('');
      await loadAdmins();
      showToast('Password reset passcode saved.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save reset passcode.', 'error');
    } finally {
      setSavingPasscode(false);
    }
  };

  const permanentAdmin = admins.find((a) => Boolean(a.isPermanent)) || admins[0] || null;

  return (
    <div className="space-y-6">
      <section className="bg-white border border-stonewarm rounded-xl p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stonewarm pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Access Directory
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Ledger
            </h1>
            <p className="mt-1 text-xs text-stone-600">
              Manage authorized Staffs and Admins along with their credentials and Google Sign-In accounts.
            </p>
          </div>
          <div
            className="inline-flex p-1 bg-sand border border-stonewarm rounded-xl self-start sm:self-auto gap-1"
            role="tablist"
            aria-label="Ledger Sub-Tabs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subtab === 'staffs'}
              onClick={() => setSubtab('staffs')}
              className={
                subtab === 'staffs'
                  ? 'px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#431067] text-white shadow-sm transition-colors cursor-pointer'
                  : 'px-4 py-2 text-xs sm:text-sm font-medium rounded-lg text-stone-700 hover:text-[#431067] transition-colors cursor-pointer'
              }
            >
              <i className="fa-solid fa-users text-xs mr-1.5" aria-hidden="true" />
              <span>Staffs</span>
            </button>
            {canManageAdmins && (
              <button
                type="button"
                role="tab"
                aria-selected={subtab === 'admins'}
                onClick={() => setSubtab('admins')}
                className={
                  subtab === 'admins'
                    ? 'px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#431067] text-white shadow-sm transition-colors cursor-pointer'
                    : 'px-4 py-2 text-xs sm:text-sm font-medium rounded-lg text-stone-700 hover:text-[#431067] transition-colors cursor-pointer'
                }
              >
                <i className="fa-solid fa-user-shield text-xs mr-1.5" aria-hidden="true" />
                <span>Admins</span>
              </button>
            )}
          </div>
        </div>

        {/* STAFFS SUB-TAB */}
        {subtab === 'staffs' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <form
              onSubmit={handleAddStaff}
              className="lg:col-span-5 bg-ivory/80 border border-stonewarm rounded-xl p-4 sm:p-5 space-y-3.5 self-start"
            >
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                  Add Staff Account
                </h2>
                <p className="text-[11px] text-stone-600 mt-1">
                  Assign a staff username, password, and the exact Google account authorized to authenticate.
                </p>
              </div>
              <div>
                <label
                  htmlFor="nc-ledger-staff-username"
                  className="block text-xs font-semibold text-stone-800 mb-1"
                >
                  Staff Username *
                </label>
                <input
                  id="nc-ledger-staff-username"
                  type="text"
                  required
                  autoComplete="off"
                  value={newStaffUsername}
                  onChange={(e) => setNewStaffUsername(e.target.value)}
                  placeholder="e.g. staff_ananya"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label
                  htmlFor="nc-ledger-staff-fullname"
                  className="block text-xs font-semibold text-stone-800 mb-1"
                >
                  Full Name / Role <span className="font-normal text-stone-500">(Optional)</span>
                </label>
                <input
                  id="nc-ledger-staff-fullname"
                  type="text"
                  value={newStaffFullName}
                  onChange={(e) => setNewStaffFullName(e.target.value)}
                  placeholder="e.g. Ananya · Dispatch Desk"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div>
                <label
                  htmlFor="nc-ledger-staff-google"
                  className="block text-xs font-semibold text-stone-800 mb-1"
                >
                  Authorized Google Account Email or ID *
                </label>
                <input
                  id="nc-ledger-staff-google"
                  type="text"
                  required
                  value={newStaffGoogle}
                  onChange={(e) => setNewStaffGoogle(e.target.value)}
                  placeholder="staffmember@gmail.com or Google Account ID"
                  className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="nc-ledger-staff-password"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Password *
                  </label>
                  <input
                    id="nc-ledger-staff-password"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={newStaffPassword}
                    onChange={(e) => setNewStaffPassword(e.target.value)}
                    placeholder="Min 6 chars"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="nc-ledger-staff-confirm"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Confirm Password *
                  </label>
                  <input
                    id="nc-ledger-staff-confirm"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={newStaffPasswordConfirm}
                    onChange={(e) => setNewStaffPasswordConfirm(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  <i className="fa-solid fa-user-plus text-[11px] text-gold-soft" aria-hidden="true" />
                  <span>{savingStaff ? 'Adding…' : 'Add Staff Account'}</span>
                </button>
              </div>
            </form>

            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                  Staff Ledger
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sand text-[#431067] border border-stonewarm">
                  {staffs.length} {staffs.length === 1 ? 'Staff' : 'Staffs'}
                </span>
              </div>
              {staffLoading && staffs.length === 0 ? (
                <p className="text-xs text-stone-500 bg-ivory border border-stonewarm rounded-lg px-4 py-5 text-center">
                  Loading staff accounts…
                </p>
              ) : staffs.length === 0 ? (
                <p className="text-xs text-stone-500 bg-ivory border border-stonewarm rounded-lg px-4 py-5 text-center">
                  No staff accounts added to the ledger yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {staffs.map((stf) => {
                    const isEditing = editingStaffId === stf.id;
                    const isConfirming = confirmRemoveStaffId === stf.id;
                    const googleDisplay = stf.googleEmail || stf.googleSub || 'Not linked';
                    return (
                      <div
                        key={stf.id}
                        className="bg-ivory border border-stonewarm rounded-xl p-3.5 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-stone-900">
                                {stf.username}
                              </span>
                              {stf.fullName && (
                                <span className="text-stone-700 font-medium">{stf.fullName}</span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  stf.isActive
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-stone-100 text-stone-600 border-stone-200'
                                }`}
                              >
                                {stf.isActive ? 'Active' : 'Disabled'}
                              </span>
                            </div>
                            <p className="text-[11px] text-stone-600 break-all">
                              <i className="fa-brands fa-google text-[#431067] mr-1" aria-hidden="true" />
                              <span>{googleDisplay}</span>
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingStaffId(null);
                                } else {
                                  setEditingStaffId(stf.id);
                                  setEditStaffGoogle(stf.googleEmail || stf.googleSub || '');
                                  setEditStaffPass('');
                                }
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-md transition-colors cursor-pointer"
                            >
                              {isEditing ? 'Close' : 'Edit'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStaffActive(stf)}
                              className="px-2.5 py-1 text-[11px] font-medium text-stone-700 bg-white hover:bg-sand border border-stonewarm rounded-md transition-colors cursor-pointer"
                            >
                              {stf.isActive ? 'Disable' : 'Enable'}
                            </button>
                            {isConfirming ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveStaff(stf)}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md cursor-pointer"
                                >
                                  Confirm Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveStaffId(null)}
                                  className="px-2 py-1 text-[11px] font-medium text-stone-700 bg-white border border-stonewarm rounded-md cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveStaffId(stf.id)}
                                className="px-2.5 py-1 text-[11px] font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-md cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditing && (
                          <div className="pt-2 border-t border-stonewarm/80 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                placeholder="Google email or ID"
                                value={editStaffGoogle}
                                onChange={(e) => setEditStaffGoogle(e.target.value)}
                                className="px-3 py-1.5 text-xs bg-white border border-stonewarm rounded-lg"
                              />
                              <input
                                type="password"
                                placeholder="New password (optional)"
                                value={editStaffPass}
                                onChange={(e) => setEditStaffPass(e.target.value)}
                                className="px-3 py-1.5 text-xs bg-white border border-stonewarm rounded-lg"
                              />
                            </div>
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => void handleSaveStaffEdit(stf)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                              >
                                Save Changes
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ADMINS SUB-TAB */}
        {subtab === 'admins' && canManageAdmins && (
          <div className="space-y-5">
            <div className="bg-gradient-to-br from-[#F5EFFA] to-white border border-[#431067]/30 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-[#431067] text-gold-soft">
                      Permanent Admin
                    </span>
                    <span className="font-mono text-sm font-bold text-stone-900">
                      {permanentAdmin ? permanentAdmin.username : 'Not configured'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-600 mt-1">
                    Primary permanent administrator account. Protected against deletion and configurable with a dedicated Google Sign-In account.
                  </p>
                </div>
              </div>
              <form
                onSubmit={handleSavePermAdmin}
                className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              >
                <div className="sm:col-span-5">
                  <label
                    htmlFor="nc-perm-admin-google"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Permanent Admin Google Account Email / ID
                  </label>
                  <input
                    id="nc-perm-admin-google"
                    type="text"
                    value={permAdminGoogle}
                    onChange={(e) => setPermAdminGoogle(e.target.value)}
                    placeholder="owner@gmail.com or Google Account ID"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label
                    htmlFor="nc-perm-admin-pass"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    New Password <span className="font-normal text-stone-500">(Optional)</span>
                  </label>
                  <input
                    id="nc-perm-admin-pass"
                    type="password"
                    autoComplete="new-password"
                    value={permAdminPassword}
                    onChange={(e) => setPermAdminPassword(e.target.value)}
                    placeholder="Leave blank to keep current"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={savingPermAdmin}
                    className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
                  >
                    {savingPermAdmin ? 'Saving…' : 'Save Permanent Admin'}
                  </button>
                </div>
              </form>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handleAddAdmin}
                className="lg:col-span-5 bg-ivory/80 border border-stonewarm rounded-xl p-4 sm:p-5 space-y-3.5 self-start"
              >
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                    Add Other Admin Account
                  </h2>
                  <p className="text-[11px] text-stone-600 mt-1">
                    Define an additional admin username, password, and Google account ID/email for Google Sign-In.
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="nc-new-admin-username"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Admin Username *
                  </label>
                  <input
                    id="nc-new-admin-username"
                    type="text"
                    required
                    autoComplete="off"
                    value={newAdminUsername}
                    onChange={(e) => setNewAdminUsername(e.target.value)}
                    placeholder="e.g. manager_kavya"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="nc-new-admin-google"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Google Account Email or ID *
                  </label>
                  <input
                    id="nc-new-admin-google"
                    type="text"
                    required
                    value={newAdminGoogle}
                    onChange={(e) => setNewAdminGoogle(e.target.value)}
                    placeholder="adminuser@gmail.com or Google Account ID"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="nc-new-admin-pass"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Password *
                    </label>
                    <input
                      id="nc-new-admin-pass"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      placeholder="Min 6 chars"
                      className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="nc-new-admin-confirm"
                      className="block text-xs font-semibold text-stone-800 mb-1"
                    >
                      Confirm Password *
                    </label>
                    <input
                      id="nc-new-admin-confirm"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={newAdminPasswordConfirm}
                      onChange={(e) => setNewAdminPasswordConfirm(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2 text-sm bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingNewAdmin}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
                  >
                    <i className="fa-solid fa-user-shield text-[11px] text-gold-soft" aria-hidden="true" />
                    <span>{savingNewAdmin ? 'Adding…' : 'Add Admin Account'}</span>
                  </button>
                </div>
              </form>

              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                    Admins Ledger
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sand text-[#431067] border border-stonewarm">
                    {admins.length} {admins.length === 1 ? 'Admin' : 'Admins'}
                  </span>
                </div>
                {adminLoading && admins.length === 0 ? (
                  <p className="text-xs text-stone-500">Loading admin accounts…</p>
                ) : admins.length === 0 ? (
                  <p className="text-xs text-stone-500">No admin accounts found.</p>
                ) : (
                  <div className="space-y-2.5">
                    {admins.map((adm) => {
                      const isCurrent =
                        adm.username.toLowerCase() === currentAdminUsername.toLowerCase();
                      const isPerm = Boolean(adm.isPermanent);
                      const isEditing = editingAdminId === adm.id;
                      const isConfirming = confirmRemoveAdminId === adm.id;
                      const googleDisplay = adm.googleEmail || adm.googleSub || 'Not linked';
                      return (
                        <div
                          key={adm.id}
                          className="bg-ivory border border-stonewarm rounded-xl p-3.5 space-y-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-stone-900">
                                  {adm.username}
                                </span>
                                {isPerm && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E3C17D] text-[#2F094B]">
                                    Permanent
                                  </span>
                                )}
                                {isCurrent && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#431067] text-white">
                                    Active Session
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-stone-600 break-all">
                                <i className="fa-brands fa-google text-[#431067] mr-1" aria-hidden="true" />
                                <span>{googleDisplay}</span>
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingAdminId(null);
                                  } else {
                                    setEditingAdminId(adm.id);
                                    setEditAdminGoogle(adm.googleEmail || adm.googleSub || '');
                                    setEditAdminPass('');
                                  }
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold text-[#431067] bg-white hover:bg-sand border border-stonewarm rounded-md transition-colors cursor-pointer"
                              >
                                {isEditing ? 'Close' : 'Edit Google / PW'}
                              </button>
                              {!isCurrent && !isPerm && admins.length > 1 && (
                                isConfirming ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleRemoveAdmin(adm)}
                                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md cursor-pointer"
                                    >
                                      Confirm Remove
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveAdminId(null)}
                                      className="px-2 py-1 text-[11px] font-medium text-stone-700 bg-white border border-stonewarm rounded-md cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveAdminId(adm.id)}
                                    className="px-2.5 py-1 text-[11px] font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-md cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                )
                              )}
                            </div>
                          </div>

                          {isEditing && (
                            <div className="pt-2 border-t border-stonewarm/80 space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  type="text"
                                  placeholder="Google email or ID"
                                  value={editAdminGoogle}
                                  onChange={(e) => setEditAdminGoogle(e.target.value)}
                                  className="px-3 py-1.5 text-xs bg-white border border-stonewarm rounded-lg"
                                />
                                <input
                                  type="password"
                                  placeholder="New password (optional)"
                                  value={editAdminPass}
                                  onChange={(e) => setEditAdminPass(e.target.value)}
                                  className="px-3 py-1.5 text-xs bg-white border border-stonewarm rounded-lg"
                                />
                              </div>
                              <div className="flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => void handleSaveAdminEdit(adm)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-lg cursor-pointer"
                                >
                                  Save Changes
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Password Reset Passcode */}
            <form
              onSubmit={handleSavePasscode}
              className="bg-ivory/80 border border-stonewarm rounded-xl p-4 sm:p-5 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#431067]">
                  Password Reset Passcode
                </h3>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    hasResetPasscode || envPasscodeActive
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {envPasscodeActive
                    ? 'Server Env Override'
                    : hasResetPasscode
                      ? 'Passcode Defined'
                      : 'Not Set'}
                </span>
              </div>
              <p className="text-xs text-stone-600">
                Define a secret passcode here. Anyone attempting to reset an admin password from the Admin Inventory login popup must enter this passcode.
              </p>
              {envPasscodeActive && (
                <p className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Server environment passcode (ADMIN_RESET_PASSCODE) is currently active and takes priority over the stored passcode.
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="nc-define-reset-passcode"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Define / New Reset Passcode (min 4 chars) *
                  </label>
                  <input
                    id="nc-define-reset-passcode"
                    type="password"
                    required
                    autoComplete="off"
                    value={definePasscode}
                    onChange={(e) => setDefinePasscode(e.target.value)}
                    placeholder="Enter secret reset passcode"
                    className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="nc-define-reset-passcode-confirm"
                    className="block text-xs font-semibold text-stone-800 mb-1"
                  >
                    Confirm Reset Passcode *
                  </label>
                  <input
                    id="nc-define-reset-passcode-confirm"
                    type="password"
                    required
                    autoComplete="off"
                    value={definePasscodeConfirm}
                    onChange={(e) => setDefinePasscodeConfirm(e.target.value)}
                    placeholder="Re-enter reset passcode"
                    className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/30 focus:border-[#431067]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-stone-500">
                  {resetPasscodeUpdatedAt ? `Updated ${formatAdminTimestamp(resetPasscodeUpdatedAt)}` : ''}
                </span>
                <button
                  type="submit"
                  disabled={savingPasscode}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  <i className="fa-solid fa-key text-[11px] text-gold-soft" aria-hidden="true" />
                  <span>{savingPasscode ? 'Saving…' : 'Save Reset Passcode'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </section>
    </div>
  );
};
