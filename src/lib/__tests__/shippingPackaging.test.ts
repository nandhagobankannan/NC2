import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_SHIPPING_PACKAGING_RULES,
  calculateShippingAndPackaging,
  formatPaiseToInr,
  normalizeStateName,
  validateShippingPackagingRules,
  type ShippingPackagingRules,
} from '../shippingPackaging';

describe('normalizeStateName', () => {
  it('maps Tamil Nadu aliases cleanly', () => {
    assert.equal(normalizeStateName('TN'), 'tamil nadu');
    assert.equal(normalizeStateName('tamilnadu'), 'tamil nadu');
    assert.equal(normalizeStateName('  Tamil Nadu  '), 'tamil nadu');
    assert.equal(normalizeStateName('Tamil-Nadu'), 'tamil nadu');
  });

  it('normalizes other Indian states & abbreviations', () => {
    assert.equal(normalizeStateName('KA'), 'karnataka');
    assert.equal(normalizeStateName('  Maharashtra '), 'maharashtra');
    assert.equal(normalizeStateName('pondicherry'), 'puducherry');
  });
});

describe('calculateShippingAndPackaging — boundary weights (Tamil Nadu vs out-of-state)', () => {
  const baseRules: ShippingPackagingRules = {
    ...DEFAULT_SHIPPING_PACKAGING_RULES,
    gstPricingMode: 'inclusive',
    gstRatePercent: 5,
  };

  it('handles 0 kg weight with 0 items', () => {
    const res = calculateShippingAndPackaging(baseRules, {
      destinationState: 'Tamil Nadu',
      totalWeightKg: 0,
      cartSubtotalPaise: 0,
      totalItemsCount: 0,
    });
    assert.equal(res.slabUnits, 0);
    assert.equal(res.deliveryChargePaise, 0);
    assert.equal(res.packagingChargePaise, 0);
    assert.equal(res.combinedChargePaise, 0);
    assert.equal(res.gstAmountPaise, 0);
  });

  const weightCases: Array<{ w: number; slabs: number; tnDelivery: number; outDelivery: number }> = [
    { w: 0.5, slabs: 1, tnDelivery: 4000, outDelivery: 6000 },
    { w: 1.0, slabs: 1, tnDelivery: 4000, outDelivery: 6000 },
    { w: 1.01, slabs: 2, tnDelivery: 8000, outDelivery: 12000 },
    { w: 2.0, slabs: 2, tnDelivery: 8000, outDelivery: 12000 },
    { w: 2.5, slabs: 3, tnDelivery: 12000, outDelivery: 18000 },
  ];

  for (const tc of weightCases) {
    it(`computes exact ceiling slabs for ${tc.w} kg`, () => {
      const tn = calculateShippingAndPackaging(baseRules, {
        destinationState: 'TN',
        totalWeightKg: tc.w,
        cartSubtotalPaise: 250000,
        totalItemsCount: 1,
      });
      assert.equal(tn.isPrimaryState, true);
      assert.equal(tn.slabUnits, tc.slabs);
      assert.equal(tn.deliveryChargePaise, tc.tnDelivery);
      assert.equal(tn.packagingChargePaise, 1500);
      assert.equal(tn.combinedShippingAndPackagingPaise, tc.tnDelivery + 1500);
      assert.equal(tn.combinedChargePaise, tc.tnDelivery + 1500);

      const mh = calculateShippingAndPackaging(baseRules, {
        destinationState: 'Maharashtra',
        totalWeightKg: tc.w,
        cartSubtotalPaise: 250000,
        totalItemsCount: 1,
      });
      assert.equal(mh.isPrimaryState, false);
      assert.equal(mh.slabUnits, tc.slabs);
      assert.equal(mh.deliveryChargePaise, tc.outDelivery);
      assert.equal(mh.combinedShippingAndPackagingPaise, tc.outDelivery + 1500);
    });
  }
});

describe('calculateShippingAndPackaging — packaging modes & weight buffer', () => {
  it('supports flat_per_order, per_slab, and per_item packaging modes', () => {
    const common = {
      destinationState: 'tamilnadu',
      totalWeightKg: 2.2, // 3 slabs
      cartSubtotalPaise: 300000,
      totalItemsCount: 4,
    };

    const flat = calculateShippingAndPackaging(
      { ...DEFAULT_SHIPPING_PACKAGING_RULES, packagingMode: 'flat_per_order', packagingAmountPaise: 1500 },
      common
    );
    assert.equal(flat.packagingChargePaise, 1500);

    const perSlab = calculateShippingAndPackaging(
      { ...DEFAULT_SHIPPING_PACKAGING_RULES, packagingMode: 'per_slab', packagingAmountPaise: 1000 },
      common
    );
    assert.equal(perSlab.slabUnits, 3);
    assert.equal(perSlab.packagingChargePaise, 3000);

    const perItem = calculateShippingAndPackaging(
      { ...DEFAULT_SHIPPING_PACKAGING_RULES, packagingMode: 'per_item', packagingAmountPaise: 500 },
      common
    );
    assert.equal(perItem.packagingChargePaise, 2000);
  });

  it('applies optional packagingWeightBufferKg before ceiling slab calculation', () => {
    const res = calculateShippingAndPackaging(
      {
        ...DEFAULT_SHIPPING_PACKAGING_RULES,
        packagingWeightBufferEnabled: true,
        packagingWeightBufferKg: 0.05,
      },
      {
        destinationState: 'Tamil Nadu',
        totalWeightKg: 0.98, // + 0.05 = 1.03 kg -> 2 slabs
        cartSubtotalPaise: 150000,
        totalItemsCount: 1,
      }
    );
    assert.equal(res.bufferAppliedKg, 0.05);
    assert.equal(res.effectiveWeightKg, 1.03);
    assert.equal(res.slabUnits, 2);
    assert.equal(res.deliveryChargePaise, 8000);
  });

  it('uses per-slab overrides when present and falls back to per-step rate above overrides', () => {
    const rules: ShippingPackagingRules = {
      ...DEFAULT_SHIPPING_PACKAGING_RULES,
      slabOverrides: [
        { slabIndex: 1, insideStatePricePaise: 3500, outsideStatePricePaise: 5500 },
        { slabIndex: 2, insideStatePricePaise: 6500, outsideStatePricePaise: 10500 },
      ],
    };

    const s1 = calculateShippingAndPackaging(rules, {
      destinationState: 'TN',
      totalWeightKg: 0.8,
      cartSubtotalPaise: 100000,
      totalItemsCount: 1,
    });
    assert.equal(s1.usedSlabOverride, true);
    assert.equal(s1.deliveryChargePaise, 3500);

    const s3 = calculateShippingAndPackaging(rules, {
      destinationState: 'TN',
      totalWeightKg: 2.5, // slab 3 -> no override -> 3 * ₹40 = ₹120
      cartSubtotalPaise: 100000,
      totalItemsCount: 2,
    });
    assert.equal(s3.usedSlabOverride, false);
    assert.equal(s3.deliveryChargePaise, 12000);
  });
});

