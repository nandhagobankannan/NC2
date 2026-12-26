-- Add product weight in integer grams (e.g., 650 = 0.650 kg) for weight-and-state-based shipping calculation.
alter table public.products
  add column if not exists weight_grams integer not null default 0 check (weight_grams >= 0);

comment on column public.products.weight_grams is
  'Per-unit net product weight in grams used with shipping_packaging_rules to calculate cumulative checkout delivery charges.';
