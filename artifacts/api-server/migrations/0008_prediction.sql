-- 0008 prediction (ERP build, phase 4b): a record of every prediction made (so accuracy can be measured against what really happened)
-- and the changeovers between jobs on a line. Additive only. Safe to run twice.

CREATE TABLE IF NOT EXISTS prediction_log (
  id         BIGSERIAL PRIMARY KEY,
  order_id   INTEGER NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  predicted  DATE,
  method     TEXT NOT NULL DEFAULT '',
  confidence TEXT NOT NULL DEFAULT '',
  cause      TEXT NOT NULL DEFAULT 'none',
  days_late  INTEGER NOT NULL DEFAULT 0,
  inputs     JSONB
);
CREATE INDEX IF NOT EXISTS prediction_log_order_idx ON prediction_log (order_id, at);

-- One row per changeover: the line stops one style and starts another. Minutes lost also flow into End of shift as a "Style changeover" stoppage.
CREATE TABLE IF NOT EXISTS line_changes (
  id               BIGSERIAL PRIMARY KEY,
  line_id          TEXT NOT NULL,
  day              TEXT NOT NULL,
  from_order_id    TEXT NOT NULL DEFAULT '',
  to_order_id      TEXT NOT NULL DEFAULT '',
  planned_start    TEXT NOT NULL DEFAULT '',
  actual_start     TEXT NOT NULL DEFAULT '',
  first_bundle_off TEXT NOT NULL DEFAULT '',
  reached_70_at    TEXT NOT NULL DEFAULT '',
  minutes_lost     INTEGER NOT NULL DEFAULT 0,
  reason_id        TEXT NOT NULL DEFAULT '',
  note             TEXT NOT NULL DEFAULT '',
  created          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS line_changes_line_idx ON line_changes (line_id, day);
