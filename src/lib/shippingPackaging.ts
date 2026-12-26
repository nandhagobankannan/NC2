export type PackagingMode = 'flat_per_order' | 'per_slab' | 'per_item';
export type GstPricingMode = 'inclusive' | 'exclusive';
export type FreeThresholdScope = 'delivery_only' | 'both';

export interface ShippingSlabOverride {
  slabIndex: number;
  insideStatePricePaise: number;
  outsideStatePricePaise: number;
}

export interface ShippingPackagingRules {
  id: string;
  isActive: boolean;
  primaryState: string;
  stepWeightKg: number;
  insideStateRatePaise: number;
  outsideStateRatePaise: number;
  slabOverrides: ShippingSlabOverride[];
  packagingEnabled: boolean;
  packagingMode: PackagingMode;
  packagingAmountPaise: number;
  packagingWeightBufferEnabled: boolean;
  packagingWeightBufferKg: number;
  gstRatePercent: number;
  gstPricingMode: GstPricingMode;
  freeThresholdEnabled: boolean;
  freeThresholdMinSubtotalPaise: number;
  freeThresholdScope: FreeThresholdScope;
  updatedAt: string;
}

export interface ShippingCalculationInput {
  destinationState: string;
  totalWeightKg: number;
  cartSubtotalPaise: number;
  totalItemsCount?: number;
}

export interface ShippingCalculationResult {
  rulesActive: boolean;
  primaryState: string;
  normalizedPrimaryState: string;
  destinationState: string;
  normalizedDestinationState: string;
  isPrimaryState: boolean;
  rawWeightKg: number;
  bufferAppliedKg: number;
  effectiveWeightKg: number;
  stepWeightKg: number;
  slabUnits: number;
  usedSlabOverride: boolean;
  deliveryChargePaise: number;
  packagingChargePaise: number;
  packagingMode: PackagingMode;
  freeThresholdApplied: boolean;
  freeThresholdScope: FreeThresholdScope;
  waivedAmountPaise: number;
  /** deliveryChargePaise + packagingChargePaise before exclusive GST addition */
  combinedShippingAndPackagingPaise: number;
  gstRatePercent: number;
  gstPricingMode: GstPricingMode;
  taxableValuePaise: number;
  gstAmountPaise: number;
  /** Cumulative user-facing total in paise (includes GST) */
  combinedChargePaise: number;
  /** Cart subtotal + combined shipping & packaging payable */
  orderTotalWithShippingPaise: number;
}

export const DEFAULT_SHIPPING_PACKAGING_RULES: ShippingPackagingRules = {
  id: 'default',
  isActive: true,
  primaryState: 'Tamil Nadu',
  stepWeightKg: 1,
  insideStateRatePaise: 4000, // ₹40
  outsideStateRatePaise: 6000, // ₹60
  slabOverrides: [],
  packagingEnabled: true,
  packagingMode: 'flat_per_order',
  packagingAmountPaise: 1500, // ₹15
  packagingWeightBufferEnabled: false,
  packagingWeightBufferKg: 0.05,
  gstRatePercent: 5,
  gstPricingMode: 'inclusive',
  freeThresholdEnabled: false,
  freeThresholdMinSubtotalPaise: 0,
  freeThresholdScope: 'both',
  updatedAt: '',
};