describe('calculateShippingAndPackaging — GST inclusive vs exclusive & free threshold', () => {
  it('computes GST exclusive once on cumulative Delivery + Packaging', () => {
    const res = calculateShippingAndPackaging(
      {
        ...DEFAULT_SHIPPING_PACKAGING_RULES,
        gstPricingMode: 'exclusive',
        gstRatePercent: 18,
      },
      {
        destinationState: 'Tamil Nadu',
        totalWeightKg: 1.0, // delivery ₹40 + packaging ₹15 = ₹55 (5500 paise)
        cartSubtotalPaise: 100000,
        totalItemsCount: 1,
      }
    );
    assert.equal(res.combinedShippingAndPackagingPaise, 5500);
    assert.equal(res.taxableValuePaise, 5500);
    assert.equal(res.gstAmountPaise, 990); // 18% of 5500 = 990 paise
    assert.equal(res.combinedChargePaise, 6490);
    assert.equal(res.orderTotalWithShippingPaise, 106490);
  });

  it('computes GST inclusive once on cumulative Delivery + Packaging', () => {
    const res = calculateShippingAndPackaging(
      {
        ...DEFAULT_SHIPPING_PACKAGING_RULES,
        gstPricingMode: 'inclusive',
        gstRatePercent: 5,
      },
      {
        destinationState: 'Karnataka',
        totalWeightKg: 1.0, // delivery ₹60 + packaging ₹15 = ₹75 (7500 paise)
        cartSubtotalPaise: 200000,
        totalItemsCount: 1,
      }
    );
    assert.equal(res.combinedShippingAndPackagingPaise, 7500);
    assert.equal(res.combinedChargePaise, 7500);
    assert.equal(res.taxableValuePaise + res.gstAmountPaise, 7500);
    assert.equal(res.taxableValuePaise, Math.round((7500 * 10000) / 10500));
    assert.equal(res.gstAmountPaise, 7500 - res.taxableValuePaise);
    assert.equal(res.orderTotalWithShippingPaise, 207500);
  });

  it('waives delivery only or both when free threshold is met', () => {
    const both = calculateShippingAndPackaging(
      {
        ...DEFAULT_SHIPPING_PACKAGING_RULES,
        freeThresholdEnabled: true,
        freeThresholdMinSubtotalPaise: 500000,
        freeThresholdScope: 'both',
      },
      {
        destinationState: 'Kerala',
        totalWeightKg: 1.2,
        cartSubtotalPaise: 500000,
        totalItemsCount: 2,
      }
    );
    assert.equal(both.freeThresholdApplied, true);
    assert.equal(both.combinedChargePaise, 0);

    const deliveryOnly = calculateShippingAndPackaging(
      {
        ...DEFAULT_SHIPPING_PACKAGING_RULES,
        freeThresholdEnabled: true,
        freeThresholdMinSubtotalPaise: 500000,
        freeThresholdScope: 'delivery_only',
      },
      {
        destinationState: 'Kerala',
        totalWeightKg: 1.2,
        cartSubtotalPaise: 500000,
        totalItemsCount: 2,
      }
    );
    assert.equal(deliveryOnly.freeThresholdApplied, true);
    assert.equal(deliveryOnly.deliveryChargePaise, 0);
    assert.equal(deliveryOnly.packagingChargePaise, 1500);
    assert.equal(deliveryOnly.combinedChargePaise, 1500);
  });

  it('formats paise accurately and validates rules', () => {
    assert.equal(formatPaiseToInr(5500), '₹55');
    assert.equal(formatPaiseToInr(6490), '₹64.90');
    assert.equal(validateShippingPackagingRules({ stepWeightKg: 0 }).ok, false);
    assert.equal(validateShippingPackagingRules({ gstRatePercent: 120 }).ok, false);
    assert.equal(validateShippingPackagingRules(DEFAULT_SHIPPING_PACKAGING_RULES).ok, true);
  });
});
