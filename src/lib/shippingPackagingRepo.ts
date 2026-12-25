import {
  DEFAULT_SHIPPING_PACKAGING_RULES,
  calculateShippingAndPackaging,
  validateShippingPackagingRules,
  type ShippingCalculationInput,
  type ShippingCalculationResult,
  type ShippingPackagingRules,
} from './shippingPackaging';
import { adminApiRequest } from '../pages/admin/adminApi';
import type { AdminConsoleRole } from '../pages/admin/adminTypes';

export const SHIPPING_PACKAGING_STORAGE_KEY = 'neydhal_shipping_packaging_rules_v1';

export interface ShippingPackagingRepository {
  getRules(): Promise<ShippingPackagingRules>;
  saveRules(rules: ShippingPackagingRules): Promise<ShippingPackagingRules>;
  calculate(input: ShippingCalculationInput, rulesOverride?: ShippingPackagingRules): Promise<ShippingCalculationResult>;
}

export function readLocalShippingRules(): ShippingPackagingRules {
  try {
    const raw = window.localStorage.getItem(SHIPPING_PACKAGING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHIPPING_PACKAGING_RULES };
    const parsed = JSON.parse(raw) as unknown;
    const validated = validateShippingPackagingRules(parsed);
    if (validated.ok) {
      const updatedAt =
        parsed && typeof parsed === 'object' && typeof (parsed as { updatedAt?: unknown }).updatedAt === 'string'
          ? (parsed as { updatedAt: string }).updatedAt
          : '';
      return { ...validated.rules, updatedAt };
    }
  } catch {
    // ignore corrupted cache
  }
  return { ...DEFAULT_SHIPPING_PACKAGING_RULES };
}

export function writeLocalShippingRules(rules: ShippingPackagingRules): void {
  try {
    window.localStorage.setItem(SHIPPING_PACKAGING_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * LocalStorage adapter (immediate offline/mock persistence for preview or fallback).
 */
export function createLocalStorageShippingRepo(): ShippingPackagingRepository {
  return {
    async getRules() {
      return readLocalShippingRules();
    },
    async saveRules(rules) {
      const validated = validateShippingPackagingRules(rules);
      if (!validated.ok) {
        throw new Error((validated as { ok: false; error: string }).error);
      }
      writeLocalShippingRules(validated.rules);
      return validated.rules;
    },
    async calculate(input, rulesOverride) {
      const rules = rulesOverride || readLocalShippingRules();
      return calculateShippingAndPackaging(rules, input);
    },
  };
}

/**
 * Production API adapter backed by PostgreSQL (`GET/PUT /api/admin/shipping-packaging`
 * and `POST /api/shipping/calculate`), caching locally for optimistic previews.
 */
export function createApiShippingRepo(
  roleHint?: AdminConsoleRole,
  onUnauthorized?: () => void
): ShippingPackagingRepository {
  return {
    async getRules() {
      const res = await adminApiRequest<{ rules?: ShippingPackagingRules }>(
        '/api/admin/shipping-packaging',
        { roleHint, onUnauthorized }
      );
      if (res?.rules) {
        writeLocalShippingRules(res.rules);
        return res.rules;
      }
      return readLocalShippingRules();
    },
    async saveRules(rules) {
      const validated = validateShippingPackagingRules(rules);
      if (!validated.ok) {
        throw new Error((validated as { ok: false; error: string }).error);
      }
      const res = await adminApiRequest<{ rules?: ShippingPackagingRules }>(
        '/api/admin/shipping-packaging',
        {
          method: 'PUT',
          body: { rules: validated.rules },
          roleHint,
          onUnauthorized,
        }
      );
      const saved = res?.rules || validated.rules;
      writeLocalShippingRules(saved);
      return saved;
    },
    async calculate(input, rulesOverride) {
      if (rulesOverride) {
        return calculateShippingAndPackaging(rulesOverride, input);
      }
      const res = await fetch('/api/shipping/calculate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        return calculateShippingAndPackaging(readLocalShippingRules(), input);
      }
      const data = (await res.json().catch(() => null)) as {
        result?: ShippingCalculationResult;
      } | null;
      return data?.result || calculateShippingAndPackaging(readLocalShippingRules(), input);
    },
  };
}
