-- Antex order to dispatch: customer product codes, job group tags, PO files, delivery details and signature, finished-stock counts, customer status links.
CREATE TABLE IF NOT EXISTS ax_customer_codes (
  id           SERIAL PRIMARY KEY,
  customer     TEXT NOT NULL,
  product_code TEXT NOT NULL,
  alias        TEXT NOT NULL,                                 -- the customer's own code for the product
  UNIQUE (customer, alias)
);
CREATE INDEX IF NOT EXISTS ax_customer_codes_alias_idx ON ax_customer_codes (upper(alias));
ALTER TABLE ax_order_lines ADD COLUMN IF NOT EXISTS group_tag TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_order_lines ADD COLUMN IF NOT EXISTS customer_code TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_jobs ADD COLUMN IF NOT EXISTS group_tag TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS ax_order_files (
  id         SERIAL PRIMARY KEY,
  order_id   INTEGER NOT NULL REFERENCES ax_orders(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  mime       TEXT NOT NULL DEFAULT '',
  size       INTEGER NOT NULL DEFAULT 0,
  data       TEXT NOT NULL,                                   -- base64, at most about 2 MB
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'delivery';   -- delivery | collection
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS vehicle TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS driver TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS signed_by TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS signed_at TIMESTAMPTZ;
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS signature TEXT NOT NULL DEFAULT '';      -- PNG data URL drawn on screen
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS signed_copy_name TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS signed_copy TEXT NOT NULL DEFAULT '';     -- base64 of a scanned signed copy
CREATE TABLE IF NOT EXISTS ax_count_sessions (
  id          SERIAL PRIMARY KEY,
  location    TEXT NOT NULL DEFAULT '',                       -- blank = all finished stock
  status      TEXT NOT NULL DEFAULT 'open',                   -- open | approved | cancelled
  note        TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by TEXT NOT NULL DEFAULT '',
  approved_at TIMESTAMPTZ,
  result      JSONB
);
CREATE TABLE IF NOT EXISTS ax_count_scans (
  session_id INTEGER NOT NULL REFERENCES ax_count_sessions(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  unit_id    INTEGER,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, label)
);
CREATE TABLE IF NOT EXISTS ax_customer_links (
  id         SERIAL PRIMARY KEY,
  customer   TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,                            -- only the hash is kept
  label      TEXT NOT NULL DEFAULT '',
  revoked    BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen  TIMESTAMPTZ
);
ALTER TABLE ax_units ADD COLUMN IF NOT EXISTS customer_code TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_units ADD COLUMN IF NOT EXISTS box_no INTEGER;
ALTER TABLE ax_units ADD COLUMN IF NOT EXISTS box_of INTEGER;
