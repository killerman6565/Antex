-- Round R14: planning, sales and operations, and cash. Customer projections that orders draw down, the monthly sales and operations decisions, penalties charged by customers, and saved sourcing
-- comparisons. Freight and duty percentages per supplier. Additive only. Nothing here is posted to the books.
CREATE TABLE IF NOT EXISTS customer_projections (
  id          BIGSERIAL PRIMARY KEY,
  customer_id TEXT NOT NULL,
  style_id    TEXT NOT NULL DEFAULT '',
  month       TEXT NOT NULL,                 -- 2027-02
  qty         INTEGER NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_projections_month_idx ON customer_projections (month, customer_id);
CREATE TABLE IF NOT EXISTS sop_decisions (
  id         BIGSERIAL PRIMARY KEY,
  month      TEXT NOT NULL,
  text       TEXT NOT NULL,
  owner      TEXT NOT NULL DEFAULT '',
  decided_on DATE NOT NULL DEFAULT current_date,
  created_by TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS customer_penalties (
  id           BIGSERIAL PRIMARY KEY,
  order_id     INTEGER NOT NULL,
  customer     TEXT NOT NULL DEFAULT '',
  amount       NUMERIC NOT NULL DEFAULT 0,
  penalty_date DATE NOT NULL DEFAULT current_date,
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_penalties_order_idx ON customer_penalties (order_id);
CREATE TABLE IF NOT EXISTS sourcing_comparisons (
  id          BIGSERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  material    TEXT NOT NULL DEFAULT '',
  inputs      JSONB NOT NULL,
  result      JSONB NOT NULL,
  proposal_id TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS freight_pct NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS duty_pct NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS payment_terms_days INTEGER NOT NULL DEFAULT 30;
