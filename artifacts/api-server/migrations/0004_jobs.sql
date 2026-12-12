-- 0004 jobs (ERP build, phase 2): the job (the orders table) gets Sync's fields, colourways and units per size.
-- Additive only. Safe to run twice. Needs the orders table, which the migration runner makes sure exists first.
--
-- Dates on orders are TEXT (yyyy-mm-dd) like the existing ones, so they sort and compare the same way.

ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_id          TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS style_id             TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS season_id            TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS division_id          TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS department_id        TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS category_id          TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS royalty              TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_po          TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS due_from             TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS due_to               TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS projected_date       TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS production_date      TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS actual_date          TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency             TEXT DEFAULT 'ZAR';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ex_rate              NUMERIC DEFAULT 1;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_by           TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS approved_by          TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS approved_at          TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS job_status           TEXT DEFAULT 'Draft';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS line_ids             JSONB;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS predicted_completion DATE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS predicted_at         TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS prediction           JSONB;
CREATE INDEX IF NOT EXISTS orders_customer_id_idx ON orders (customer_id);
CREATE INDEX IF NOT EXISTS orders_style_id_idx ON orders (style_id);

-- The colours of a job. A job made on the old screens has one.
CREATE TABLE IF NOT EXISTS order_colourways (
  id           BIGSERIAL PRIMARY KEY,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  colourway_id TEXT NOT NULL DEFAULT '',
  colour       TEXT NOT NULL DEFAULT '',
  product_type TEXT NOT NULL DEFAULT '',
  position     INTEGER NOT NULL DEFAULT 0,
  UNIQUE (order_id, colour)
);

-- Units per colour and size. A job made on the old screens has one row with the size ALL, which mirrors its single
-- ordered, cut and dispatched quantities. A job with real sizes has one row per size and its old totals are the sums
-- (orders.ordered_quantity and friends are rewritten from them by om/jobs.ts recomputeOrderTotals).
CREATE TABLE IF NOT EXISTS order_units (
  order_id           INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  order_colourway_id BIGINT  NOT NULL REFERENCES order_colourways(id) ON DELETE CASCADE,
  size               TEXT    NOT NULL,
  ordered            INTEGER NOT NULL DEFAULT 0,
  cut                INTEGER NOT NULL DEFAULT 0,
  online             INTEGER NOT NULL DEFAULT 0,
  offline            INTEGER NOT NULL DEFAULT 0,
  perfects           INTEGER NOT NULL DEFAULT 0,
  rejects            INTEGER NOT NULL DEFAULT 0,
  examined           INTEGER NOT NULL DEFAULT 0,
  packed             INTEGER NOT NULL DEFAULT 0,
  dispatched         INTEGER NOT NULL DEFAULT 0,
  selling_price      NUMERIC(14,2),
  cost_price         NUMERIC(14,2),
  PRIMARY KEY (order_colourway_id, size)
);
CREATE INDEX IF NOT EXISTS order_units_order_idx ON order_units (order_id);

-- Every job that exists now gets its one colourway and one ALL row (the job's current colour and quantities).
INSERT INTO order_colourways (order_id, colour, position)
SELECT id, COALESCE(colour, ''), 0 FROM orders
ON CONFLICT (order_id, colour) DO NOTHING;

INSERT INTO order_units (order_id, order_colourway_id, size, ordered, cut, dispatched)
SELECT o.id, c.id, 'ALL', COALESCE(o.ordered_quantity, 0), COALESCE(o.cut_quantity, 0), COALESCE(o.dispatched_quantity, 0)
FROM orders o JOIN order_colourways c ON c.order_id = o.id AND c.colour = COALESCE(o.colour, '')
ON CONFLICT (order_colourway_id, size) DO NOTHING;
