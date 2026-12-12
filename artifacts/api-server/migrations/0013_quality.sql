-- 0013 quality (ERP build, phase 6a): defects found on bundles by reason, measurements against a style's spec, and AQL audits that can block shipment.
-- Additive only. Safe to run twice. (The QMS's own tables, qms_inspections and the registers, are made by the quality code when it starts.)

CREATE TABLE IF NOT EXISTS bundle_rejects (
  id             BIGSERIAL PRIMARY KEY,
  run_id         INTEGER NOT NULL,
  bundle_no      INTEGER NOT NULL,
  order_id       INTEGER,
  cut_sheet      TEXT NOT NULL DEFAULT '',
  size           TEXT NOT NULL DEFAULT '',
  qty            INTEGER NOT NULL DEFAULT 1,
  reason         TEXT NOT NULL,
  severity       TEXT NOT NULL DEFAULT 'Minor',
  stage          TEXT NOT NULL DEFAULT 'examining',
  disposition    TEXT NOT NULL DEFAULT 'pending',
  operator       TEXT NOT NULL DEFAULT '',
  line_id        TEXT NOT NULL DEFAULT '',
  station        TEXT NOT NULL DEFAULT '',
  found_by       TEXT NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  photo_path     TEXT NOT NULL DEFAULT '',
  rework_minutes NUMERIC(8,2) NOT NULL DEFAULT 0,
  at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bundle_rejects_run_idx ON bundle_rejects (run_id, bundle_no);
CREATE INDEX IF NOT EXISTS bundle_rejects_order_idx ON bundle_rejects (order_id);
CREATE INDEX IF NOT EXISTS bundle_rejects_at_idx ON bundle_rejects (at);

-- One row per point measured; sample_ref groups the points of one garment.
CREATE TABLE IF NOT EXISTS quality_measurements (
  id            BIGSERIAL PRIMARY KEY,
  sample_ref    TEXT NOT NULL DEFAULT '',
  order_id      INTEGER,
  cut_sheet_id  BIGINT,
  style_id      TEXT NOT NULL DEFAULT '',
  size          TEXT NOT NULL DEFAULT '',
  spec_point_id BIGINT,
  spec_name     TEXT NOT NULL DEFAULT '',
  target        NUMERIC(10,2),
  tol_minus     NUMERIC(8,2) NOT NULL DEFAULT 0,
  tol_plus      NUMERIC(8,2) NOT NULL DEFAULT 0,
  value         NUMERIC(10,2) NOT NULL,
  in_tolerance  BOOLEAN NOT NULL DEFAULT TRUE,
  by_user       TEXT NOT NULL DEFAULT '',
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quality_measurements_order_idx ON quality_measurements (order_id);
CREATE INDEX IF NOT EXISTS quality_measurements_style_idx ON quality_measurements (style_id);

CREATE TABLE IF NOT EXISTS aql_audits (
  id          BIGSERIAL PRIMARY KEY,
  audit_no    TEXT NOT NULL UNIQUE,
  order_id    INTEGER,
  ppo_id      BIGINT,
  lot_size    INTEGER NOT NULL,
  aql_major   NUMERIC(4,1) NOT NULL DEFAULT 2.5,
  aql_minor   NUMERIC(4,1) NOT NULL DEFAULT 4,
  sample_size INTEGER NOT NULL,
  ac_major    INTEGER NOT NULL,
  ac_minor    INTEGER NOT NULL,
  critical    INTEGER NOT NULL DEFAULT 0,
  major       INTEGER NOT NULL DEFAULT 0,
  minor       INTEGER NOT NULL DEFAULT 0,
  result      TEXT NOT NULL,
  inspector   TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  photos      JSONB NOT NULL DEFAULT '[]'::jsonb,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aql_audits_order_idx ON aql_audits (order_id);
