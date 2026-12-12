-- Round R10: asset care. Failure modes per machine type, the operator and failure mode on a breakdown, parts used on a breakdown (cost to the machine), the operator's start-of-shift check,
-- spares with a critical flag and a maximum level, a maintenance budget, and a call for a failed check. Additive only.
CREATE TABLE IF NOT EXISTS failure_modes (
  id              TEXT PRIMARY KEY,
  machine_type_id TEXT NOT NULL,
  symptom         TEXT NOT NULL,
  cause           TEXT NOT NULL DEFAULT '',
  fix             TEXT NOT NULL DEFAULT '',
  severity        INTEGER NOT NULL DEFAULT 3,       -- 1 (nuisance) to 5 (line stops for a day or hurts someone)
  detectability   INTEGER NOT NULL DEFAULT 3,       -- 1 (obvious at once) to 5 (found only when it fails)
  spare_item_id   TEXT NOT NULL DEFAULT '',
  active          BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS failure_modes_type_idx ON failure_modes (machine_type_id);
ALTER TABLE breakdowns ADD COLUMN IF NOT EXISTS failure_mode_id TEXT NOT NULL DEFAULT '';
ALTER TABLE breakdowns ADD COLUMN IF NOT EXISTS operator_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS breakdowns_mode_idx ON breakdowns (failure_mode_id) WHERE failure_mode_id <> '';
CREATE INDEX IF NOT EXISTS breakdowns_operator_idx ON breakdowns (operator_id) WHERE operator_id <> '';
CREATE TABLE IF NOT EXISTS breakdown_parts (
  id           BIGSERIAL PRIMARY KEY,
  breakdown_id BIGINT NOT NULL,
  machine_id   TEXT NOT NULL DEFAULT '',
  item_id      TEXT NOT NULL,
  qty          NUMERIC NOT NULL,
  unit_cost    NUMERIC,
  value        NUMERIC NOT NULL DEFAULT 0,
  txn_id       BIGINT,
  by_user      TEXT NOT NULL DEFAULT '',
  at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS breakdown_parts_bd_idx ON breakdown_parts (breakdown_id);
CREATE INDEX IF NOT EXISTS breakdown_parts_machine_idx ON breakdown_parts (machine_id);
ALTER TABLE items ADD COLUMN IF NOT EXISTS critical BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE items ADD COLUMN IF NOT EXISTS max_level NUMERIC NOT NULL DEFAULT 0;
-- The operator's check at the start of the shift: a few ticks per machine type on the line tablet. A tick that fails raises a call for the mechanic.
CREATE TABLE IF NOT EXISTS machine_check_items (
  id              TEXT PRIMARY KEY,
  machine_type_id TEXT NOT NULL,
  text            TEXT NOT NULL,
  position        INTEGER NOT NULL DEFAULT 0,
  active          BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS machine_checks (
  id              BIGSERIAL PRIMARY KEY,
  day             TEXT NOT NULL,
  line_id         TEXT NOT NULL,
  machine_type_id TEXT NOT NULL,
  item_id         TEXT NOT NULL,
  ok              BOOLEAN NOT NULL,
  note            TEXT NOT NULL DEFAULT '',
  by_user         TEXT NOT NULL DEFAULT '',
  at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS machine_checks_day_idx ON machine_checks (day, line_id);
CREATE TABLE IF NOT EXISTS maintenance_budget (
  month        TEXT PRIMARY KEY,                    -- 2026-11
  amount       NUMERIC NOT NULL DEFAULT 0,
  labour_rate  NUMERIC NOT NULL DEFAULT 0           -- rand an hour for mechanic time, to cost a breakdown
);
ALTER TABLE service_schedule ADD COLUMN IF NOT EXISTS interval_hours INTEGER;
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('machine_check_failed', 'Start-of-shift check failed', 'mechanic', 15, 240, 'supervisor', 'person', '', 8)
ON CONFLICT (key) DO NOTHING;
