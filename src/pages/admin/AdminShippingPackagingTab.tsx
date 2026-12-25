import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ShippingPackagingSummaryRow } from '../../components/ShippingPackagingSummaryRow';
import { useToast } from '../../context/ToastContext';
import {
  DEFAULT_SHIPPING_PACKAGING_RULES,
  calculateShippingAndPackaging,
  formatPaiseToInr,
  paiseToRupeeNumber,
  parseRupeesToPaise,
  validateShippingPackagingRules,
  type FreeThresholdScope,
  type GstPricingMode,
  type PackagingMode,
  type ShippingPackagingRules,
  type ShippingSlabOverride,
} from '../../lib/shippingPackaging';
import {
  createApiShippingRepo,
  readLocalShippingRules,
  writeLocalShippingRules,
} from '../../lib/shippingPackagingRepo';
import { formatAdminTimestamp, hasAdminPerm } from './adminApi';
import { INDIAN_STATES, type AdminConsoleSession } from './adminTypes';

interface AdminShippingPackagingTabProps {
  session: AdminConsoleSession;
  onUnauthorized: () => void;
  onRefreshStoreSettings?: () => Promise<void>;
}

const PACKAGING_MODE_OPTIONS: Array<{ value: PackagingMode; label: string; hint: string }> = [
  { value: 'flat_per_order', label: 'Flat per Order', hint: 'Fixed charge regardless of weight or items' },
  { value: 'per_slab', label: 'Per Weight Slab', hint: 'Multiplied by ceiling courier slab units' },
  { value: 'per_item', label: 'Per Item', hint: 'Multiplied by total item count in cart' },
];

function cloneRules(r: ShippingPackagingRules): ShippingPackagingRules {
  return {
    ...r,
    slabOverrides: r.slabOverrides.map((o) => ({ ...o })),
  };
}

function rulesEqual(a: ShippingPackagingRules, b: ShippingPackagingRules): boolean {
  const { updatedAt: _ua, ...restA } = a;
  const { updatedAt: _ub, ...restB } = b;
  return JSON.stringify(restA) === JSON.stringify(restB);
}

