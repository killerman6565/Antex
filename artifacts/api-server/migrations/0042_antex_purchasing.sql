-- Antex purchasing: suppliers, purchase orders with receipts (for the supplier scorecard) and stock takes with approval. Additive only. Safe to run twice.

-- What a delivery carried: the dye lot from the supplier's paperwork and what it cost per kg.
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS dye_lot     TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS price_per_kg NUMERIC;
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS po_id        INTEGER;

CREATE TABLE IF NOT EXISTS ax_suppliers (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL UNIQUE,                          -- matches ax_materials.supplier
  lead_days INTEGER NOT NULL DEFAULT 14,                   -- how long a delivery takes; est. until deliveries have been measured
  terms     TEXT NOT NULL DEFAULT '',
  notes     TEXT NOT NULL DEFAULT '',
  active    BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS ax_purchase_orders (
  id          SERIAL PRIMARY KEY,
  no          TEXT NOT NULL UNIQUE,                        -- PO-00001 style, prefix AXPO
  supplier    TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'draft',               -- draft | sent | part | received | cancelled
  expected    DATE,
  notes       TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at     TIMESTAMPTZ,
  closed_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ax_po_supplier_idx ON ax_purchase_orders (supplier, status);

CREATE TABLE IF NOT EXISTS ax_po_lines (
  id            SERIAL PRIMARY KEY,
  po_id         INTEGER NOT NULL REFERENCES ax_purchase_orders(id) ON DELETE CASCADE,
  material_code TEXT NOT NULL,
  qty_kg        NUMERIC NOT NULL,
  price_per_kg  NUMERIC,
  received_kg   NUMERIC NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ax_po_lines_po_idx ON ax_po_lines (po_id);
CREATE INDEX IF NOT EXISTS ax_po_lines_mat_idx ON ax_po_lines (material_code);

-- One row for each delivery against a PO line: when, how much, and the lot it became.
CREATE TABLE IF NOT EXISTS ax_po_receipts (
  id          SERIAL PRIMARY KEY,
  po_id       INTEGER NOT NULL,
  line_id     INTEGER NOT NULL,
  lot_id      INTEGER,
  kg          NUMERIC NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  by          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_po_receipts_po_idx ON ax_po_receipts (po_id);

-- A stock take: a sheet of lots with the kilograms the system expected, counted by someone, approved by someone else.
CREATE TABLE IF NOT EXISTS ax_stock_takes (
  id           SERIAL PRIMARY KEY,
  no           TEXT NOT NULL UNIQUE,
  status       TEXT NOT NULL DEFAULT 'open',               -- open | submitted | approved | cancelled
  scope        TEXT NOT NULL DEFAULT '',                   -- what was asked for, in words
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_by TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ,
  decided_by   TEXT NOT NULL DEFAULT '',
  decided_at   TIMESTAMPTZ,
  decision_note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS ax_stock_take_lines (
  id            SERIAL PRIMARY KEY,
  take_id       INTEGER NOT NULL REFERENCES ax_stock_takes(id) ON DELETE CASCADE,
  lot_id        INTEGER NOT NULL,
  material_code TEXT NOT NULL,
  label         TEXT NOT NULL DEFAULT '',
  lot           TEXT NOT NULL DEFAULT '',
  location      TEXT NOT NULL DEFAULT '',
  expected_kg   NUMERIC NOT NULL,
  counted_kg    NUMERIC,
  counted_by    TEXT NOT NULL DEFAULT '',
  UNIQUE (take_id, lot_id)
);
CREATE INDEX IF NOT EXISTS ax_stock_take_lines_idx ON ax_stock_take_lines (take_id);

-- Supplier contact details (optional) and rating; the delivery note and incoming inspection result on each lot.
ALTER TABLE ax_suppliers ADD COLUMN IF NOT EXISTS contact TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_suppliers ADD COLUMN IF NOT EXISTS phone   TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_suppliers ADD COLUMN IF NOT EXISTS rating  INTEGER;                      -- 1 to 5, optional
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS delivery_note TEXT NOT NULL DEFAULT '';
-- ax_mat_lots.inspection is the quality area's pass/fail text; the detail of the incoming checks sits beside it.
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS inspection_detail JSONB;                -- {visual, count, deliveryKg, result, problems, note}
-- Head counts and packaging weights are estimates until someone confirms them on site.
ALTER TABLE ax_packaging ADD COLUMN IF NOT EXISTS est BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE ax_machines ADD COLUMN IF NOT EXISTS est BOOLEAN NOT NULL DEFAULT TRUE;
-- Reject reasons can be tagged to the departments they apply to (the tablet can then show only the relevant ones).
CREATE TABLE IF NOT EXISTS ax_reason_tags (
  name TEXT NOT NULL,
  dept TEXT NOT NULL,
  PRIMARY KEY (name, dept)
);
INSERT INTO ax_reason_tags (name, dept) VALUES
  ('Wavey','knitting'),('Wavey','weaving'),('Double yarn','knitting'),('Double yarn','weaving'),('Missing rubber','knitting'),('Rubber knots','knitting'),
  ('Missing weft','weaving'),('Line centre','knitting'),('Broken end','weaving'),('Broken end','braiding'),('Broken end','school'),('Broken end','decor'),
  ('Wrong width','knitting'),('Wrong width','weaving'),('Short length','knitting'),('Short length','weaving'),('Short length','braiding'),('Short length','school'),('Short length','decor'),
  ('Hairy','braiding'),('Hairy','school'),('Hairy','decor'),('Dirty','knitting'),('Dirty','weaving'),('Dirty','braiding'),('Dirty','school'),('Dirty','decor'),
  ('Colour fault','knitting'),('Colour fault','weaving'),('Colour fault','braiding'),('Colour fault','school'),('Colour fault','decor'),
  ('Weight out','knitting'),('Weight out','weaving'),('Weight out','braiding'),('Weight out','school'),('Weight out','decor')
ON CONFLICT DO NOTHING;
