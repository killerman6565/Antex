-- Round R15: the customer portal. Off by default, switched on per customer. The portal reads only what is published to it: the status and expected date the merchandiser confirmed, approvals asked for,
-- messages, and the shipments of the customer's own orders. Additive only.
CREATE TABLE IF NOT EXISTS portal_access (
  customer_id     TEXT PRIMARY KEY,
  enabled         BOOLEAN NOT NULL DEFAULT FALSE,
  auto_publish_days INTEGER NOT NULL DEFAULT 0,        -- 0 = the merchandiser publishes by hand; N = publish the prediction once it has been stable N days
  show_stock      BOOLEAN NOT NULL DEFAULT FALSE,
  show_invoices   BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS portal_users (
  id          BIGSERIAL PRIMARY KEY,
  customer_id TEXT NOT NULL,
  email       TEXT NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (email)
);
CREATE TABLE IF NOT EXISTS portal_publish (
  order_id      INTEGER PRIMARY KEY,
  status        TEXT NOT NULL DEFAULT 'on_track',     -- on_track, at_risk, late
  expected_date TEXT NOT NULL DEFAULT '',
  reason        TEXT NOT NULL DEFAULT '',             -- from the short customer-facing list
  hidden        BOOLEAN NOT NULL DEFAULT FALSE,
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_by  TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS portal_approvals (
  id          BIGSERIAL PRIMARY KEY,
  order_id    INTEGER NOT NULL,
  customer_id TEXT NOT NULL,
  kind        TEXT NOT NULL,                          -- sample, lab dip, size set, artwork, trims
  step_key    TEXT NOT NULL DEFAULT '',               -- the critical path step the approval date is written to
  needed_by   TEXT NOT NULL DEFAULT '',
  effect      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'waiting',        -- waiting, approved, comment
  comment     TEXT NOT NULL DEFAULT '',
  decided_at  TIMESTAMPTZ,
  decided_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS portal_approvals_customer_idx ON portal_approvals (customer_id, status);
CREATE TABLE IF NOT EXISTS portal_messages (
  id          BIGSERIAL PRIMARY KEY,
  order_id    INTEGER NOT NULL,
  customer_id TEXT NOT NULL,
  direction   TEXT NOT NULL,                          -- in (from the customer), out (reply)
  body        TEXT NOT NULL,
  by_user     TEXT NOT NULL DEFAULT '',
  call_id     BIGINT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_messages_order_idx ON portal_messages (order_id, id);
CREATE TABLE IF NOT EXISTS portal_share_links (
  token_hash  TEXT PRIMARY KEY,                       -- a hash: the link itself is shown once and never stored
  customer_id TEXT NOT NULL,
  order_id    INTEGER,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked     BOOLEAN NOT NULL DEFAULT FALSE,
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS portal_audit (
  id          BIGSERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  customer_id TEXT NOT NULL DEFAULT '',
  who         TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  order_id    INTEGER,
  detail      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS portal_audit_customer_idx ON portal_audit (customer_id, at DESC);
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('customer_question', 'A customer asked about an order', 'merchandiser', 120, 1440, 'management', 'person', '', 22),
  ('portal_update_due', 'Tell the customer this job is at risk', 'merchandiser', 240, 2880, 'management', 'rule', '', 23)
ON CONFLICT (key) DO NOTHING;
