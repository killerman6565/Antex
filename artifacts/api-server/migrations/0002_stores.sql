-- 0002 stores (ERP build, phase 1): the fabric stores data moves from the Replit key-value store into Postgres.
-- Additive only. Safe to run twice.
--
-- Every table keeps the whole original record in data (JSONB), so each page and endpoint gets back exactly the shape it
-- got from the key-value store, whatever fields a real record carries. The other columns are copies of the fields that
-- are filtered, sorted or joined on, written by the same code that writes data (lib/storesDb.ts). Later phases add
-- columns beside these (items, PO lines, warehouses ...) and never rename or drop.

-- Last number used per family (roll, history, receiving, delivery, job, transfer, discrepancy, claim). Replaces the
-- counter:<name> keys. The increment is one atomic statement, so two people saving at once cannot get the same number.
CREATE TABLE IF NOT EXISTS id_counters (
  name  TEXT PRIMARY KEY,
  value BIGINT NOT NULL DEFAULT 0
);

-- A fabric roll. roll_id is the natural key printed on the label; id is the number from the counter.
CREATE TABLE IF NOT EXISTS rolls (
  id           BIGINT PRIMARY KEY,
  roll_id      TEXT NOT NULL UNIQUE,
  type         TEXT,
  cat          TEXT,
  colour       TEXT,
  loc          TEXT,
  supplier     TEXT,
  customer     TEXT,
  po           TEXT,
  len          DOUBLE PRECISION,
  remain       DOUBLE PRECISION,
  receiving_id TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ,
  data         JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS rolls_loc_idx ON rolls (loc);
CREATE INDEX IF NOT EXISTS rolls_type_idx ON rolls (type, colour);
CREATE INDEX IF NOT EXISTS rolls_supplier_idx ON rolls (supplier);
CREATE INDEX IF NOT EXISTS rolls_receiving_idx ON rolls (receiving_id);

-- One line per stock movement (receipt, issue, return, remnant, quality, relocate, stocktake, deleted, transfer ...).
-- date_text is the date as typed on the screen (dd/mm/yyyy, hh:mm:ss); created_at is the exact time.
CREATE TABLE IF NOT EXISTS roll_history (
  id         BIGINT PRIMARY KEY,
  roll_id    TEXT,
  type       TEXT,
  date_text  TEXT,
  qty        DOUBLE PRECISION,
  balance    DOUBLE PRECISION,
  operator   TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data       JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS roll_history_roll_idx ON roll_history (roll_id);
CREATE INDEX IF NOT EXISTS roll_history_type_idx ON roll_history (type);

-- Goods received (direct receivings, CMT receipts, receipts that ticked off an expected delivery).
CREATE TABLE IF NOT EXISTS receivings (
  id          BIGINT PRIMARY KEY,
  date_text   TEXT,
  supplier    TEXT,
  dn          TEXT,
  po          TEXT,
  customer    TEXT,
  mode        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  data        JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS receivings_supplier_idx ON receivings (supplier);
CREATE INDEX IF NOT EXISTS receivings_mode_idx ON receivings (mode);

-- Expected deliveries (ED-0001). The roll lines and extra rolls stay inside data.
CREATE TABLE IF NOT EXISTS deliveries (
  id            BIGINT PRIMARY KEY,
  ref           TEXT UNIQUE,
  supplier      TEXT,
  dn            TEXT,
  po            TEXT,
  customer      TEXT,
  status        TEXT,
  expected_date TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ,
  data          JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS deliveries_status_idx ON deliveries (status);

-- Cutting jobs (JC-0001): fabric lines, markers, issued rolls and the reconciliation stay inside data.
-- Named for what Phase 5c turns them into, so that phase only adds columns. cut_no holds the job number (JC-0001).
CREATE TABLE IF NOT EXISTS cut_sheets (
  id         BIGINT PRIMARY KEY,
  cut_no     TEXT,
  order_no   TEXT,
  customer   TEXT,
  status     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ,
  data       JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS cut_sheets_status_idx ON cut_sheets (status);
CREATE INDEX IF NOT EXISTS cut_sheets_order_idx ON cut_sheets (order_no);

-- A move of a roll between locations.
CREATE TABLE IF NOT EXISTS transfers (
  id         BIGINT PRIMARY KEY,
  roll_id    TEXT,
  date_text  TEXT,
  from_loc   TEXT,
  to_loc     TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data       JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS transfers_roll_idx ON transfers (roll_id);

-- A stock-take or receiving difference and how it was resolved.
CREATE TABLE IF NOT EXISTS discrepancies (
  id          BIGINT PRIMARY KEY,
  roll_id     TEXT,
  status      TEXT,
  date_text   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  data        JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS discrepancies_roll_idx ON discrepancies (roll_id);
CREATE INDEX IF NOT EXISTS discrepancies_status_idx ON discrepancies (status);

-- A supplier claim (or monthly report) that was sent, with its items inside data.
CREATE TABLE IF NOT EXISTS claims (
  id         BIGINT PRIMARY KEY,
  supplier   TEXT,
  kind       TEXT,
  date_text  TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data       JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS claims_supplier_idx ON claims (supplier);

-- Fabric price by fabric type.
CREATE TABLE IF NOT EXISTS fabric_prices (
  fabric_type     TEXT PRIMARY KEY,
  price_per_metre DOUBLE PRECISION,
  garment_type    TEXT,
  data            JSONB NOT NULL
);

-- One document per setting (fabric-catalogue, products, garment-yields, min-thresholds, bin-layout, bin-old-stock,
-- kanban-defaults, kanban-customers, dispatch-log, supplier-contacts, claim-settings, lot-cards, customers).
-- The value can be an object, a list or a string, so it is plain JSONB.
CREATE TABLE IF NOT EXISTS stores_settings (
  key        TEXT PRIMARY KEY,
  data       JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Warehouses and the places inside them. Rolls still carry their location as text; locations are filled from it.
CREATE TABLE IF NOT EXISTS warehouses (
  id        TEXT PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,
  name      TEXT NOT NULL,
  kind      TEXT NOT NULL DEFAULT 'material',
  vendor_id TEXT NOT NULL DEFAULT '',
  active    BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO warehouses (id, code, name, kind) VALUES
  ('MAIN', 'MAIN', 'Main fabric store', 'material'),
  ('TRIM', 'TRIM', 'Trims store',       'trims'),
  ('FG',   'FG',   'Finished goods',    'fg'),
  ('QUAR', 'QUAR', 'Quarantine',        'quarantine')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS locations (
  id           TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL DEFAULT 'MAIN',
  code         TEXT NOT NULL,
  name         TEXT NOT NULL DEFAULT '',
  kind         TEXT NOT NULL DEFAULT 'bin',
  UNIQUE (warehouse_id, code)
);
