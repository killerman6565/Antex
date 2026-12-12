-- Round R11: flow. The bundle verbs (reject with a reason, split, lost, reissue) are logged as events; a bundle can be lost or split; each line has a minimum and maximum of cut work
-- waiting (a pull signal without cards); and the changeover readiness rule raises a call. Additive only.
CREATE TABLE IF NOT EXISTS bundle_events (
  id        BIGSERIAL PRIMARY KEY,
  run_id    INTEGER NOT NULL,
  no        INTEGER NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind      TEXT NOT NULL,               -- reject, split, lost, reissue
  qty       INTEGER NOT NULL DEFAULT 0,
  to_no     INTEGER,
  reason    TEXT NOT NULL DEFAULT '',
  note      TEXT NOT NULL DEFAULT '',
  by_user   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS bundle_events_run_idx ON bundle_events (run_id, no);
ALTER TABLE bundles ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';   -- active, lost
ALTER TABLE bundles ADD COLUMN IF NOT EXISTS split_of INTEGER;
ALTER TABLE bundles ADD COLUMN IF NOT EXISTS reissued INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS flow_limits (
  line_id    TEXT PRIMARY KEY,
  min_units  INTEGER NOT NULL DEFAULT 0,
  max_units  INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('changeover_not_ready', 'Tomorrow''s style change is not ready', 'planner', 120, 1440, 'management', 'rule', '', 17),
  ('flow_low',             'Line is short of cut work',             'cutting', 30, 240, 'supervisor', 'rule', '', 18)
ON CONFLICT (key) DO NOTHING;
