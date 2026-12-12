-- 0001 foundation (ERP build, phase 0): roles, kiosk stations, audit log, attachments, reason lists, document numbers, health thresholds.
-- Additive only. Safe to run twice.

-- Roles beyond Clerk's admin/standard. One row per Clerk user. station_id ties a shared tablet sign-in to one station.
CREATE TABLE IF NOT EXISTS user_roles (
  clerk_user_id TEXT PRIMARY KEY,
  roles         TEXT[] NOT NULL DEFAULT '{}',
  station_id    TEXT NOT NULL DEFAULT '',
  updated_by    TEXT NOT NULL DEFAULT '',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tablet stations: a line, the cutting table, examining, packing, the gate.
CREATE TABLE IF NOT EXISTS stations (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'line',
  line_id      TEXT NOT NULL DEFAULT '',
  warehouse_id TEXT NOT NULL DEFAULT '',
  active       BOOLEAN NOT NULL DEFAULT TRUE
);

-- Who changed what. before and after hold the record as it was and as it became.
CREATE TABLE IF NOT EXISTS audit_log (
  id        BIGSERIAL PRIMARY KEY,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id   TEXT NOT NULL DEFAULT '',
  user_name TEXT NOT NULL DEFAULT '',
  action    TEXT NOT NULL,
  entity    TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before    JSONB,
  after     JSONB
);
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity, entity_id);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at);

-- Files attached to any record (job, PO, style, invoice ...). The file itself is in object storage; this row points at it.
CREATE TABLE IF NOT EXISTS attachments (
  id          BIGSERIAL PRIMARY KEY,
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  filename    TEXT NOT NULL,
  mime        TEXT NOT NULL DEFAULT '',
  size        BIGINT NOT NULL DEFAULT 0,
  object_path TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT '',
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_entity_idx ON attachments (entity, entity_id);

-- One home for every list of reasons: late, lost time, defect, reject, recut, downtime, adjustment, return, dispute, date change, lost quote.
-- flags holds what a kind needs, for example {"offStandard": true} on a lost-time reason. The older lists keep working where they are.
CREATE TABLE IF NOT EXISTS reason_codes (
  id       TEXT PRIMARY KEY,
  kind     TEXT NOT NULL,
  code     TEXT NOT NULL,
  name     TEXT NOT NULL,
  flags    JSONB NOT NULL DEFAULT '{}'::jsonb,
  position INTEGER NOT NULL DEFAULT 0,
  active   BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (kind, code)
);

-- Next number for each document type (PO-00001, SO-00001 ...). Taken with an upsert so two people never get the same number.
CREATE TABLE IF NOT EXISTS doc_numbers (
  prefix TEXT PRIMARY KEY,
  next   BIGINT NOT NULL DEFAULT 1
);
INSERT INTO doc_numbers (prefix) VALUES
  ('PO'), ('PPO'), ('SO'), ('CS'), ('REQ'), ('GRV'), ('RTV'), ('ADJ'), ('GRN-F'), ('PK'), ('DN'), ('INV'), ('CRN'), ('SINV'), ('SCRN'), ('CI'), ('BR')
ON CONFLICT (prefix) DO NOTHING;

-- When a number on the management health check turns amber or red. direction 'down' means lower is worse (efficiency, OTIF); 'up' means higher is worse (DHU).
CREATE TABLE IF NOT EXISTS health_thresholds (
  area      TEXT NOT NULL,
  metric    TEXT NOT NULL,
  amber     NUMERIC NOT NULL,
  red       NUMERIC NOT NULL,
  direction TEXT NOT NULL DEFAULT 'down',
  PRIMARY KEY (area, metric)
);
INSERT INTO health_thresholds (area, metric, amber, red, direction) VALUES
  ('sales', 'otif_pct', 90, 80, 'down'),
  ('production', 'efficiency_on_standard_pct', 55, 45, 'down'),
  ('production', 'absenteeism_pct', 8, 12, 'up'),
  ('quality', 'dhu', 5, 10, 'up'),
  ('quality', 'reject_pct', 3, 6, 'up'),
  ('materials', 'ledger_difference_pct', 1, 3, 'up'),
  ('maintenance', 'downtime_pct', 3, 6, 'up'),
  ('finance', 'ar_over_60_pct', 10, 20, 'up')
ON CONFLICT (area, metric) DO NOTHING;
