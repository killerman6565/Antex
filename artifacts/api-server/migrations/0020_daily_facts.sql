-- Round R4: figures worked out once and stored, so a screen reads one row instead of working a figure out again.
--   snapshots   a whole answer (the health check, a dashboard, a Today page) kept with the time it was worked out
--   job_facts   one row per job: units through each stage, the prediction, who is holding it up, materials, quality, the stage it is in
--   kpi_daily   one row per day, scope and measure (factory, line, customer, department), the numbers behind every trend chart
--   bundle_day  bundles and units on, off and rejected, per line, job and day, so no screen counts raw bundle scans
CREATE TABLE IF NOT EXISTS snapshots (
  key         TEXT PRIMARY KEY,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ms          INTEGER NOT NULL DEFAULT 0,
  data        JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS job_facts (
  order_id        INTEGER PRIMARY KEY,
  computed_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  stale           BOOLEAN NOT NULL DEFAULT false,
  open            BOOLEAN NOT NULL DEFAULT true,
  units_ordered   INTEGER NOT NULL DEFAULT 0,
  units_cut       INTEGER NOT NULL DEFAULT 0,
  units_online    INTEGER NOT NULL DEFAULT 0,
  units_offline   INTEGER NOT NULL DEFAULT 0,
  units_packed    INTEGER NOT NULL DEFAULT 0,
  units_shipped   INTEGER NOT NULL DEFAULT 0,
  units_rejected  INTEGER NOT NULL DEFAULT 0,
  predicted       DATE,
  days_late       INTEGER,
  cause           TEXT NOT NULL DEFAULT 'none',
  method          TEXT NOT NULL DEFAULT '',
  confidence      TEXT NOT NULL DEFAULT '',
  risk            JSONB,
  stage           TEXT NOT NULL DEFAULT '',
  stage_since     DATE,
  materials_ready BOOLEAN,
  aql_state       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS job_facts_open_idx ON job_facts (open, days_late);
CREATE TABLE IF NOT EXISTS kpi_daily (
  day        TEXT NOT NULL,
  scope      TEXT NOT NULL,
  scope_id   TEXT NOT NULL DEFAULT '',
  metric     TEXT NOT NULL,
  value      NUMERIC,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, scope, scope_id, metric)
);
CREATE INDEX IF NOT EXISTS kpi_daily_metric_idx ON kpi_daily (metric, scope, scope_id, day);
CREATE TABLE IF NOT EXISTS bundle_day (
  day        TEXT NOT NULL,
  line_id    TEXT NOT NULL DEFAULT '',
  order_no   TEXT NOT NULL DEFAULT '',
  bundles    INTEGER NOT NULL DEFAULT 0,
  units      INTEGER NOT NULL DEFAULT 0,
  on_line    INTEGER NOT NULL DEFAULT 0,
  off_line   INTEGER NOT NULL DEFAULT 0,
  perfects   INTEGER NOT NULL DEFAULT 0,
  rejects    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, line_id, order_no)
);
