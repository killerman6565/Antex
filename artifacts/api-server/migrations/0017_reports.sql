-- Phase 8: the costing proposal a job was priced from, frozen after-costing snapshots, and saved report views.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS proposal_id TEXT;

CREATE TABLE IF NOT EXISTS job_costing_snapshots (
  id        BIGSERIAL PRIMARY KEY,
  order_id  INTEGER NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  taken_by  TEXT NOT NULL DEFAULT '',
  note      TEXT NOT NULL DEFAULT '',
  data      JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS job_costing_snapshots_order_idx ON job_costing_snapshots (order_id, at);

-- A saved view of a report: the filters, sort, grouping and chosen columns. Private to its owner unless shared.
CREATE TABLE IF NOT EXISTS report_views (
  id          BIGSERIAL PRIMARY KEY,
  report_key  TEXT NOT NULL,
  name        TEXT NOT NULL,
  owner       TEXT NOT NULL DEFAULT '',
  shared      BOOLEAN NOT NULL DEFAULT FALSE,
  state       JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS report_views_key_idx ON report_views (report_key);
