-- Phase 7b: CMT operations (work sent to a contractor and what comes back), invoices in and out with their lines, payments, and the matching settings.
-- Additive only. Document numbers (CMT-, CMTI-, CMTR-, INV-, CN-, BILL-, PAY-) come from doc_numbers.

-- A CMT operation is one job sent to one contractor for one operation at an agreed rate per unit.
CREATE TABLE IF NOT EXISTS cmt_operations (
  id            BIGSERIAL PRIMARY KEY,
  op_no         TEXT NOT NULL UNIQUE,
  order_id      INTEGER NOT NULL,
  vendor_id     TEXT NOT NULL,
  operation     TEXT NOT NULL DEFAULT 'full_cmt',        -- sew, embroidery, print, wash, full_cmt
  rate_per_unit NUMERIC(14,4) NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'ZAR',
  agreed_qty    INTEGER NOT NULL DEFAULT 0,
  due_day       DATE,
  status        TEXT NOT NULL DEFAULT 'open',            -- open, issued, part_returned, closed, cancelled
  smv           NUMERIC(8,3),
  ppo_id        INTEGER,
  notes         TEXT NOT NULL DEFAULT '',
  created_by    TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cmt_operations_order_idx ON cmt_operations (order_id);
CREATE INDEX IF NOT EXISTS cmt_operations_vendor_idx ON cmt_operations (vendor_id);

-- One issue note or return note. Units go by size (cut work out, made garments back); materials go from a trim lot and are on the ledger as stock at the contractor.
CREATE TABLE IF NOT EXISTS cmt_movements (
  id         BIGSERIAL PRIMARY KEY,
  cmt_op_id  BIGINT NOT NULL,
  kind       TEXT NOT NULL,                              -- issue, return
  doc_no     TEXT NOT NULL UNIQUE,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_user    TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  signed_by  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS cmt_movements_op_idx ON cmt_movements (cmt_op_id);
CREATE TABLE IF NOT EXISTS cmt_movement_lines (
  id             BIGSERIAL PRIMARY KEY,
  movement_id    BIGINT NOT NULL,
  size           TEXT NOT NULL DEFAULT '',
  qty            INTEGER NOT NULL DEFAULT 0,             -- issued, or returned (perfects + rejects)
  perfects       INTEGER NOT NULL DEFAULT 0,
  rejects        INTEGER NOT NULL DEFAULT 0,
  reject_reasons JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS cmt_movement_lines_mv_idx ON cmt_movement_lines (movement_id);
CREATE TABLE IF NOT EXISTS cmt_movement_items (
  id          BIGSERIAL PRIMARY KEY,
  movement_id BIGINT NOT NULL,
  lot_id      BIGINT NOT NULL,
  item_id     TEXT NOT NULL,
  qty         NUMERIC(14,3) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS cmt_movement_items_mv_idx ON cmt_movement_items (movement_id);

-- Invoices out (customer), in (vendor, contractor) and their credit notes. Credit notes carry positive amounts and reduce the balance of the invoice they are against.
CREATE TABLE IF NOT EXISTS invoices (
  id                BIGSERIAL PRIMARY KEY,
  inv_no            TEXT NOT NULL UNIQUE,
  direction         TEXT NOT NULL,                       -- out, in
  kind              TEXT NOT NULL,                       -- customer, customer_credit, vendor, vendor_credit, contractor
  counterparty_type TEXT NOT NULL DEFAULT '',            -- customer, vendor
  counterparty_id   TEXT NOT NULL DEFAULT '',
  order_id          INTEGER,
  shipment_id       BIGINT,
  cmt_op_id         BIGINT,
  po_id             BIGINT,
  against_id        BIGINT,                              -- the invoice a credit note is against
  date              DATE NOT NULL,
  due_date          DATE,
  terms_days        INTEGER NOT NULL DEFAULT 0,
  currency          TEXT NOT NULL DEFAULT 'ZAR',
  ex_rate           NUMERIC(14,6) NOT NULL DEFAULT 1,
  subtotal          NUMERIC(16,2) NOT NULL DEFAULT 0,
  vat               NUMERIC(16,2) NOT NULL DEFAULT 0,
  total             NUMERIC(16,2) NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'issued',      -- issued, matched, disputed, approved, part_paid, paid, void
  dispute_reason_id TEXT NOT NULL DEFAULT '',
  dispute_note      TEXT NOT NULL DEFAULT '',
  reference         TEXT NOT NULL DEFAULT '',            -- customer PO, or the supplier's own invoice number
  approved_by       TEXT NOT NULL DEFAULT '',
  approved_at       TIMESTAMPTZ,
  exported_at       TIMESTAMPTZ,
  accounting_ref    TEXT NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',
  created_by        TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_counterparty_idx ON invoices (counterparty_type, counterparty_id);
CREATE INDEX IF NOT EXISTS invoices_shipment_idx ON invoices (shipment_id);
CREATE INDEX IF NOT EXISTS invoices_status_idx ON invoices (direction, status);
-- a supplier's own invoice number is unique for that supplier
CREATE UNIQUE INDEX IF NOT EXISTS invoices_supplier_ref_idx ON invoices (counterparty_id, lower(reference)) WHERE direction = 'in' AND kind IN ('vendor','contractor') AND status <> 'void' AND reference <> '';

CREATE TABLE IF NOT EXISTS invoice_lines (
  id          BIGSERIAL PRIMARY KEY,
  invoice_id  BIGINT NOT NULL,
  line_no     INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  sku_id      TEXT NOT NULL DEFAULT '',
  item_id     TEXT NOT NULL DEFAULT '',
  qty         NUMERIC(14,3) NOT NULL DEFAULT 0,
  uom         TEXT NOT NULL DEFAULT 'each',
  unit_price  NUMERIC(14,4) NOT NULL DEFAULT 0,
  vat_code    TEXT NOT NULL DEFAULT 'S15',               -- S15 standard 15%, Z0 zero rated, EX exempt
  amount      NUMERIC(16,2) NOT NULL DEFAULT 0,
  so_line_id  BIGINT,
  po_line_id  BIGINT,
  cmt_op_id   BIGINT,
  credits_line_id BIGINT,                                -- on a credit note: the invoice line it credits
  exp_qty     NUMERIC(14,3),                             -- what matching expected (received, or returned perfects, less already invoiced)
  exp_price   NUMERIC(14,4),                             -- the PO price or the CMT rate
  match_note  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS invoice_lines_invoice_idx ON invoice_lines (invoice_id);

CREATE TABLE IF NOT EXISTS payments (
  id          BIGSERIAL PRIMARY KEY,
  pay_no      TEXT NOT NULL UNIQUE,
  invoice_id  BIGINT NOT NULL,
  date        DATE NOT NULL,
  amount      NUMERIC(16,2) NOT NULL,
  method      TEXT NOT NULL DEFAULT 'eft',
  reference   TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_invoice_idx ON payments (invoice_id);

-- How far an invoice may differ from what was expected before it is held as disputed.
CREATE TABLE IF NOT EXISTS finance_settings (
  key   TEXT PRIMARY KEY,
  value NUMERIC(10,3) NOT NULL
);
INSERT INTO finance_settings (key, value) VALUES ('price_tolerance_pct', 1), ('qty_tolerance_pct', 0) ON CONFLICT DO NOTHING;

-- Why an invoice in is held: the matching sets one of these, or the clerk chooses.
INSERT INTO reason_codes (id, kind, code, name, position) VALUES
  ('dsp_price',   'invoice_dispute', 'PRICE',   'Price higher than the order',  20),
  ('dsp_qty',     'invoice_dispute', 'QTY',     'Quantity more than received',  21),
  ('dsp_notrcvd', 'invoice_dispute', 'NOTRCVD', 'Nothing received against it',  22),
  ('dsp_rate',    'invoice_dispute', 'RATE',    'Rate higher than agreed',      23),
  ('dsp_dup',     'invoice_dispute', 'DUP',     'Possible duplicate',           24),
  ('dsp_other',   'invoice_dispute', 'OTHER',   'Other (say what in the note)', 25)
ON CONFLICT (kind, code) DO NOTHING;
