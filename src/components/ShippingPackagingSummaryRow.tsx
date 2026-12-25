import React from 'react';
import { formatPaiseToInr, type GstPricingMode } from '../lib/shippingPackaging';

export interface ShippingPackagingSummaryRowProps {
  /** Exact cumulative Shipping + Packaging charge in integer paise (includes GST when payable). */
  combinedChargePaise: number;
  /** Optional destination state label shown subtly alongside the row (e.g. "Tamil Nadu"). */
  destinationState?: string;
  /** Prefix with "Est." when destination state has not been chosen yet. */
  isEstimate?: boolean;
  /** Optional GST mode note. Defaults to inclusive wording when omitted. */
  gstPricingMode?: GstPricingMode;
  /** Indicates the free shipping threshold waived the charge. */
  freeThresholdApplied?: boolean;
  /** Optional extra classes on the outer row container. */
  className?: string;
}

/**
 * Customer-facing checkout / cart summary row.
 * Always renders Delivery + Packaging as ONE cumulative line item labeled "Shipping & Packaging".
 */
export const ShippingPackagingSummaryRow: React.FC<ShippingPackagingSummaryRowProps> = ({
  combinedChargePaise,
  destinationState,
  isEstimate = false,
  gstPricingMode = 'inclusive',
  freeThresholdApplied = false,
  className = '',
}) => {
  const safePaise = Number.isFinite(combinedChargePaise)
    ? Math.max(0, Math.round(combinedChargePaise))
    : 0;

  const stateSuffix = destinationState ? ` (${destinationState})` : '';
  const prefix = isEstimate ? 'Est. ' : '';
  const taxNote = gstPricingMode === 'exclusive' ? 'GST applied' : 'Incl. GST';

  return (
    <div
      className={`flex items-center justify-between gap-3 text-sm text-stone-700 tabular-nums ${className}`.trim()}
    >
      <div className="min-w-0">
        <span>
          {prefix}Shipping &amp; Packaging{stateSuffix}
        </span>{' '}
        <span className="text-[11px] font-normal text-stone-500">
          {safePaise === 0 && freeThresholdApplied
            ? '· Free threshold applied'
            : `· ${taxNote}`}
        </span>
      </div>
      <span
        className={`font-semibold shrink-0 ${
          safePaise === 0 ? 'text-emerald-700' : 'text-stone-900'
        }`}
      >
        {safePaise > 0 ? formatPaiseToInr(safePaise) : 'Free (₹0)'}
      </span>
    </div>
  );
};
