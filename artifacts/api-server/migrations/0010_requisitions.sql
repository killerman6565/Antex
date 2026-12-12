-- 0010 requisitions (ERP build, phase 5b): a request to the store for materials or trims for a job or cut sheet, and what was picked, issued and returned.
-- Used by the Trims module now and by cutting (phase 5c) for fabric. Additive only. Safe to run twice.

CREATE TABLE IF NOT EXISTS requisitions (
  id                BIGSERIAL PRIMARY KEY,
  req_no            TEXT NOT NULL UNIQUE,
  kind              TEXT NOT NULL DEFAULT 'trim',
  cut_sheet_id      BIGINT,
  order_id          INTEGER,
  sales_order_id    BIGINT,
  from_warehouse_id TEXT NOT NULL DEFAULT 'TRIM',
  to_location       TEXT NOT NULL DEFAULT '',
  status            TEXT NOT NULL DEFAULT 'open',
  requested_by      TEXT NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at         TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS requisitions_order_idx ON requisitions (order_id);
CREATE INDEX IF NOT EXISTS requisitions_status_idx ON requisitions (status);

CREATE TABLE IF NOT EXISTS requisition_lines (
  id              BIGSERIAL PRIMARY KEY,
  requisition_id  BIGINT NOT NULL REFERENCES requisitions(id) ON DELETE CASCADE,
  item_id         TEXT NOT NULL DEFAULT '',
  sku_id          TEXT NOT NULL DEFAULT '',
  qty_required    NUMERIC(14,3) NOT NULL DEFAULT 0,
  qty_picked      NUMERIC(14,3) NOT NULL DEFAULT 0,
  qty_issued      NUMERIC(14,3) NOT NULL DEFAULT 0,
  qty_returned    NUMERIC(14,3) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS requisition_lines_req_idx ON requisition_lines (requisition_id);