const STATE_ALIASES: Record<string, string> = {
  tn: 'tamil nadu',
  tamilnadu: 'tamil nadu',
  'tamil nadu': 'tamil nadu',
  'tamil-nadu': 'tamil nadu',
  kl: 'kerala',
  kerala: 'kerala',
  ka: 'karnataka',
  karnataka: 'karnataka',
  ap: 'andhra pradesh',
  andhrapradesh: 'andhra pradesh',
  ts: 'telangana',
  tg: 'telangana',
  telangana: 'telangana',
  mh: 'maharashtra',
  maharashtra: 'maharashtra',
  dl: 'delhi',
  'new delhi': 'delhi',
  delhi: 'delhi',
  gj: 'gujarat',
  gujarat: 'gujarat',
  rj: 'rajasthan',
  rajasthan: 'rajasthan',
  up: 'uttar pradesh',
  uttarpradesh: 'uttar pradesh',
  mp: 'madhya pradesh',
  madhyapradesh: 'madhya pradesh',
  wb: 'west bengal',
  westbengal: 'west bengal',
  br: 'bihar',
  bihar: 'bihar',
  od: 'odisha',
  or: 'odisha',
  orissa: 'odisha',
  odisha: 'odisha',
  pb: 'punjab',
  punjab: 'punjab',
  hr: 'haryana',
  haryana: 'haryana',
  ga: 'goa',
  goa: 'goa',
  as: 'assam',
  assam: 'assam',
  jh: 'jharkhand',
  jharkhand: 'jharkhand',
  cg: 'chhattisgarh',
  ct: 'chhattisgarh',
  chhattisgarh: 'chhattisgarh',
  uk: 'uttarakhand',
  ut: 'uttarakhand',
  uttarakhand: 'uttarakhand',
  hp: 'himachal pradesh',
  himachalpradesh: 'himachal pradesh',
  jk: 'jammu and kashmir',
  'jammu & kashmir': 'jammu and kashmir',
  'jammu and kashmir': 'jammu and kashmir',
  la: 'ladakh',
  ladakh: 'ladakh',
  py: 'puducherry',
  pondicherry: 'puducherry',
  puducherry: 'puducherry',
  ch: 'chandigarh',
  chandigarh: 'chandigarh',
  sk: 'sikkim',
  sikkim: 'sikkim',
  tr: 'tripura',
  tripura: 'tripura',
  mn: 'manipur',
  manipur: 'manipur',
  ml: 'meghalaya',
  meghalaya: 'meghalaya',
  mz: 'mizoram',
  mizoram: 'mizoram',
  nl: 'nagaland',
  nagaland: 'nagaland',
  ar: 'arunachal pradesh',
  arunachalpradesh: 'arunachal pradesh',
};

export function normalizeStateName(raw: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';
  if (STATE_ALIASES[cleaned]) return STATE_ALIASES[cleaned];
  const compact = cleaned.replace(/[\s._-]+/g, '');
  if (STATE_ALIASES[compact]) return STATE_ALIASES[compact];
  return cleaned;
}

export function formatPaiseToInr(paise: number): string {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const hasRemainder = abs % 100 !== 0;
  const rupees = abs / 100;
  const formatted = rupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasRemainder ? 2 : 0,
    maximumFractionDigits: hasRemainder ? 2 : 0,
  });
  return `${sign}₹${formatted}`;
}

export function paiseToRupeeNumber(paise: number): number {
  const safe = Number.isFinite(paise) ? Math.round(paise) : 0;
  return Number((safe / 100).toFixed(2));
}

