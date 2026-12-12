-- 0014 maintenance (ERP build, phase 6b): machines (one row per machine, with an asset number), breakdowns, the preventive service schedule and what was done,
-- and moves of a machine between lines. Additive only. Safe to run twice.

CREATE TABLE IF NOT EXISTS machines (
  id              TEXT PRIMARY KEY,
  asset_no        TEXT NOT NULL UNIQUE,
  machine_type_id TEXT NOT NULL DEFAULT '',
  type_name       TEXT NOT NULL DEFAULT '',
  serial          TEXT NOT NULL DEFAULT '',
  line_id         TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'in_service',
  purchased_at    DATE,
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS machines_line_idx ON machines (line_id);
CREATE INDEX IF NOT EXISTS machines_type_idx ON machines (machine_type_id);

CREATE TABLE IF NOT EXISTS breakdowns (
  id           BIGSERIAL PRIMARY KEY,
  br_no        TEXT NOT NULL UNIQUE,
  machine_id   TEXT NOT NULL,
  line_id      TEXT NOT NULL DEFAULT '',
  operator     TEXT NOT NULL DEFAULT '',
  reason_id    TEXT NOT NULL DEFAULT '',
  reported_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  mechanic     TEXT NOT NULL DEFAULT '',
  comment      TEXT NOT NULL DEFAULT '',
  fixed_at     TIMESTAMPTZ,
  minutes_down INTEGER,
  signature    TEXT NOT NULL DEFAULT '',
  downtime_id  BIGINT,
  status       TEXT NOT NULL DEFAULT 'open'
);
CREATE INDEX IF NOT EXISTS breakdowns_machine_idx ON breakdowns (machine_id);
CREATE INDEX IF NOT EXISTS breakdowns_status_idx ON breakdowns (status);

-- A schedule is for a machine type (every machine of that type) or one machine. The next due date is worked out from the last service done.
CREATE TABLE IF NOT EXISTS service_schedule (
  id              BIGSERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  machine_type_id TEXT NOT NULL DEFAULT '',
  machine_id      TEXT NOT NULL DEFAULT '',
  interval_days   INTEGER NOT NULL,
  checklist       JSONB NOT NULL DEFAULT '[]'::jsonb,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS services (
  id               BIGSERIAL PRIMARY KEY,
  machine_id       TEXT NOT NULL,
  schedule_id      BIGINT,
  done_at          DATE NOT NULL,
  by_user          TEXT NOT NULL DEFAULT '',
  checklist_result JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes            TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS services_machine_idx ON services (machine_id, schedule_id);

CREATE TABLE IF NOT EXISTS machine_moves (
  id           BIGSERIAL PRIMARY KEY,
  machine_id   TEXT NOT NULL,
  from_line_id TEXT NOT NULL DEFAULT '',
  to_line_id   TEXT NOT NULL DEFAULT '',
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_user      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS machine_moves_machine_idx ON machine_moves (machine_id);

INSERT INTO reason_codes (id, kind, code, name, position) VALUES
  ('dt_motor',     'downtime', 'MOTOR',     'Motor or clutch fault',        1),
  ('dt_belt',      'downtime', 'BELT',      'Belt broken or slipping',      2),
  ('dt_tension',   'downtime', 'TENSION',   'Thread tension or skipped stitches', 3),
  ('dt_hook',      'downtime', 'HOOK',      'Hook, bobbin case or looper fault', 4),
  ('dt_needle',    'downtime', 'NEEDLE',    'Needle bar or timing fault',   5),
  ('dt_electric',  'downtime', 'ELECTRIC',  'Electrical fault or power supply', 6),
  ('dt_pedal',     'downtime', 'PEDAL',     'Pedal or foot control',        7),
  ('dt_oil',       'downtime', 'OIL',       'Oil leak or lubrication',      8),
  ('dt_other',     'downtime', 'OTHER',     'Other (say what in the comment)', 99)
ON CONFLICT (kind, code) DO NOTHING;
