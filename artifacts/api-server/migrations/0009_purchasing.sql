-- 0009 purchasing and the stock ledger (ERP build, phase 5a): items, material lots (trims and spares), the stock ledger, purchase orders,
-- and the columns that tie rolls, deliveries and receivings to a PO. Additive only. Safe to run twice.

-- Something that is bought and kept: a fabric quality, a trim, a packaging item, a spare part.
CREATE TABLE IF NOT EXISTS items (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL DEFAULT 'fabric',
  name          TEXT NOT NULL,
  colour        TEXT NOT NULL DEFAULT '',
  colour_code   TEXT NOT NULL DEFAULT '',
  uom           TEXT NOT NULL DEFAULT 'm',
  width         TEXT NOT NULL DEFAULT '',
  gsm           TEXT NOT NULL DEFAULT '',
  composition   TEXT NOT NULL DEFAULT '',
  quality_id    TEXT NOT NULL DEFAULT '',
  vendor_id     TEXT NOT NULL DEFAULT '',
  customer_id   TEXT NOT NULL DEFAULT '',
  nominated     BOOLEAN NOT NULL DEFAULT FALSE,
  std_cost      NUMERIC(14,4),
  min_level     NUMERIC(14,3),
  reorder_level NUMERIC(14,3),
  lead_days     INTEGER,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_kind_idx ON items (kind);
CREATE UNIQUE INDEX IF NOT EXISTS items_kind_name_idx ON items (kind, lower(name), lower(colour));

-- A lot of a trim or spare (fabric rolls stay in the rolls table). The barcode is what the label carries.
CREATE TABLE IF NOT EXISTS material_lots (
  id           BIGSERIAL PRIMARY KEY,
  item_id      TEXT NOT NULL,
  lot_no       TEXT NOT NULL DEFAULT '',
  piece_no     TEXT NOT NULL DEFAULT '',
  batch_no     TEXT NOT NULL DEFAULT '',
  vendor_id    TEXT NOT NULL DEFAULT '',
  colour       TEXT NOT NULL DEFAULT '',
  qty          NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom          TEXT NOT NULL DEFAULT 'each',
  warehouse_id TEXT NOT NULL DEFAULT 'TRIM',
  location     TEXT NOT NULL DEFAULT '',
  barcode      TEXT NOT NULL UNIQUE,
  unit_cost    NUMERIC(14,4),
  po_line_id   BIGINT,
  grv_id       TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'available',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS material_lots_item_idx ON material_lots (item_id);

-- The stock ledger: one signed row per change in quantity, for fabric, trims and (later) finished goods. Every roll movement posts here
-- through stock/ledger.ts, so the ledger can be checked against the rolls' own balances.
CREATE TABLE IF NOT EXISTS stock_txns (
  id                BIGSERIAL PRIMARY KEY,
  at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_user           TEXT NOT NULL DEFAULT '',
  kind              TEXT NOT NULL,
  item_id           TEXT NOT NULL DEFAULT '',
  sku_id            TEXT NOT NULL DEFAULT '',
  roll_id           TEXT NOT NULL DEFAULT '',
  lot_id            BIGINT,
  warehouse_id      TEXT NOT NULL DEFAULT 'MAIN',
  location          TEXT NOT NULL DEFAULT '',
  qty               NUMERIC(14,3) NOT NULL,
  uom               TEXT NOT NULL DEFAULT 'm',
  unit_cost         NUMERIC(14,4),
  value             NUMERIC(16,2),
  doc_type          TEXT NOT NULL DEFAULT '',
  doc_id            TEXT NOT NULL DEFAULT '',
  doc_line          TEXT NOT NULL DEFAULT '',
  order_id          INTEGER,
  cut_sheet_id      BIGINT,
  counterparty_type TEXT NOT NULL DEFAULT '',
  counterparty_id   TEXT NOT NULL DEFAULT '',
  reason_id         TEXT NOT NULL DEFAULT '',
  note              TEXT NOT NULL DEFAULT '',
  CONSTRAINT stock_txns_one_of CHECK (item_id <> '' OR sku_id <> '')
);
CREATE INDEX IF NOT EXISTS stock_txns_item_idx ON stock_txns (item_id, at);
CREATE INDEX IF NOT EXISTS stock_txns_roll_idx ON stock_txns (roll_id);
CREATE INDEX IF NOT EXISTS stock_txns_lot_idx ON stock_txns (lot_id);
CREATE INDEX IF NOT EXISTS stock_txns_doc_idx ON stock_txns (doc_type, doc_id);

CREATE OR REPLACE VIEW stock_balance AS
  SELECT item_id, sku_id, warehouse_id, SUM(qty) AS qty, SUM(COALESCE(value, 0)) AS value
  FROM stock_txns GROUP BY item_id, sku_id, warehouse_id;

-- Purchase orders: materials, trims, services, and production POs (PPO) to the own factory or a CMT contractor.
CREATE TABLE IF NOT EXISTS purchase_orders (
  id            BIGSERIAL PRIMARY KEY,
  po_no         TEXT NOT NULL UNIQUE,
  kind          TEXT NOT NULL DEFAULT 'material',
  vendor_id     TEXT NOT NULL DEFAULT '',
  division_id   TEXT NOT NULL DEFAULT '',
  warehouse_id  TEXT NOT NULL DEFAULT 'MAIN',
  order_id      INTEGER,
  currency      TEXT NOT NULL DEFAULT 'ZAR',
  ex_rate       NUMERIC(12,5) NOT NULL DEFAULT 1,
  po_date       DATE NOT NULL DEFAULT CURRENT_DATE,
  due           DATE,
  ext_due       DATE,
  ship          DATE,
  ext_ship      DATE,
  status        TEXT NOT NULL DEFAULT 'not_approved',
  created_by    TEXT NOT NULL DEFAULT '',
  approved_by   TEXT NOT NULL DEFAULT '',
  approved_at   TIMESTAMPTZ,
  issued_at     TIMESTAMPTZ,
  terms         TEXT NOT NULL DEFAULT '',
  vat_rate      NUMERIC(5,2) NOT NULL DEFAULT 15,
  revision      INTEGER NOT NULL DEFAULT 0,
  revisions     JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes         TEXT NOT NULL DEFAULT '',
  totals        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchase_orders_vendor_idx ON purchase_orders (vendor_id);
CREATE INDEX IF NOT EXISTS purchase_orders_status_idx ON purchase_orders (status);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
  id                   BIGSERIAL PRIMARY KEY,
  po_id                BIGINT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  line_no              INTEGER NOT NULL DEFAULT 1,
  item_id              TEXT NOT NULL DEFAULT '',
  sku_id               TEXT NOT NULL DEFAULT '',
  description          TEXT NOT NULL DEFAULT '',
  colour               TEXT NOT NULL DEFAULT '',
  size                 TEXT NOT NULL DEFAULT '',
  qty_ordered          NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom                  TEXT NOT NULL DEFAULT 'm',
  unit_price           NUMERIC(14,4) NOT NULL DEFAULT 0,
  landed_extra_per_unit NUMERIC(14,4) NOT NULL DEFAULT 0,
  qty_received         NUMERIC(14,3) NOT NULL DEFAULT 0,
  qty_invoiced         NUMERIC(14,3) NOT NULL DEFAULT 0,
  due                  DATE,
  order_id             INTEGER,
  bom_line_id          BIGINT,
  cut_sheet_id         BIGINT,
  status               TEXT NOT NULL DEFAULT 'open'
);
CREATE INDEX IF NOT EXISTS purchase_order_lines_po_idx ON purchase_order_lines (po_id);
CREATE INDEX IF NOT EXISTS purchase_order_lines_item_idx ON purchase_order_lines (item_id);
CREATE INDEX IF NOT EXISTS purchase_order_lines_order_idx ON purchase_order_lines (order_id);

-- What each vendor promised and what they did, per item. Kept up to date from the goods received.
CREATE TABLE IF NOT EXISTS vendor_lead_times (
  vendor_id       TEXT NOT NULL,
  item_id         TEXT NOT NULL,
  promised_days   INTEGER,
  actual_days_avg NUMERIC(8,2),
  samples         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (vendor_id, item_id)
);

-- Ties for the existing stores tables.
ALTER TABLE rolls       ADD COLUMN IF NOT EXISTS item_id       TEXT;
ALTER TABLE rolls       ADD COLUMN IF NOT EXISTS po_line_id    BIGINT;
ALTER TABLE rolls       ADD COLUMN IF NOT EXISTS grv_id        TEXT;
ALTER TABLE rolls       ADD COLUMN IF NOT EXISTS warehouse_id  TEXT;
ALTER TABLE rolls       ADD COLUMN IF NOT EXISTS lot           TEXT;
ALTER TABLE deliveries  ADD COLUMN IF NOT EXISTS po_id         BIGINT;
ALTER TABLE deliveries  ADD COLUMN IF NOT EXISTS booked_for    DATE;
ALTER TABLE deliveries  ADD COLUMN IF NOT EXISTS bay           TEXT;
ALTER TABLE deliveries  ADD COLUMN IF NOT EXISTS vessel        TEXT;
ALTER TABLE deliveries  ADD COLUMN IF NOT EXISTS etd           DATE;
ALTER TABLE deliveries  ADD COLUMN IF NOT EXISTS eta           DATE;
ALTER TABLE receivings  ADD COLUMN IF NOT EXISTS po_id         BIGINT;
ALTER TABLE receivings  ADD COLUMN IF NOT EXISTS warehouse_id  TEXT;
ALTER TABLE receivings  ADD COLUMN IF NOT EXISTS kind          TEXT;
ALTER TABLE receivings  ADD COLUMN IF NOT EXISTS grv_no        TEXT;
CREATE INDEX IF NOT EXISTS rolls_item_idx ON rolls (item_id);