export const AdminShippingPackagingTab: React.FC<AdminShippingPackagingTabProps> = ({
  session,
  onUnauthorized,
  onRefreshStoreSettings,
}) => {
  const { showToast } = useToast();
  const canWrite = hasAdminPerm(session, 'settings_delivery', 'write');

  const repo = useMemo(
    () => createApiShippingRepo(session.role, onUnauthorized),
    [session.role, onUnauthorized]
  );

  const [savedRules, setSavedRules] = useState<ShippingPackagingRules>(() => readLocalShippingRules());
  const [draft, setDraft] = useState<ShippingPackagingRules>(() => cloneRules(readLocalShippingRules()));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState('');

  // Editable rupee string inputs for smooth typing without float/rounding jumps
  const [insideRateText, setInsideRateText] = useState(() =>
    String(paiseToRupeeNumber(savedRules.insideStateRatePaise))
  );
  const [outsideRateText, setOutsideRateText] = useState(() =>
    String(paiseToRupeeNumber(savedRules.outsideStateRatePaise))
  );
  const [stepWeightText, setStepWeightText] = useState(() => String(savedRules.stepWeightKg));
  const [packagingAmtText, setPackagingAmtText] = useState(() =>
    String(paiseToRupeeNumber(savedRules.packagingAmountPaise))
  );
  const [bufferKgText, setBufferKgText] = useState(() => String(savedRules.packagingWeightBufferKg));
  const [gstRateText, setGstRateText] = useState(() => String(savedRules.gstRatePercent));
  const [thresholdText, setThresholdText] = useState(() =>
    String(paiseToRupeeNumber(savedRules.freeThresholdMinSubtotalPaise))
  );

  // Live Preview & Test Calculator state
  const [testState, setTestState] = useState('Tamil Nadu');
  const [testWeightText, setTestWeightText] = useState('1.2');
  const [testItemsText, setTestItemsText] = useState('2');
  const [testSubtotalText, setTestSubtotalText] = useState('1899');

  const syncTextInputsFromRules = useCallback((r: ShippingPackagingRules) => {
    setInsideRateText(String(paiseToRupeeNumber(r.insideStateRatePaise)));
    setOutsideRateText(String(paiseToRupeeNumber(r.outsideStateRatePaise)));
    setStepWeightText(String(r.stepWeightKg));
    setPackagingAmtText(String(paiseToRupeeNumber(r.packagingAmountPaise)));
    setBufferKgText(String(r.packagingWeightBufferKg));
    setGstRateText(String(r.gstRatePercent));
    setThresholdText(String(paiseToRupeeNumber(r.freeThresholdMinSubtotalPaise)));
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const fetched = await repo.getRules();
        if (!active) return;
        setSavedRules(cloneRules(fetched));
        setDraft(cloneRules(fetched));
        syncTextInputsFromRules(fetched);
      } catch {
        if (!active) return;
        const local = readLocalShippingRules();
        setSavedRules(cloneRules(local));
        setDraft(cloneRules(local));
        syncTextInputsFromRules(local);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [repo, syncTextInputsFromRules]);

  const isDirty = useMemo(() => !rulesEqual(draft, savedRules), [draft, savedRules]);

  const liveResult = useMemo(() => {
    const weight = Number(testWeightText);
    const items = Number(testItemsText);
    const subtotalPaise = parseRupeesToPaise(testSubtotalText);
    return calculateShippingAndPackaging(draft, {
      destinationState: testState,
      totalWeightKg: Number.isFinite(weight) && weight >= 0 ? weight : 0,
      cartSubtotalPaise: subtotalPaise,
      totalItemsCount: Number.isFinite(items) && items >= 0 ? Math.floor(items) : 0,
    });
  }, [draft, testState, testWeightText, testItemsText, testSubtotalText]);

  const handleAddSlabOverride = () => {
    const used = new Set(draft.slabOverrides.map((o) => o.slabIndex));
    let nextIdx = 1;
    while (used.has(nextIdx)) nextIdx += 1;
    const nextOverride: ShippingSlabOverride = {
      slabIndex: nextIdx,
      insideStatePricePaise: nextIdx * draft.insideStateRatePaise,
      outsideStatePricePaise: nextIdx * draft.outsideStateRatePaise,
    };
    setDraft((prev) => ({
      ...prev,
      slabOverrides: [...prev.slabOverrides, nextOverride].sort((a, b) => a.slabIndex - b.slabIndex),
    }));
    setValidationError('');
  };

  const handleUpdateSlabOverride = (
    idx: number,
    patch: Partial<{ slabIndex: number; insideStatePricePaise: number; outsideStatePricePaise: number }>
  ) => {
    setDraft((prev) => ({
      ...prev,
      slabOverrides: prev.slabOverrides.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    }));
    setValidationError('');
  };

  const handleRemoveSlabOverride = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      slabOverrides: prev.slabOverrides.filter((_, i) => i !== idx),
    }));
    setValidationError('');
  };

  const handleCancel = () => {
    const restored = cloneRules(savedRules);
    setDraft(restored);
    syncTextInputsFromRules(restored);
    setValidationError('');
    showToast('Unsaved changes discarded.', 'info');
  };

  const handleResetDefaults = () => {
    const defaults = cloneRules(DEFAULT_SHIPPING_PACKAGING_RULES);
    defaults.updatedAt = savedRules.updatedAt;
    setDraft(defaults);
    syncTextInputsFromRules(defaults);
    setValidationError('');
    showToast('Defaults loaded into editor. Click Save to apply.', 'info');
  };

  const handleSave = async () => {
    setValidationError('');
    const candidate: ShippingPackagingRules = {
      ...draft,
      stepWeightKg: Number(stepWeightText),
      insideStateRatePaise: parseRupeesToPaise(insideRateText),
      outsideStateRatePaise: parseRupeesToPaise(outsideRateText),
      packagingAmountPaise: parseRupeesToPaise(packagingAmtText),
      packagingWeightBufferKg: Number(bufferKgText),
      gstRatePercent: Number(gstRateText),
      freeThresholdMinSubtotalPaise: parseRupeesToPaise(thresholdText),
    };

    const checked = validateShippingPackagingRules(candidate);
    if (!checked.ok) {
      setValidationError(checked.error);
      showToast(checked.error, 'error');
      return;
    }

    setSaving(true);
    try {
      const saved = await repo.saveRules(checked.rules);
      writeLocalShippingRules(saved);
      setSavedRules(cloneRules(saved));
      setDraft(cloneRules(saved));
      syncTextInputsFromRules(saved);
      await onRefreshStoreSettings?.();
      showToast('Shipping & Packaging rules saved.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save Shipping & Packaging rules.';
      setValidationError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-stonewarm rounded-2xl p-10 text-center space-y-2 shadow-sm">
        <i className="fa-solid fa-spinner fa-spin text-xl text-[#431067]" aria-hidden="true" />
        <p className="text-xs font-medium text-stone-600">Loading Shipping &amp; Packaging rules…</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Top Action Bar */}
      <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#431067]">
              Unified Fulfillment Pricing
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-stone-900">
              Shipping &amp; Packaging
            </h1>
            <p className="text-xs text-stone-600 max-w-2xl">
              Manage courier weight slabs, packaging fees, shared GST calculation, and free shipping
              thresholds in one place. Customers always see a single cumulative{' '}
              <strong className="text-stone-800">Shipping &amp; Packaging</strong> line at checkout.
            </p>
            {savedRules.updatedAt && (
              <p className="text-[11px] text-stone-500 pt-0.5 tabular-nums">
                Last saved: <span className="font-medium text-stone-700">{formatAdminTimestamp(savedRules.updatedAt)}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Active / Inactive Switch */}
            <label
              className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                draft.isActive
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-stone-100 border-stonewarm text-stone-600'
              } ${canWrite ? 'cursor-pointer' : 'opacity-70'}`}
            >
              <input
                type="checkbox"
                disabled={!canWrite}
                checked={draft.isActive}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, isActive: e.target.checked }));
                  setValidationError('');
                }}
                className="sr-only"
              />
              <span
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  draft.isActive ? 'bg-emerald-600' : 'bg-stone-400'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                    draft.isActive ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span>{draft.isActive ? 'Active' : 'Inactive'}</span>
            </label>

            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-stone-700 bg-sand hover:bg-stonewarm/60 border border-stonewarm rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  <i className="fa-solid fa-rotate-left text-[11px]" aria-hidden="true" />
                  <span>Reset to Defaults</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={saving || !isDirty}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-stone-700 bg-white hover:bg-ivory border border-stonewarm rounded-xl transition-colors cursor-pointer disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#431067] hover:bg-[#2F094B] rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                >
                  <i
                    className={`fa-solid ${saving ? 'fa-spinner fa-spin' : 'fa-floppy-disk'} text-[11px]`}
                    aria-hidden="true"
                  />
                  <span>{saving ? 'Saving…' : 'Save Changes'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {validationError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800"
          >
            <i className="fa-solid fa-circle-exclamation shrink-0" aria-hidden="true" />
            <span>{validationError}</span>
          </div>
        )}

        {isDirty && canWrite && !validationError && (
          <div className="mt-4 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <i className="fa-solid fa-pen-to-square text-[#B8863B] shrink-0" aria-hidden="true" />
            <span>You have unsaved changes. The Live Preview below reflects your draft rules.</span>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left column: Sections A, B, C */}
        <div className="xl:col-span-7 space-y-6">
          {/* SECTION A: Courier Delivery Rules */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#431067] text-gold-soft flex items-center justify-center shrink-0">
                <i className="fa-solid fa-truck-fast text-sm" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#B8863B]">
                  Section A
                </p>
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Courier Delivery Rules
                </h2>
                <p className="text-xs text-stone-600">
                  Ceiling weight-slab pricing: any partial step rounds up to the next full slab unit.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="font-semibold text-stone-700">Primary / Home State</span>
                <input
                  type="text"
                  list="shipping-indian-states"
                  disabled={!canWrite}
                  value={draft.primaryState}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, primaryState: e.target.value }));
                    setValidationError('');
                  }}
                  placeholder="Tamil Nadu"
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                />
                <span className="block text-[11px] text-stone-500">
                  Aliases like &ldquo;TN&rdquo; or &ldquo;tamilnadu&rdquo; normalize automatically.
                </span>
              </label>

              <label className="space-y-1.5">
                <span className="font-semibold text-stone-700">Step Weight (kg)</span>
                <input
                  type="number"
                  min={0.1}
                  max={100}
                  step="0.05"
                  disabled={!canWrite}
                  value={stepWeightText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStepWeightText(val);
                    const num = Number(val);
                    if (Number.isFinite(num) && num > 0) {
                      setDraft((prev) => ({ ...prev, stepWeightKg: num }));
                    }
                    setValidationError('');
                  }}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                />
                <span className="block text-[11px] text-stone-500">
                  Default 1 kg (≤1 kg = 1 slab, &gt;1 to 2 kg = 2 slabs).
                </span>
              </label>

              <label className="space-y-1.5">
                <span className="font-semibold text-stone-700">
                  Inside {draft.primaryState || 'Primary State'} Rate / Step (₹)
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!canWrite}
                  value={insideRateText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInsideRateText(val);
                    setDraft((prev) => ({
                      ...prev,
                      insideStateRatePaise: parseRupeesToPaise(val),
                    }));
                    setValidationError('');
                  }}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                />
              </label>

              <label className="space-y-1.5">
                <span className="font-semibold text-stone-700">
                  Outside {draft.primaryState || 'Primary State'} Rate / Step (₹)
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!canWrite}
                  value={outsideRateText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOutsideRateText(val);
                    setDraft((prev) => ({
                      ...prev,
                      outsideStateRatePaise: parseRupeesToPaise(val),
                    }));
                    setValidationError('');
                  }}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                />
              </label>
            </div>

            {/* Optional Slab Override Table */}
            <div className="pt-4 border-t border-stonewarm/70 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-stone-900">
                    Optional Per-Slab Exact Overrides
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    Override exact courier prices for specific slab numbers (e.g. Slab 1, 2, 3). Higher
                    slabs fall back to the per-step rates above.
                  </p>
                </div>
                {canWrite && (
                  <button
                    type="button"
                    onClick={handleAddSlabOverride}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#431067] bg-sand hover:bg-stonewarm/60 border border-[#431067]/25 rounded-lg cursor-pointer shrink-0"
                  >
                    <i className="fa-solid fa-plus text-[10px]" aria-hidden="true" />
                    <span>Add Slab Override</span>
                  </button>
                )}
              </div>

              {draft.slabOverrides.length === 0 ? (
                <div className="px-4 py-3 rounded-xl bg-ivory border border-dashed border-stonewarm text-xs text-stone-500">
                  No slab overrides configured. Every slab uses the standard per-step rate.
                </div>
              ) : (
                <div className="overflow-x-auto border border-stonewarm rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-sand/80 text-stone-700 border-b border-stonewarm">
                      <tr>
                        <th className="text-left font-semibold px-3 py-2">Slab #</th>
                        <th className="text-left font-semibold px-3 py-2">Weight Range</th>
                        <th className="text-left font-semibold px-3 py-2">Inside State (₹)</th>
                        <th className="text-left font-semibold px-3 py-2">Outside State (₹)</th>
                        {canWrite && <th className="text-right font-semibold px-3 py-2 w-12" />}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stonewarm/60 bg-white">
                      {draft.slabOverrides.map((ov, idx) => {
                        const minW = Math.max(0, (ov.slabIndex - 1) * draft.stepWeightKg);
                        const maxW = ov.slabIndex * draft.stepWeightKg;
                        return (
                          <tr key={`${idx}-${ov.slabIndex}`}>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={1}
                                max={100}
                                step={1}
                                disabled={!canWrite}
                                value={ov.slabIndex}
                                onChange={(e) =>
                                  handleUpdateSlabOverride(idx, {
                                    slabIndex: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                  })
                                }
                                className="w-16 px-2 py-1 bg-ivory border border-stonewarm rounded-md tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-2 text-stone-500 whitespace-nowrap tabular-nums">
                              {minW === 0 ? '0' : `>${minW.toFixed(2).replace(/\.00$/, '')}`}–
                              {maxW.toFixed(2).replace(/\.00$/, '')} kg
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                disabled={!canWrite}
                                value={paiseToRupeeNumber(ov.insideStatePricePaise)}
                                onChange={(e) =>
                                  handleUpdateSlabOverride(idx, {
                                    insideStatePricePaise: parseRupeesToPaise(e.target.value),
                                  })
                                }
                                className="w-24 px-2 py-1 bg-ivory border border-stonewarm rounded-md tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                disabled={!canWrite}
                                value={paiseToRupeeNumber(ov.outsideStatePricePaise)}
                                onChange={(e) =>
                                  handleUpdateSlabOverride(idx, {
                                    outsideStatePricePaise: parseRupeesToPaise(e.target.value),
                                  })
                                }
                                className="w-24 px-2 py-1 bg-ivory border border-stonewarm rounded-md tabular-nums"
                              />
                            </td>
                            {canWrite && (
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSlabOverride(idx)}
                                  className="text-rose-700 hover:bg-rose-50 px-2 py-1 rounded cursor-pointer"
                                  aria-label={`Remove slab ${ov.slabIndex} override`}
                                >
                                  <i className="fa-regular fa-trash-can" aria-hidden="true" />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* SECTION B: Packaging Charges */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#431067] text-gold-soft flex items-center justify-center shrink-0">
                  <i className="fa-solid fa-box-open text-sm" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#B8863B]">
                    Section B
                  </p>
                  <h2 className="font-display text-lg font-semibold text-stone-900">
                    Packaging Charges
                  </h2>
                  <p className="text-xs text-stone-600">
                    Added to delivery before GST and shown to customers combined as one line item.
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 shrink-0 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={draft.packagingEnabled}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, packagingEnabled: e.target.checked }));
                    setValidationError('');
                  }}
                  className="rounded border-stonewarm text-[#431067] focus:ring-[#431067]/30"
                />
                <span>{draft.packagingEnabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div className={`space-y-4 text-xs ${draft.packagingEnabled ? '' : 'opacity-55'}`}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {PACKAGING_MODE_OPTIONS.map((opt) => {
                  const selected = draft.packagingMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canWrite || !draft.packagingEnabled}
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, packagingMode: opt.value }));
                        setValidationError('');
                      }}
                      className={`text-left p-3 rounded-xl border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-[#431067]/5 border-[#431067] ring-1 ring-[#431067]/20'
                          : 'bg-ivory border-stonewarm hover:border-[#431067]/40'
                      }`}
                    >
                      <p className={`font-semibold ${selected ? 'text-[#431067]' : 'text-stone-900'}`}>
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-stone-500 mt-0.5 leading-snug">{opt.hint}</p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5">
                  <span className="font-semibold text-stone-700">
                    Packaging Charge Amount (₹)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canWrite || !draft.packagingEnabled}
                    value={packagingAmtText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPackagingAmtText(val);
                      setDraft((prev) => ({
                        ...prev,
                        packagingAmountPaise: parseRupeesToPaise(val),
                      }));
                      setValidationError('');
                    }}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                  />
                </label>

                <div className="space-y-1.5">
                  <label className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-700">Weight Buffer (kg)</span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-stone-600 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={!canWrite}
                        checked={draft.packagingWeightBufferEnabled}
                        onChange={(e) => {
                          setDraft((prev) => ({
                            ...prev,
                            packagingWeightBufferEnabled: e.target.checked,
                          }));
                          setValidationError('');
                        }}
                        className="rounded border-stonewarm text-[#431067]"
                      />
                      Add to courier slab weight
                    </span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step="0.01"
                    disabled={!canWrite || !draft.packagingWeightBufferEnabled}
                    value={bufferKgText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBufferKgText(val);
                      const num = Number(val);
                      if (Number.isFinite(num) && num >= 0) {
                        setDraft((prev) => ({ ...prev, packagingWeightBufferKg: num }));
                      }
                      setValidationError('');
                    }}
                    className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                  />
                  <span className="block text-[11px] text-stone-500">
                    Box/wrap weight (e.g. 0.05 kg) added before rounding slabs up.
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION C: GST & Thresholds */}
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#431067] text-gold-soft flex items-center justify-center shrink-0">
                <i className="fa-solid fa-percent text-sm" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#B8863B]">
                  Section C
                </p>
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  GST &amp; Thresholds
                </h2>
                <p className="text-xs text-stone-600">
                  GST is computed once on the combined Shipping &amp; Packaging value to avoid rounding drift.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5">
                <span className="font-semibold text-stone-700">
                  Shared GST Rate (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  disabled={!canWrite}
                  value={gstRateText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setGstRateText(val);
                    const num = Number(val);
                    if (Number.isFinite(num) && num >= 0 && num <= 100) {
                      setDraft((prev) => ({ ...prev, gstRatePercent: num }));
                    }
                    setValidationError('');
                  }}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                />
              </label>

              <div className="space-y-1.5">
                <span className="block font-semibold text-stone-700">Pricing Mode</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-sand border border-stonewarm rounded-xl">
                  {(['inclusive', 'exclusive'] as GstPricingMode[]).map((mode) => {
                    const active = draft.gstPricingMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        disabled={!canWrite}
                        onClick={() => {
                          setDraft((prev) => ({ ...prev, gstPricingMode: mode }));
                          setValidationError('');
                        }}
                        className={`py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                          active ? 'bg-[#431067] text-white shadow-sm' : 'text-stone-700 hover:text-[#431067]'
                        }`}
                      >
                        {mode === 'inclusive' ? 'GST Inclusive' : 'GST Exclusive'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Free Shipping Threshold */}
            <div className="pt-4 border-t border-stonewarm/70 space-y-3 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-stone-900 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canWrite}
                  checked={draft.freeThresholdEnabled}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, freeThresholdEnabled: e.target.checked }));
                    setValidationError('');
                  }}
                  className="rounded border-stonewarm text-[#431067]"
                />
                <span>Enable Free Shipping &amp; Packaging above a minimum subtotal</span>
              </label>

              {draft.freeThresholdEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <label className="space-y-1.5">
                    <span className="font-semibold text-stone-700">
                      Minimum Cart Subtotal (₹)
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      disabled={!canWrite}
                      value={thresholdText}
                      onChange={(e) => {
                        const val = e.target.value;
                        setThresholdText(val);
                        setDraft((prev) => ({
                          ...prev,
                          freeThresholdMinSubtotalPaise: parseRupeesToPaise(val),
                        }));
                        setValidationError('');
                      }}
                      placeholder="e.g. 2500"
                      className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="font-semibold text-stone-700">What Gets Waived</span>
                    <select
                      disabled={!canWrite}
                      value={draft.freeThresholdScope}
                      onChange={(e) => {
                        setDraft((prev) => ({
                          ...prev,
                          freeThresholdScope: e.target.value as FreeThresholdScope,
                        }));
                        setValidationError('');
                      }}
                      className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                    >
                      <option value="both">Both Delivery &amp; Packaging</option>
                      <option value="delivery_only">Delivery Only (keep Packaging)</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right column: Section D Live Preview & Test Calculator */}
        <div className="xl:col-span-5 xl:sticky xl:top-24 space-y-6">
          <section className="bg-white border border-stonewarm rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#431067] text-gold-soft flex items-center justify-center shrink-0">
                <i className="fa-solid fa-calculator text-sm" aria-hidden="true" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#B8863B]">
                  Section D
                </p>
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Live Preview &amp; Test Calculator
                </h2>
                <p className="text-xs text-stone-600">
                  Test your draft rules instantly using exact-paisa integer math.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-stone-700">Destination State</span>
                <input
                  type="text"
                  list="shipping-indian-states"
                  value={testState}
                  onChange={(e) => setTestState(e.target.value)}
                  placeholder="Try Tamil Nadu, TN, tamilnadu, or Maharashtra"
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg focus:outline-none focus:ring-2 focus:ring-[#431067]/25 focus:border-[#431067]"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-stone-700">Total Product Weight (kg)</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={testWeightText}
                  onChange={(e) => setTestWeightText(e.target.value)}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-stone-700">Item Count</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={testItemsText}
                  onChange={(e) => setTestItemsText(e.target.value)}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-stone-700">Cart Subtotal (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={testSubtotalText}
                  onChange={(e) => setTestSubtotalText(e.target.value)}
                  className="w-full px-3 py-2 bg-ivory border border-stonewarm rounded-lg tabular-nums"
                />
              </label>
            </div>

            {/* Admin / Internal Breakdown */}
            <div className="rounded-xl border border-stonewarm bg-ivory/70 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-stonewarm/70">
                <span className="font-bold uppercase tracking-[0.12em] text-[10px] text-[#431067]">
                  Admin / Internal Breakdown
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    !liveResult.rulesActive
                      ? 'bg-stone-200 text-stone-700'
                      : liveResult.isPrimaryState
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-purple-50 text-[#431067] border border-[#431067]/20'
                  }`}
                >
                  {!liveResult.rulesActive
                    ? 'Rules Inactive'
                    : liveResult.isPrimaryState
                      ? `Primary (${liveResult.primaryState})`
                      : 'Out-of-State'}
                </span>
              </div>

              <div className="flex justify-between tabular-nums">
                <span className="text-stone-600">Effective Weight (with buffer)</span>
                <span className="font-semibold text-stone-900">
                  {liveResult.effectiveWeightKg.toFixed(3).replace(/\.?0+$/, '') || '0'} kg
                  {liveResult.bufferAppliedKg > 0 && (
                    <span className="text-[11px] font-normal text-stone-500">
                      {' '}
                      (+{liveResult.bufferAppliedKg} kg)
                    </span>
                  )}
                </span>
              </div>

              <div className="flex justify-between tabular-nums">
                <span className="text-stone-600">Billable Weight Slabs</span>
                <span className="font-semibold text-stone-900">
                  {liveResult.slabUnits} {liveResult.slabUnits === 1 ? 'slab' : 'slabs'}
                  {liveResult.usedSlabOverride && (
                    <span className="ml-1.5 text-[10px] font-semibold text-[#B8863B]">
                      (Override)
                    </span>
                  )}
                </span>
              </div>

              <div className="flex justify-between tabular-nums">
                <span className="text-stone-600">Delivery Charge</span>
                <span className="font-semibold text-stone-900">
                  {formatPaiseToInr(liveResult.deliveryChargePaise)}
                </span>
              </div>

              <div className="flex justify-between tabular-nums">
                <span className="text-stone-600">
                  Packaging Charge ({draft.packagingMode.replace(/_/g, ' ')})
                </span>
                <span className="font-semibold text-stone-900">
                  {formatPaiseToInr(liveResult.packagingChargePaise)}
                </span>
              </div>

              {liveResult.freeThresholdApplied && (
                <div className="flex justify-between tabular-nums text-emerald-700 font-medium">
                  <span>Free Threshold Waived</span>
                  <span>-{formatPaiseToInr(liveResult.waivedAmountPaise)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-stonewarm/70 flex justify-between tabular-nums">
                <span className="text-stone-600">Combined Before Tax Mode</span>
                <span className="font-semibold text-stone-900">
                  {formatPaiseToInr(liveResult.combinedShippingAndPackagingPaise)}
                </span>
              </div>

              <div className="flex justify-between tabular-nums">
                <span className="text-stone-600">Taxable Value</span>
                <span className="font-semibold text-stone-900">
                  {formatPaiseToInr(liveResult.taxableValuePaise)}
                </span>
              </div>

              <div className="flex justify-between tabular-nums">
                <span className="text-stone-600">
                  GST ({liveResult.gstRatePercent}% {liveResult.gstPricingMode})
                </span>
                <span className="font-semibold text-stone-900">
                  {formatPaiseToInr(liveResult.gstAmountPaise)}
                </span>
              </div>

              <div className="pt-2 border-t border-stonewarm flex justify-between tabular-nums text-sm font-bold text-[#431067]">
                <span>Total Shipping &amp; Packaging</span>
                <span>{formatPaiseToInr(liveResult.combinedChargePaise)}</span>
              </div>
            </div>

            {/* Customer Checkout Preview */}
            <div className="rounded-xl border border-[#431067]/20 bg-white p-4 space-y-2.5 shadow-xs">
              <p className="font-bold uppercase tracking-[0.12em] text-[10px] text-[#B8863B]">
                Customer Checkout Preview
              </p>
              <div className="space-y-2 text-sm tabular-nums">
                <div className="flex items-center justify-between text-stone-700">
                  <span>Items Subtotal</span>
                  <span className="font-semibold text-stone-900">
                    {formatPaiseToInr(parseRupeesToPaise(testSubtotalText))}
                  </span>
                </div>
                <ShippingPackagingSummaryRow
                  combinedChargePaise={liveResult.combinedChargePaise}
                  destinationState={liveResult.destinationState}
                  gstPricingMode={liveResult.gstPricingMode}
                  freeThresholdApplied={liveResult.freeThresholdApplied}
                />
                <div className="flex items-center justify-between pt-2.5 border-t border-stonewarm text-base font-bold text-stone-900">
                  <span>Total Payable</span>
                  <span className="text-[#431067]">
                    {formatPaiseToInr(liveResult.orderTotalWithShippingPaise)}
                  </span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <datalist id="shipping-indian-states">
        {INDIAN_STATES.map((st) => (
          <option key={st} value={st} />
        ))}
      </datalist>
    </div>
  );
};
