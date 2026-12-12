-- 0015 finished goods and sales orders (ERP build, phase 7a): sales orders by SKU, allocation, finished goods receipts, picks, cartons, shipments and customer
-- returns. Finished goods stock is on the same ledger (stock_txns, with sku_id and a grade of first or second). Additive only. Safe to run twice.

ALTER TABLE stock_txns ADD COLUMN IF NOT EXISTS grade TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS stock_txns_sku_idx ON stock_txns (sku_id) WHERE sku_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS skus_style_colour_size_idx ON skus (style_id, colourway_id, lower(size));

CREATE TABLE IF NOT EXISTS sales_orders (
  id            BIGSERIAL PRIMARY KEY,
  so_no         TEXT NOT NULL UNIQUE,
  customer_id   TEXT NOT NULL,
  sub_customer  TEXT NOT NULL DEFAULT '',
  customer_po   TEXT NOT NULL DEFAULT '',
  division_id   TEXT NOT NULL DEFAULT '',
  order_id      INTEGER,
  status        TEXT NOT NULL DEFAULT 'open',
  ordered_at    DATE NOT NULL DEFAULT CURRENT_DATE,
  required_by   DATE,
  ship_to_code  TEXT NOT NULL DEFAULT '',
  dc_booking_ref TEXT NOT NULL DEFAULT '',
  dc_booking_at TIMESTAMPTZ,
  currency      TEXT NOT NULL DEFAULT 'ZAR',
  vat_treatment TEXT NOT NULL DEFAULT 'STANDARD',
  notes         TEXT NOT NULL DEFAULT '',
  created_by    TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_orders_customer_idx ON sales_orders (customer_id);
CREATE INDEX IF NOT EXISTS sales_orders_job_idx ON sales_orders (order_id);

CREATE TABLE IF NOT EXISTS sales_order_lines (
  id            BIGSERIAL PRIMARY KEY,
  sales_order_id BIGINT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  sku_id        TEXT NOT NULL,
  qty_ordered   INTEGER NOT NULL,
  qty_allocated INTEGER NOT NULL DEFAULT 0,
  qty_picked    INTEGER NOT NULL DEFAULT 0,
  qty_shipped   INTEGER NOT NULL DEFAULT 0,
  qty_invoiced  INTEGER NOT NULL DEFAULT 0,
  unit_price    NUMERIC(14,2) NOT NULL DEFAULT 0,
  customer_sku  TEXT NOT NULL DEFAULT '',
  UNIQUE (sales_order_id, sku_id)
);

CREATE TABLE IF NOT EXISTS allocations (
  id           BIGSERIAL PRIMARY KEY,
  so_line_id   BIGINT NOT NULL REFERENCES sales_order_lines(id) ON DELETE CASCADE,
  sku_id       TEXT NOT NULL,
  warehouse_id TEXT NOT NULL DEFAULT 'FG',
  qty          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS allocations_sku_idx ON allocations (sku_id);

CREATE TABLE IF NOT EXISTS fg_receipts (
  id          BIGSERIAL PRIMARY KEY,
  grn_no      TEXT NOT NULL UNIQUE,
  order_id    INTEGER,
  ppo_id      BIGINT,
  source      TEXT NOT NULL DEFAULT 'examining',
  received_by TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fg_receipt_lines (
  id             BIGSERIAL PRIMARY KEY,
  receipt_id     BIGINT NOT NULL REFERENCES fg_receipts(id) ON DELETE CASCADE,
  sku_id         TEXT NOT NULL,
  qty_firsts     INTEGER NOT NULL DEFAULT 0,
  qty_seconds    INTEGER NOT NULL DEFAULT 0,
  qty_rejects    INTEGER NOT NULL DEFAULT 0,
  reject_reasons JSONB NOT NULL DEFAULT '{}'::jsonb,
  location       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS fg_receipt_lines_sku_idx ON fg_receipt_lines (sku_id);

CREATE TABLE IF NOT EXISTS fg_picks (
  id             BIGSERIAL PRIMARY KEY,
  pick_no        TEXT NOT NULL UNIQUE,
  sales_order_id BIGINT NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
  warehouse_id   TEXT NOT NULL DEFAULT 'FG',
  status         TEXT NOT NULL DEFAULT 'unpicked',
  picked_by      TEXT NOT NULL DEFAULT '',
  created_by     TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fg_pick_lines (
  id          BIGSERIAL PRIMARY KEY,
  pick_id     BIGINT NOT NULL REFERENCES fg_picks(id) ON DELETE CASCADE,
  so_line_id  BIGINT NOT NULL,
  sku_id      TEXT NOT NULL,
  location    TEXT NOT NULL DEFAULT '',
  qty_pick    INTEGER NOT NULL,
  qty_picked  INTEGER NOT NULL DEFAULT 0,
  qty_shipped INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shipments (
  id              BIGSERIAL PRIMARY KEY,
  ship_no         TEXT NOT NULL UNIQUE,
  customer_id     TEXT NOT NULL,
  sales_order_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  carrier         TEXT NOT NULL DEFAULT '',
  vehicle_reg     TEXT NOT NULL DEFAULT '',
  driver          TEXT NOT NULL DEFAULT '',
  dc_booking_ref  TEXT NOT NULL DEFAULT '',
  vessel          TEXT NOT NULL DEFAULT '',
  etd             DATE,
  eta             DATE,
  shipped_at      TIMESTAMPTZ,
  signed_by       TEXT NOT NULL DEFAULT '',
  signature       TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'planned',
  pod_path        TEXT NOT NULL DEFAULT '',
  pod_ref         TEXT NOT NULL DEFAULT '',
  created_by      TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cartons (
  id          BIGSERIAL PRIMARY KEY,
  pick_id     BIGINT NOT NULL REFERENCES fg_picks(id) ON DELETE CASCADE,
  carton_no   TEXT NOT NULL UNIQUE,
  barcode     TEXT NOT NULL UNIQUE,
  weight_kg   NUMERIC(8,2),
  dims        TEXT NOT NULL DEFAULT '',
  closed      BOOLEAN NOT NULL DEFAULT FALSE,
  shipment_id BIGINT
);
CREATE TABLE IF NOT EXISTS carton_lines (
  carton_id BIGINT NOT NULL REFERENCES cartons(id) ON DELETE CASCADE,
  sku_id    TEXT NOT NULL,
  qty       INTEGER NOT NULL,
  PRIMARY KEY (carton_id, sku_id)
);

CREATE TABLE IF NOT EXISTS fg_returns (
  id             BIGSERIAL PRIMARY KEY,
  ret_no         TEXT NOT NULL UNIQUE,
  customer_id    TEXT NOT NULL,
  sales_order_id BIGINT,
  reason_id      TEXT NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  created_by     TEXT NOT NULL DEFAULT '',
  at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fg_return_lines (
  id        BIGSERIAL PRIMARY KEY,
  return_id BIGINT NOT NULL REFERENCES fg_returns(id) ON DELETE CASCADE,
  sku_id    TEXT NOT NULL,
  qty       INTEGER NOT NULL,
  grade     TEXT NOT NULL DEFAULT 'second'
);

INSERT INTO reason_codes (id, kind, code, name, position) VALUES
  ('cr_damaged', 'return', 'CR_DAMAGED', 'Damaged in transit',         10),
  ('cr_wrong',   'return', 'CR_WRONG',   'Wrong style or size sent',   11),
  ('cr_quality', 'return', 'CR_QUALITY', 'Quality fault found',        12),
  ('cr_over',    'return', 'CR_OVER',    'Over-delivery',              13),
  ('cr_dc',      'return', 'CR_DC',      'Rejected at the DC',         14)
ON CONFLICT (kind, code) DO NOTHING;
