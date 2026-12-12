-- Antex costing: the price of each material per kg (current and history) and the price quoted for an order line. Additive only. Safe to run twice.

ALTER TABLE ax_materials ADD COLUMN IF NOT EXISTS price_per_kg NUMERIC;           -- the current price, rand per kg
ALTER TABLE ax_materials ADD COLUMN IF NOT EXISTS price_at     TIMESTAMPTZ;
ALTER TABLE ax_materials ADD COLUMN IF NOT EXISTS price_source TEXT NOT NULL DEFAULT '';   -- manual | po | receipt

CREATE TABLE IF NOT EXISTS ax_material_prices (
  id            SERIAL PRIMARY KEY,
  material_code TEXT NOT NULL,
  price_per_kg  NUMERIC NOT NULL,
  source        TEXT NOT NULL DEFAULT 'manual',
  note          TEXT NOT NULL DEFAULT '',
  by            TEXT NOT NULL DEFAULT '',
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_material_prices_idx ON ax_material_prices (material_code, at);

-- What was quoted for an order line: the selling price per metre and what the cost was expected to be when it was quoted.
CREATE TABLE IF NOT EXISTS ax_quotes (
  id             SERIAL PRIMARY KEY,
  line_id        INTEGER NOT NULL UNIQUE,
  order_id       INTEGER,
  product_code   TEXT NOT NULL DEFAULT '',
  price_per_m    NUMERIC NOT NULL,
  est_cost_per_m NUMERIC,
  note           TEXT NOT NULL DEFAULT '',
  by             TEXT NOT NULL DEFAULT '',
  at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A price takes effect on a date (so a rise next month can be entered now).
ALTER TABLE ax_material_prices ADD COLUMN IF NOT EXISTS effective_from DATE NOT NULL DEFAULT CURRENT_DATE;
