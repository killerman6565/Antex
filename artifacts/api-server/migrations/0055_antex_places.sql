-- Stock places. Durban is kept by scanning every box (ax_units). A place run by someone else, such as the agent in
-- Cape Town, is kept by quantity: a list of moves (plus is in, minus is out) for each product.
CREATE TABLE IF NOT EXISTS ax_warehouses (
  key    TEXT PRIMARY KEY,
  name   TEXT NOT NULL,
  mode   TEXT NOT NULL DEFAULT 'quantity',      -- scan | quantity
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort   INTEGER NOT NULL DEFAULT 0
);
INSERT INTO ax_warehouses (key, name, mode, sort) VALUES ('durban', 'Durban', 'scan', 0), ('capetown', 'Cape Town', 'quantity', 1) ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS ax_stock_moves (
  id           SERIAL PRIMARY KEY,
  warehouse    TEXT NOT NULL REFERENCES ax_warehouses(key),
  product_code TEXT NOT NULL,
  qty          NUMERIC NOT NULL,
  unit         TEXT NOT NULL DEFAULT 'm',
  kind         TEXT NOT NULL,                   -- transfer_in | despatch | return | count | cancel
  dispatch_id  INTEGER,
  day          DATE NOT NULL,
  reason       TEXT NOT NULL DEFAULT '',
  who          TEXT NOT NULL DEFAULT '',
  at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_stock_moves_stock_idx ON ax_stock_moves (warehouse, product_code);
CREATE INDEX IF NOT EXISTS ax_stock_moves_note_idx ON ax_stock_moves (dispatch_id);

ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS to_warehouse TEXT NOT NULL DEFAULT '';       -- where a transfer note took the goods
CREATE UNIQUE INDEX IF NOT EXISTS ax_dispatches_their_ref_idx ON ax_dispatches (warehouse, upper(their_ref)) WHERE their_ref <> '' AND cancelled_at IS NULL;
