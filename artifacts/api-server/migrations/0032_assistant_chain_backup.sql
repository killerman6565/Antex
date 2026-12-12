-- Round 4: the AI assistant (consent and usage), the value chain map (time allowed in each stage) and backups (a record of each export). Additive only.
CREATE TABLE IF NOT EXISTS assistant_consent (
  id         BIGSERIAL PRIMARY KEY,
  who        TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  version    INTEGER NOT NULL DEFAULT 1,
  revoked_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS assistant_usage (
  id            BIGSERIAL PRIMARY KEY,
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  who           TEXT NOT NULL DEFAULT '',
  model         TEXT NOT NULL DEFAULT '',
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_rand     NUMERIC NOT NULL DEFAULT 0,
  tools         TEXT NOT NULL DEFAULT '',
  question      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS assistant_usage_at_idx ON assistant_usage (at);
CREATE TABLE IF NOT EXISTS value_chain_stages (
  key        TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  position   INTEGER NOT NULL,
  amber_days INTEGER NOT NULL,
  red_days   INTEGER NOT NULL
);
INSERT INTO value_chain_stages (key, label, position, amber_days, red_days) VALUES
  ('not_ordered',   'Not ordered yet',        1, 3, 7),
  ('wait_fabric',   'Waiting for fabric',     2, 7, 14),
  ('wait_trims',    'Waiting for trims',      3, 5, 10),
  ('ready_to_cut',  'Ready to cut',           4, 2, 4),
  ('cutting',       'Cutting',                5, 2, 4),
  ('wait_line',     'Waiting for a line',     6, 2, 5),
  ('sewing',        'Sewing',                 7, 5, 10),
  ('finishing',     'Finishing and checks',   8, 2, 4),
  ('ready_to_ship', 'Ready to ship',          9, 3, 6),
  ('shipped',       'Shipped, not delivered', 10, 7, 14)
ON CONFLICT (key) DO NOTHING;
CREATE TABLE IF NOT EXISTS backups (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'weekly',        -- weekly, manual
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status      TEXT NOT NULL DEFAULT 'running',       -- running, ok, failed
  file_name   TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',              -- storage or server
  bytes       BIGINT NOT NULL DEFAULT 0,
  tables      INTEGER NOT NULL DEFAULT 0,
  rows        BIGINT NOT NULL DEFAULT 0,
  error       TEXT NOT NULL DEFAULT '',
  by_user     TEXT NOT NULL DEFAULT ''
);
