-- Quality: a hold stops a unit, a raw material lot or a job from moving until someone releases it with a reason. Other areas read it through ax/holds.ts.
CREATE TABLE IF NOT EXISTS ax_holds (
  id          SERIAL PRIMARY KEY,
  target_kind TEXT NOT NULL CHECK (target_kind IN ('unit','lot','job','order')),
  target_id   INT NOT NULL,
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held','released','scrapped')),
  held_by     TEXT NOT NULL DEFAULT '',
  held_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_by TEXT NOT NULL DEFAULT '',
  released_at TIMESTAMPTZ,
  release_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_holds_target_idx ON ax_holds (target_kind, target_id, status);

-- Dye lot on a raw material lot (yarn is bought by dye lot at some suppliers: confirm with Antex), and the result of the incoming inspection.
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS dye_lot TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_mat_lots ADD COLUMN IF NOT EXISTS inspection TEXT NOT NULL DEFAULT '';     -- '' (not checked) | pass | fail | concession

CREATE TABLE IF NOT EXISTS ax_inspections (
  id         SERIAL PRIMARY KEY,
  lot_id     INT NOT NULL,
  result     TEXT NOT NULL CHECK (result IN ('pass','fail','concession')),
  checks     JSONB NOT NULL DEFAULT '{}'::jsonb,        -- count ok, colour ok, packaging ok, moisture, weight on delivery note vs scale ...
  note       TEXT NOT NULL DEFAULT '',
  by         TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_inspections_lot_idx ON ax_inspections (lot_id);

-- A numeric in-process check with limits (width, stretch, weight per metre ...). Blank product = every product in the department (blank department = all).
CREATE TABLE IF NOT EXISTS ax_qc_specs (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  unit         TEXT NOT NULL DEFAULT '',
  min_v        NUMERIC,
  max_v        NUMERIC,
  dept         TEXT NOT NULL DEFAULT '',
  product_code TEXT NOT NULL DEFAULT '',
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  created_by   TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS ax_qc_readings (
  id         SERIAL PRIMARY KEY,
  spec_id    INT NOT NULL,
  job_id     INT,
  machine    TEXT NOT NULL DEFAULT '',
  value      NUMERIC NOT NULL,
  in_limit   BOOLEAN NOT NULL,
  operator   TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_qc_readings_job_idx ON ax_qc_readings (job_id, at);
CREATE INDEX IF NOT EXISTS ax_qc_readings_spec_idx ON ax_qc_readings (spec_id, at);

-- Non-conformance and corrective action. target_kind/target_id say what it is about (unit, lot, job, order or none).
CREATE TABLE IF NOT EXISTS ax_ncrs (
  id               SERIAL PRIMARY KEY,
  no               TEXT NOT NULL UNIQUE,                  -- NC-00001
  target_kind      TEXT NOT NULL DEFAULT '',
  target_id        INT,
  target_label     TEXT NOT NULL DEFAULT '',
  description      TEXT NOT NULL,
  severity         TEXT NOT NULL DEFAULT 'minor' CHECK (severity IN ('minor','major','critical')),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','action','closed')),
  root_cause       TEXT NOT NULL DEFAULT '',
  action           TEXT NOT NULL DEFAULT '',
  owner            TEXT NOT NULL DEFAULT '',
  due              DATE,
  complaint_id     INT,
  raised_by        TEXT NOT NULL DEFAULT '',
  raised_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_by        TEXT NOT NULL DEFAULT '',
  closed_at        TIMESTAMPTZ,
  close_note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_ncrs_target_idx ON ax_ncrs (target_kind, target_id);

CREATE TABLE IF NOT EXISTS ax_complaints (
  id           SERIAL PRIMARY KEY,
  no           TEXT NOT NULL UNIQUE,                      -- CC-00001
  customer     TEXT NOT NULL,
  order_no     TEXT NOT NULL DEFAULT '',
  unit_label   TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','closed')),
  resolution   TEXT NOT NULL DEFAULT '',
  received_at  DATE NOT NULL DEFAULT CURRENT_DATE,
  raised_by    TEXT NOT NULL DEFAULT '',
  closed_by    TEXT NOT NULL DEFAULT '',
  closed_at    TIMESTAMPTZ
);

-- Round 2 additions: target, frequency and "est." on a check; a reason and non-conformance on a reading; the structured non-conformance fields; complaint outcome; box holds.
ALTER TABLE ax_qc_specs ADD COLUMN IF NOT EXISTS target NUMERIC;
ALTER TABLE ax_qc_specs ADD COLUMN IF NOT EXISTS freq_min INT;                           -- minutes between checks; blank = once per run
ALTER TABLE ax_qc_specs ADD COLUMN IF NOT EXISTS est BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ax_qc_readings ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_qc_readings ADD COLUMN IF NOT EXISTS ncr_id INT;
ALTER TABLE ax_qc_readings ADD COLUMN IF NOT EXISTS sample BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';       -- manual | check | reject | hold | complaint
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS where_at TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS dept TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS product_code TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS order_no TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS preventive TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_ncrs ADD COLUMN IF NOT EXISTS sample BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ax_complaints ADD COLUMN IF NOT EXISTS outcome TEXT NOT NULL DEFAULT '';      -- credit | replace | reject claim
ALTER TABLE ax_complaints ADD COLUMN IF NOT EXISTS sample BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ax_holds ADD COLUMN IF NOT EXISTS parent_hold_id INT;                         -- holds on the units inside a held box point at the box's hold
ALTER TABLE ax_holds ADD COLUMN IF NOT EXISTS sample BOOLEAN NOT NULL DEFAULT FALSE;
