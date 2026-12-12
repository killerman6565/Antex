-- A bill line can be allocated to somewhere other than an order: a utility (electricity, water and so on, which then also becomes a meter reading with its cost),
-- or an overhead such as rent, insurance or repairs. Additive only.
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS alloc_kind     TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS alloc_meter_id BIGINT;
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS alloc_usage    NUMERIC;
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS alloc_from     TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS alloc_to       TEXT NOT NULL DEFAULT '';
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS reading_id     BIGINT;
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS waste_id       BIGINT;
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS alloc_text     TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS invoice_lines_alloc_idx ON invoice_lines (alloc_kind) WHERE alloc_kind <> '';