export function parseRupeesToPaise(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

/**
 * Returns GST-inclusive delivery and packaging amounts in rupees from a
 * ShippingCalculationResult so downstream GST-inclusive invoice/checkout math
 * matches `combinedChargePaise` to the exact paisa even in `exclusive` mode.
 */
export function toInclusiveRupeeSplit(result: ShippingCalculationResult): {
  deliveryCharge: number;
  packagingCharge: number;
  combinedCharge: number;
} {
  const baseTotal = result.combinedShippingAndPackagingPaise;
  const inclusiveTotal = result.combinedChargePaise;
  if (baseTotal <= 0 || inclusiveTotal <= 0) {
    return { deliveryCharge: 0, packagingCharge: 0, combinedCharge: 0 };
  }
  if (result.gstPricingMode !== 'exclusive' || inclusiveTotal === baseTotal) {
    return {
      deliveryCharge: paiseToRupeeNumber(result.deliveryChargePaise),
      packagingCharge: paiseToRupeeNumber(result.packagingChargePaise),
      combinedCharge: paiseToRupeeNumber(inclusiveTotal),
    };
  }
  const deliveryInclusivePaise = Math.round((result.deliveryChargePaise * inclusiveTotal) / baseTotal);
  const packagingInclusivePaise = inclusiveTotal - deliveryInclusivePaise;
  return {
    deliveryCharge: paiseToRupeeNumber(deliveryInclusivePaise),
    packagingCharge: paiseToRupeeNumber(packagingInclusivePaise),
    combinedCharge: paiseToRupeeNumber(inclusiveTotal),
  };
}

/**
 * Exact-paisa Shipping & Packaging calculation engine.
 * All monetary amounts are strictly integer paise.
 */
export function calculateShippingAndPackaging(
  rulesInput: Partial<ShippingPackagingRules> | null | undefined,
  input: ShippingCalculationInput
): ShippingCalculationResult {
  const rules: ShippingPackagingRules = {
    ...DEFAULT_SHIPPING_PACKAGING_RULES,
    ...(rulesInput || {}),
    slabOverrides: Array.isArray(rulesInput?.slabOverrides)
      ? rulesInput.slabOverrides
      : DEFAULT_SHIPPING_PACKAGING_RULES.slabOverrides,
  };

  const primaryState = rules.primaryState.trim() || 'Tamil Nadu';
  const normalizedPrimaryState = normalizeStateName(primaryState) || 'tamil nadu';
  const rawDest = String(input.destinationState ?? '').trim();
  const normalizedDestinationState = normalizeStateName(rawDest);
  const isPrimaryState =
    normalizedDestinationState !== ''
      ? normalizedDestinationState === normalizedPrimaryState
      : true;

  const rawWeightKg =
    Number.isFinite(input.totalWeightKg) && input.totalWeightKg > 0
      ? Number(input.totalWeightKg)
      : 0;
  const cartSubtotalPaise =
    Number.isFinite(input.cartSubtotalPaise) && input.cartSubtotalPaise > 0
      ? Math.round(input.cartSubtotalPaise)
      : 0;
  const totalItemsCount =
    Number.isFinite(input.totalItemsCount) && (input.totalItemsCount as number) > 0
      ? Math.floor(input.totalItemsCount as number)
      : 0;

  const stepWeightKg =
    Number.isFinite(rules.stepWeightKg) && rules.stepWeightKg > 0
      ? Number(rules.stepWeightKg)
      : 1;
  const gstRatePercent =
    Number.isFinite(rules.gstRatePercent) && rules.gstRatePercent >= 0
      ? Math.min(100, Number(rules.gstRatePercent))
      : 0;

  if (!rules.isActive) {
    return {
      rulesActive: false,
      primaryState,
      normalizedPrimaryState,
      destinationState: rawDest || primaryState,
      normalizedDestinationState: normalizedDestinationState || normalizedPrimaryState,
      isPrimaryState,
      rawWeightKg,
      bufferAppliedKg: 0,
      effectiveWeightKg: rawWeightKg,
      stepWeightKg,
      slabUnits: 0,
      usedSlabOverride: false,
      deliveryChargePaise: 0,
      packagingChargePaise: 0,
      packagingMode: rules.packagingMode,
      freeThresholdApplied: false,
      freeThresholdScope: rules.freeThresholdScope,
      waivedAmountPaise: 0,
      combinedShippingAndPackagingPaise: 0,
      gstRatePercent,
      gstPricingMode: rules.gstPricingMode,
      taxableValuePaise: 0,
      gstAmountPaise: 0,
      combinedChargePaise: 0,
      orderTotalWithShippingPaise: cartSubtotalPaise,
    };
  }

  // Convert weights to integer milligrams to eliminate floating-point drift (e.g., 1.0 + 0.01)
  const rawMg = Math.round(rawWeightKg * 1_000_000);
  const bufferMg =
    rules.packagingWeightBufferEnabled &&
    Number.isFinite(rules.packagingWeightBufferKg) &&
    rules.packagingWeightBufferKg > 0 &&
    (rawMg > 0 || totalItemsCount > 0)
      ? Math.round(rules.packagingWeightBufferKg * 1_000_000)
      : 0;
  const effectiveMg = rawMg + bufferMg;
  const stepMg = Math.max(1, Math.round(stepWeightKg * 1_000_000));
  const bufferAppliedKg = bufferMg / 1_000_000;
  const effectiveWeightKg = effectiveMg / 1_000_000;

  const slabUnits = effectiveMg > 0 ? Math.ceil(effectiveMg / stepMg) : 0;

  // Delivery charge via ceiling slab + optional exact slab override
  let rawDeliveryPaise = 0;
  let usedSlabOverride = false;
  if (slabUnits > 0) {
    const override = rules.slabOverrides.find((o) => Math.floor(o.slabIndex) === slabUnits);
    if (override) {
      usedSlabOverride = true;
      rawDeliveryPaise = Math.max(
        0,
        Math.round(isPrimaryState ? override.insideStatePricePaise : override.outsideStatePricePaise)
      );
    } else {
      const ratePerStep = Math.max(
        0,
        Math.round(isPrimaryState ? rules.insideStateRatePaise : rules.outsideStateRatePaise)
      );
      rawDeliveryPaise = slabUnits * ratePerStep;
    }
  }

  // Packaging charge
  let rawPackagingPaise = 0;
  const hasOrderContent = rawMg > 0 || totalItemsCount > 0;
  if (rules.packagingEnabled && hasOrderContent) {
    const amtPaise = Math.max(0, Math.round(rules.packagingAmountPaise));
    if (rules.packagingMode === 'per_slab') {
      rawPackagingPaise = slabUnits * amtPaise;
    } else if (rules.packagingMode === 'per_item') {
      const items = totalItemsCount > 0 ? totalItemsCount : 0;
      rawPackagingPaise = items * amtPaise;
    } else {
      // flat_per_order
      rawPackagingPaise = amtPaise;
    }
  }

  // Free Shipping & Packaging threshold check
  let deliveryChargePaise = rawDeliveryPaise;
  let packagingChargePaise = rawPackagingPaise;
  let freeThresholdApplied = false;
  let waivedAmountPaise = 0;

  const minSubtotalPaise = Math.max(0, Math.round(rules.freeThresholdMinSubtotalPaise));
  if (
    rules.freeThresholdEnabled &&
    minSubtotalPaise > 0 &&
    cartSubtotalPaise >= minSubtotalPaise &&
    (rawDeliveryPaise > 0 || rawPackagingPaise > 0)
  ) {
    freeThresholdApplied = true;
    if (rules.freeThresholdScope === 'delivery_only') {
      waivedAmountPaise = rawDeliveryPaise;
      deliveryChargePaise = 0;
    } else {
      waivedAmountPaise = rawDeliveryPaise + rawPackagingPaise;
      deliveryChargePaise = 0;
      packagingChargePaise = 0;
    }
  }

  // Combine BEFORE computing GST once
  const combinedShippingAndPackagingPaise = deliveryChargePaise + packagingChargePaise;

  let taxableValuePaise = 0;
  let gstAmountPaise = 0;
  let combinedChargePaise = 0;

  if (combinedShippingAndPackagingPaise > 0) {
    const rateBasisPoints = Math.round(gstRatePercent * 100); // e.g., 5% -> 500, 18% -> 1800
    if (rules.gstPricingMode === 'exclusive') {
      taxableValuePaise = combinedShippingAndPackagingPaise;
      gstAmountPaise = Math.round((combinedShippingAndPackagingPaise * rateBasisPoints) / 10000);
      combinedChargePaise = taxableValuePaise + gstAmountPaise;
    } else {
      // inclusive
      taxableValuePaise = Math.round(
        (combinedShippingAndPackagingPaise * 10000) / (10000 + rateBasisPoints)
      );
      gstAmountPaise = combinedShippingAndPackagingPaise - taxableValuePaise;
      combinedChargePaise = combinedShippingAndPackagingPaise;
    }
  }

  return {
    rulesActive: true,
    primaryState,
    normalizedPrimaryState,
    destinationState: rawDest || primaryState,
    normalizedDestinationState: normalizedDestinationState || normalizedPrimaryState,
    isPrimaryState,
    rawWeightKg,
    bufferAppliedKg,
    effectiveWeightKg,
    stepWeightKg,
    slabUnits,
    usedSlabOverride,
    deliveryChargePaise,
    packagingChargePaise,
    packagingMode: rules.packagingMode,
    freeThresholdApplied,
    freeThresholdScope: rules.freeThresholdScope,
    waivedAmountPaise,
    combinedShippingAndPackagingPaise,
    gstRatePercent,
    gstPricingMode: rules.gstPricingMode,
    taxableValuePaise,
    gstAmountPaise,
    combinedChargePaise,
    orderTotalWithShippingPaise: cartSubtotalPaise + combinedChargePaise,
  };
}

export function validateShippingPackagingRules(
  raw: unknown
): { ok: true; rules: ShippingPackagingRules } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Shipping & Packaging rules payload must be an object.' };
  }
  const obj = raw as Record<string, unknown>;

  const primaryState = String(obj.primaryState ?? DEFAULT_SHIPPING_PACKAGING_RULES.primaryState).trim();
  if (!primaryState || primaryState.length < 2 || primaryState.length > 80) {
    return { ok: false, error: 'Primary / Home state name must be between 2 and 80 characters.' };
  }

  const stepWeightKg = Number(obj.stepWeightKg ?? DEFAULT_SHIPPING_PACKAGING_RULES.stepWeightKg);
  if (!Number.isFinite(stepWeightKg) || stepWeightKg <= 0 || stepWeightKg > 100) {
    return { ok: false, error: 'Step weight must be greater than 0 kg and at most 100 kg.' };
  }

  const insideStateRatePaise = Math.round(
    Number(obj.insideStateRatePaise ?? DEFAULT_SHIPPING_PACKAGING_RULES.insideStateRatePaise)
  );
  const outsideStateRatePaise = Math.round(
    Number(obj.outsideStateRatePaise ?? DEFAULT_SHIPPING_PACKAGING_RULES.outsideStateRatePaise)
  );
  if (!Number.isFinite(insideStateRatePaise) || insideStateRatePaise < 0 || insideStateRatePaise > 10_000_000) {
    return { ok: false, error: 'Inside-state rate must be ₹0 or greater.' };
  }
  if (!Number.isFinite(outsideStateRatePaise) || outsideStateRatePaise < 0 || outsideStateRatePaise > 10_000_000) {
    return { ok: false, error: 'Outside-state rate must be ₹0 or greater.' };
  }

  const rawOverrides = Array.isArray(obj.slabOverrides) ? obj.slabOverrides : [];
  const seenSlabs = new Set<number>();
  const slabOverrides: ShippingSlabOverride[] = [];
  for (const entry of rawOverrides) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const slabIndex = Math.floor(Number(rec.slabIndex));
    const inside = Math.round(Number(rec.insideStatePricePaise));
    const outside = Math.round(Number(rec.outsideStatePricePaise));
    if (!Number.isInteger(slabIndex) || slabIndex < 1 || slabIndex > 100) {
      return { ok: false, error: 'Slab override index must be a whole number between 1 and 100.' };
    }
    if (seenSlabs.has(slabIndex)) {
      return { ok: false, error: `Duplicate slab override for slab #${slabIndex}.` };
    }
    if (!Number.isFinite(inside) || inside < 0 || !Number.isFinite(outside) || outside < 0) {
      return { ok: false, error: `Slab #${slabIndex} prices must be ₹0 or greater.` };
    }
    seenSlabs.add(slabIndex);
    slabOverrides.push({
      slabIndex,
      insideStatePricePaise: inside,
      outsideStatePricePaise: outside,
    });
  }
  slabOverrides.sort((a, b) => a.slabIndex - b.slabIndex);

  const packagingModeRaw = String(obj.packagingMode ?? DEFAULT_SHIPPING_PACKAGING_RULES.packagingMode);
  const packagingMode: PackagingMode =
    packagingModeRaw === 'per_slab' || packagingModeRaw === 'per_item'
      ? packagingModeRaw
      : 'flat_per_order';

  const packagingAmountPaise = Math.round(
    Number(obj.packagingAmountPaise ?? DEFAULT_SHIPPING_PACKAGING_RULES.packagingAmountPaise)
  );
  if (!Number.isFinite(packagingAmountPaise) || packagingAmountPaise < 0 || packagingAmountPaise > 10_000_000) {
    return { ok: false, error: 'Packaging charge amount must be ₹0 or greater.' };
  }

  const packagingWeightBufferKg = Number(
    obj.packagingWeightBufferKg ?? DEFAULT_SHIPPING_PACKAGING_RULES.packagingWeightBufferKg
  );
  if (!Number.isFinite(packagingWeightBufferKg) || packagingWeightBufferKg < 0 || packagingWeightBufferKg > 20) {
    return { ok: false, error: 'Packaging weight buffer must be between 0 kg and 20 kg.' };
  }

  const gstRatePercent = Number(obj.gstRatePercent ?? DEFAULT_SHIPPING_PACKAGING_RULES.gstRatePercent);
  if (!Number.isFinite(gstRatePercent) || gstRatePercent < 0 || gstRatePercent > 100) {
    return { ok: false, error: 'Shared GST rate must be between 0% and 100%.' };
  }

  const gstPricingMode: GstPricingMode =
    obj.gstPricingMode === 'exclusive' ? 'exclusive' : 'inclusive';

  const freeThresholdMinSubtotalPaise = Math.round(
    Number(
      obj.freeThresholdMinSubtotalPaise ??
        DEFAULT_SHIPPING_PACKAGING_RULES.freeThresholdMinSubtotalPaise
    )
  );
  if (!Number.isFinite(freeThresholdMinSubtotalPaise) || freeThresholdMinSubtotalPaise < 0) {
    return { ok: false, error: 'Free shipping threshold must be ₹0 or greater.' };
  }

  const freeThresholdScope: FreeThresholdScope =
    obj.freeThresholdScope === 'delivery_only' ? 'delivery_only' : 'both';

  return {
    ok: true,
    rules: {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : 'default',
      isActive: obj.isActive !== false,
      primaryState,
      stepWeightKg: Number(stepWeightKg.toFixed(3)),
      insideStateRatePaise,
      outsideStateRatePaise,
      slabOverrides,
      packagingEnabled: obj.packagingEnabled !== false,
      packagingMode,
      packagingAmountPaise,
      packagingWeightBufferEnabled: Boolean(obj.packagingWeightBufferEnabled),
      packagingWeightBufferKg: Number(packagingWeightBufferKg.toFixed(3)),
      gstRatePercent: Number(gstRatePercent.toFixed(2)),
      gstPricingMode,
      freeThresholdEnabled: Boolean(obj.freeThresholdEnabled),
      freeThresholdMinSubtotalPaise,
      freeThresholdScope,
      updatedAt: new Date().toISOString(),
    },
  };
}
