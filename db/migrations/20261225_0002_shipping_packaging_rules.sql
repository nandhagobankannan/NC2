-- Neydhal Clothing — Shipping & Packaging Rules (PostgreSQL 18)
-- Stores exact-paisa courier delivery slabs, packaging charge rules, GST mode, and free-shipping thresholds.

CREATE TABLE IF NOT EXISTS public.shipping_packaging_rules (
  id TEXT PRIMARY KEY DEFAULT 'default',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  primary_state TEXT NOT NULL DEFAULT 'Tamil Nadu',
  step_weight_kg NUMERIC(10, 3) NOT NULL DEFAULT 1.000 CHECK (step_weight_kg > 0),
  inside_state_rate_paise INTEGER NOT NULL DEFAULT 4000 CHECK (inside_state_rate_paise >= 0),
  outside_state_rate_paise INTEGER NOT NULL DEFAULT 6000 CHECK (outside_state_rate_paise >= 0),
  packaging_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  packaging_mode TEXT NOT NULL DEFAULT 'flat_per_order'
    CHECK (packaging_mode IN ('flat_per_order', 'per_slab', 'per_item')),
  packaging_amount_paise INTEGER NOT NULL DEFAULT 1500 CHECK (packaging_amount_paise >= 0),
  packaging_weight_buffer_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  packaging_weight_buffer_kg NUMERIC(10, 3) NOT NULL DEFAULT 0.050 CHECK (packaging_weight_buffer_kg >= 0),
  gst_rate_percent NUMERIC(5, 2) NOT NULL DEFAULT 5.00 CHECK (gst_rate_percent >= 0 AND gst_rate_percent <= 100),
  gst_pricing_mode TEXT NOT NULL DEFAULT 'inclusive'
    CHECK (gst_pricing_mode IN ('inclusive', 'exclusive')),
  free_threshold_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  free_threshold_min_subtotal_paise INTEGER NOT NULL DEFAULT 0 CHECK (free_threshold_min_subtotal_paise >= 0),
  free_threshold_scope TEXT NOT NULL DEFAULT 'both'
    CHECK (free_threshold_scope IN ('delivery_only', 'both')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.shipping_slab_overrides (
  id SERIAL PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES public.shipping_packaging_rules(id) ON DELETE CASCADE,
  slab_index INTEGER NOT NULL CHECK (slab_index >= 1 AND slab_index <= 100),
  inside_state_price_paise INTEGER NOT NULL CHECK (inside_state_price_paise >= 0),
  outside_state_price_paise INTEGER NOT NULL CHECK (outside_state_price_paise >= 0),
  UNIQUE (rule_id, slab_index)
);

-- Seed default row idempotently
INSERT INTO public.shipping_packaging_rules (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- Reuse updated_at trigger if set_updated_at() exists from baseline schema
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_updated_at') THEN
    DROP TRIGGER IF EXISTS trg_shipping_packaging_rules_updated_at ON public.shipping_packaging_rules;
    CREATE TRIGGER trg_shipping_packaging_rules_updated_at
      BEFORE UPDATE ON public.shipping_packaging_rules
      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  END IF;
END $$;

-- Explicit least-privilege grants for the runtime role (safe if role does not exist yet)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'neydhal_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shipping_packaging_rules TO neydhal_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shipping_slab_overrides TO neydhal_app;
    GRANT USAGE, SELECT ON SEQUENCE public.shipping_slab_overrides_id_seq TO neydhal_app;
  END IF;
END $$;
