-- 0011 cutting (ERP build, phase 5c): the cut sheet (the existing cutting job, JC-0001) gains a job link, times and a unit breakdown; lays by roll; recuts with
-- reasons. Additive only. Safe to run twice.

ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS order_id         INTEGER;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS vendor_id        TEXT;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS units            INTEGER;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS cutting_started  TIMESTAMPTZ;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS cutting_finished TIMESTAMPTZ;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS cutter           TEXT;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS requisition_id   BIGINT;
CREATE INDEX IF NOT EXISTS cut_sheets_order_id_idx ON cut_sheets (order_id);

-- What was ordered and what was cut, per colour and size. order_colourway_id is 0 when the job has one colour row for everything.
CREATE TABLE IF NOT EXISTS cut_sheet_units (
  cut_sheet_id        BIGINT NOT NULL,
  order_colourway_id  BIGINT NOT NULL DEFAULT 0,
  colour              TEXT NOT NULL DEFAULT '',
  size                TEXT NOT NULL,
  ordered             INTEGER NOT NULL DEFAULT 0,
  cut                 INTEGER NOT NULL DEFAULT 0,
  perfects            INTEGER NOT NULL DEFAULT 0,
  rejects             INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (cut_sheet_id, order_colourway_id, size)
);

-- One lay: which roll, how many metres of it, how many plies, the end piece left.
CREATE TABLE IF NOT EXISTS cut_lays (
  id           BIGSERIAL PRIMARY KEY,
  cut_sheet_id BIGINT NOT NULL,
  marker_label TEXT NOT NULL DEFAULT '',
  lay_no       INTEGER NOT NULL DEFAULT 1,
  roll_id      TEXT NOT NULL DEFAULT '',
  metres_used  NUMERIC(12,3) NOT NULL DEFAULT 0,
  plies        INTEGER NOT NULL DEFAULT 0,
  end_piece_m  NUMERIC(12,3) NOT NULL DEFAULT 0,
  cut_by       TEXT NOT NULL DEFAULT '',
  at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cut_lays_sheet_idx ON cut_lays (cut_sheet_id);

-- Garments that had to be cut again, and why. found_at_stage: cutting, sewing or examining.
CREATE TABLE IF NOT EXISTS recuts (
  id             BIGSERIAL PRIMARY KEY,
  cut_sheet_id   BIGINT,
  order_id       INTEGER,
  size           TEXT NOT NULL DEFAULT '',
  qty            INTEGER NOT NULL DEFAULT 0,
  reason_id      TEXT NOT NULL DEFAULT '',
  found_at_stage TEXT NOT NULL DEFAULT 'cutting',
  found_by       TEXT NOT NULL DEFAULT '',
  fabric_m       NUMERIC(12,3) NOT NULL DEFAULT 0,
  minutes        NUMERIC(10,2) NOT NULL DEFAULT 0,
  cost           NUMERIC(14,2) NOT NULL DEFAULT 0,
  roll_id        TEXT NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  photo_path     TEXT NOT NULL DEFAULT '',
  at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS recuts_sheet_idx ON recuts (cut_sheet_id);
CREATE INDEX IF NOT EXISTS recuts_reason_idx ON recuts (reason_id);

-- The recut reasons (Settings, Reason lists can add more).
INSERT INTO reason_codes (id, kind, code, name, position) VALUES
  ('recut_fabric_fault',   'recut', 'FABRIC_FAULT',   'Fabric fault',   1),
  ('recut_cutting_error',  'recut', 'CUTTING_ERROR',  'Cutting error',  2),
  ('recut_sewing_damage',  'recut', 'SEWING_DAMAGE',  'Sewing damage',  3),
  ('recut_shade',          'recut', 'SHADE',          'Shade',          4),
  ('recut_measurement',    'recut', 'MEASUREMENT',    'Measurement',    5),
  ('recut_other',          'recut', 'OTHER',          'Other (say what in the note)', 99)
ON CONFLICT (kind, code) DO NOTHING;
