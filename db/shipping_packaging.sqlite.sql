-- Neydhal Clothing — Shipping & Packaging Rules (Cloudflare D1 / SQLite compatible)

CREATE TABLE IF NOT EXISTS shipping_packaging_rules (
  id TEXT PRIMARY KEY DEFAULT 'default',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  primary_state TEXT NOT NULL DEFAULT 'Tamil Nadu',
  step_weight_kg REAL NOT NULL DEFAULT 1.0 CHECK (step_weight_kg > 0),
  inside_state_rate_paise INTEGER NOT NULL DEFAULT 4000 CHECK (inside_state_rate_paise >= 0),
  outside_state_rate_paise INTEGER NOT NULL DEFAULT 6000 CHECK (outside_state_rate_paise >= 0),
  packaging_enabled INTEGER NOT NULL DEFAULT 1 CHECK (packaging_enabled IN (0, 1)),
  packaging_mode TEXT NOT NULL DEFAULT 'flat_per_order'
    CHECK (packaging_mode IN ('flat_per_order', 'per_slab', 'per_item')),
  packaging_amount_paise INTEGER NOT NULL DEFAULT 1500 CHECK (packaging_amount_paise >= 0),
  packaging_weight_buffer_enabled INTEGER NOT NULL DEFAULT 0 CHECK (packaging_weight_buffer_enabled IN (0, 1)),
  packaging_weight_buffer_kg REAL NOT NULL DEFAULT 0.05 CHECK (packaging_weight_buffer_kg >= 0),
  gst_rate_percent REAL NOT NULL DEFAULT 5.0 CHECK (gst_rate_percent >= 0 AND gst_rate_percent <= 100),
  gst_pricing_mode TEXT NOT NULL DEFAULT 'inclusive'
    CHECK (gst_pricing_mode IN ('inclusive', 'exclusive')),
  free_threshold_enabled INTEGER NOT NULL DEFAULT 0 CHECK (free_threshold_enabled IN (0, 1)),
  free_threshold_min_subtotal_paise INTEGER NOT NULL DEFAULT 0 CHECK (free_threshold_min_subtotal_paise >= 0),
  free_threshold_scope TEXT NOT NULL DEFAULT 'both'
    CHECK (free_threshold_scope IN ('delivery_only', 'both')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS shipping_slab_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id TEXT NOT NULL REFERENCES shipping_packaging_rules(id) ON DELETE CASCADE,
  slab_index INTEGER NOT NULL CHECK (slab_index >= 1 AND slab_index <= 100),
  inside_state_price_paise INTEGER NOT NULL CHECK (inside_state_price_paise >= 0),
  outside_state_price_paise INTEGER NOT NULL CHECK (outside_state_price_paise >= 0),
  UNIQUE (rule_id, slab_index)
);

INSERT OR IGNORE INTO shipping_packaging_rules (id) VALUES ('default');
