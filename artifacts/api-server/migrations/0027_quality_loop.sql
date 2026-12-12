-- Round R13: the quality loop, receiving and supplier quality. Receiving checks (count against the delivery note, a quick inspection, allocation to a job, and the times from the gate to booked in and
-- put away), fabric inspection points per roll, supplier and contractor visits, and calls for a failed receiving check and an in-line red light. Additive only.
CREATE TABLE IF NOT EXISTS receiving_checks (
  id               BIGSERIAL PRIMARY KEY,
  kind             TEXT NOT NULL DEFAULT 'trim',          -- trim, fabric
  ref              TEXT NOT NULL DEFAULT '',              -- the GRV or receiving it belongs to
  vendor_id        TEXT NOT NULL DEFAULT '',
  vendor_name      TEXT NOT NULL DEFAULT '',
  po_ref           TEXT NOT NULL DEFAULT '',
  dn_ref           TEXT NOT NULL DEFAULT '',
  dn_qty           NUMERIC,
  counted_qty      NUMERIC,
  sample_size      INTEGER NOT NULL DEFAULT 0,
  defects          INTEGER NOT NULL DEFAULT 0,
  result           TEXT NOT NULL DEFAULT '',              -- pass, fail, or '' when not inspected
  defect_note      TEXT NOT NULL DEFAULT '',
  allocated_order_id INTEGER,
  allocated_customer TEXT NOT NULL DEFAULT '',
  received_by      TEXT NOT NULL DEFAULT '',
  arrived_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  booked_at        TIMESTAMPTZ,
  put_away_at      TIMESTAMPTZ,
  nc_id            INTEGER,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receiving_checks_vendor_idx ON receiving_checks (vendor_id, arrived_at DESC);
CREATE INDEX IF NOT EXISTS receiving_checks_by_idx ON receiving_checks (received_by);
CREATE TABLE IF NOT EXISTS roll_inspections (
  id          BIGSERIAL PRIMARY KEY,
  roll_id     TEXT NOT NULL DEFAULT '',
  vendor_id   TEXT NOT NULL DEFAULT '',
  vendor_name TEXT NOT NULL DEFAULT '',
  points      INTEGER NOT NULL DEFAULT 0,             -- four-point system: penalty points found on the roll
  length_m    NUMERIC NOT NULL DEFAULT 0,
  width_cm    NUMERIC NOT NULL DEFAULT 0,
  points_per_100 NUMERIC NOT NULL DEFAULT 0,          -- points per 100 square yards
  width_ok    BOOLEAN NOT NULL DEFAULT TRUE,
  shade_ok    BOOLEAN NOT NULL DEFAULT TRUE,
  certificate BOOLEAN NOT NULL DEFAULT FALSE,
  note        TEXT NOT NULL DEFAULT '',
  by_user     TEXT NOT NULL DEFAULT '',
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS roll_inspections_vendor_idx ON roll_inspections (vendor_id, at DESC);
CREATE TABLE IF NOT EXISTS supplier_visits (
  id          BIGSERIAL PRIMARY KEY,
  vendor_id   TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'supplier',       -- supplier, contractor
  day         TEXT NOT NULL,
  by_user     TEXT NOT NULL DEFAULT '',
  score       INTEGER,                                -- 1 poor to 5 very good (a contractor's weekly quality visit)
  defects_found INTEGER NOT NULL DEFAULT 0,
  notes       TEXT NOT NULL DEFAULT '',
  action_text TEXT NOT NULL DEFAULT '',
  improvement_id BIGINT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_visits_vendor_idx ON supplier_visits (vendor_id, day DESC);
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('receiving_failed', 'A delivery failed its check', 'buyer', 60, 1440, 'management', 'person', '', 20),
  ('inline_red',       'A line is over its in-line defect limit', 'quality', 15, 240, 'supervisor', 'rule', '', 21)
ON CONFLICT (key) DO NOTHING;
