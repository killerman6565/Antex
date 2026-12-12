-- 0012 stock operations (ERP build, phase 5d): returns to vendor (RTV), stock adjustments (quantity, cost and stock take) with approval, transfers between
-- warehouses, and sales of material or trims. Additive only. Safe to run twice.

CREATE TABLE IF NOT EXISTS rtvs (
  id            BIGSERIAL PRIMARY KEY,
  rtv_no        TEXT NOT NULL UNIQUE,
  vendor_id     TEXT NOT NULL DEFAULT '',
  claim_id      TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'draft',
  reason_id     TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  created_by    TEXT NOT NULL DEFAULT '',
  sent_at       TIMESTAMPTZ,
  credited_at   TIMESTAMPTZ,
  credit_amount NUMERIC(14,2),
  credit_ref    TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rtv_lines (
  id        BIGSERIAL PRIMARY KEY,
  rtv_id    BIGINT NOT NULL REFERENCES rtvs(id) ON DELETE CASCADE,
  item_id   TEXT NOT NULL DEFAULT '',
  roll_id   TEXT NOT NULL DEFAULT '',
  lot_id    BIGINT,
  qty       NUMERIC(14,3) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(14,4),
  note      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS rtv_lines_rtv_idx ON rtv_lines (rtv_id);

-- kind: units (a quantity changes), cost (an item is revalued) or stocktake (the differences found by a count).
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id           BIGSERIAL PRIMARY KEY,
  adj_no       TEXT NOT NULL UNIQUE,
  kind         TEXT NOT NULL DEFAULT 'units',
  reason_id    TEXT NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'draft',
  created_by   TEXT NOT NULL DEFAULT '',
  approved_by  TEXT NOT NULL DEFAULT '',
  approved_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS stock_adjustment_lines (
  id            BIGSERIAL PRIMARY KEY,
  adjustment_id BIGINT NOT NULL REFERENCES stock_adjustments(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL DEFAULT '',
  roll_id       TEXT NOT NULL DEFAULT '',
  lot_id        BIGINT,
  qty_system    NUMERIC(14,3),
  qty_counted   NUMERIC(14,3),
  qty_diff      NUMERIC(14,3) NOT NULL DEFAULT 0,
  unit_cost     NUMERIC(14,4),
  new_unit_cost NUMERIC(14,4),
  value_diff    NUMERIC(16,2)
);
CREATE INDEX IF NOT EXISTS stock_adjustment_lines_adj_idx ON stock_adjustment_lines (adjustment_id);

CREATE TABLE IF NOT EXISTS warehouse_transfers (
  id             BIGSERIAL PRIMARY KEY,
  trf_no         TEXT NOT NULL UNIQUE,
  from_warehouse TEXT NOT NULL,
  to_warehouse   TEXT NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  created_by     TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS warehouse_transfer_lines (
  id          BIGSERIAL PRIMARY KEY,
  transfer_id BIGINT NOT NULL REFERENCES warehouse_transfers(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL DEFAULT '',
  roll_id     TEXT NOT NULL DEFAULT '',
  lot_id      BIGINT,
  new_lot_id  BIGINT,
  qty         NUMERIC(14,3) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS material_sales (
  id            BIGSERIAL PRIMARY KEY,
  sale_no       TEXT NOT NULL UNIQUE,
  customer_id   TEXT NOT NULL DEFAULT '',
  customer_name TEXT NOT NULL DEFAULT '',
  vat_rate      NUMERIC(5,2) NOT NULL DEFAULT 15,
  note          TEXT NOT NULL DEFAULT '',
  created_by    TEXT NOT NULL DEFAULT '',
  total         NUMERIC(16,2) NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS material_sale_lines (
  id         BIGSERIAL PRIMARY KEY,
  sale_id    BIGINT NOT NULL REFERENCES material_sales(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL DEFAULT '',
  roll_id    TEXT NOT NULL DEFAULT '',
  lot_id     BIGINT,
  qty        NUMERIC(14,3) NOT NULL DEFAULT 0,
  unit_price NUMERIC(14,4) NOT NULL DEFAULT 0
);

INSERT INTO reason_codes (id, kind, code, name, position) VALUES
  ('adj_stock_take',  'adjustment', 'STOCK_TAKE',      'Stock take difference', 1),
  ('adj_damaged',     'adjustment', 'DAMAGED',         'Damaged',               2),
  ('adj_obsolete',    'adjustment', 'OBSOLETE',        'Obsolete or expired',   3),
  ('adj_found',       'adjustment', 'FOUND',           'Found',                 4),
  ('adj_correction',  'adjustment', 'DATA_CORRECTION', 'Data correction',       5),
  ('adj_revalue',     'adjustment', 'REVALUE',         'Revaluation',           6),
  ('adj_other',       'adjustment', 'OTHER',           'Other (say what in the note)', 99),
  ('ret_not_used',    'return',     'NOT_USED',        'Not used',              1),
  ('ret_wrong_item',  'return',     'WRONG_ITEM',      'Wrong item delivered',  2),
  ('ret_faulty',      'return',     'FAULTY',          'Faulty or damaged',     3),
  ('ret_short_shade', 'return',     'SHADE',           'Shade not accepted',    4),
  ('ret_other',       'return',     'OTHER',           'Other (say what in the note)', 99)
ON CONFLICT (kind, code) DO NOTHING;
