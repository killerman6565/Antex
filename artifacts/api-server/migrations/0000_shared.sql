-- The few tables Antex shares with the base system it was built from: sign-in roles, the audit trail, document numbers, start-up and daily
-- jobs, the tablet's resend keys and the whole-database backup. A database that was running the base system already has them, and this changes nothing there.
CREATE TABLE IF NOT EXISTS user_roles (
  clerk_user_id TEXT PRIMARY KEY,
  roles         TEXT[] NOT NULL DEFAULT '{}'::text[],
  station_id    TEXT NOT NULL DEFAULT '',
  updated_by    TEXT NOT NULL DEFAULT '',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id        BIGSERIAL PRIMARY KEY,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id   TEXT NOT NULL DEFAULT '',
  user_name TEXT NOT NULL DEFAULT '',
  action    TEXT NOT NULL,
  entity    TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  before    JSONB,
  after     JSONB
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at);
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity, entity_id);
CREATE TABLE IF NOT EXISTS doc_numbers (
  prefix TEXT PRIMARY KEY,
  next   BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS startup_tasks (
  key     TEXT PRIMARY KEY,
  done_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ms      INTEGER NOT NULL DEFAULT 0,
  result  JSONB
);
CREATE TABLE IF NOT EXISTS scheduled_runs (
  key    TEXT PRIMARY KEY,
  day    TEXT NOT NULL,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ms     INTEGER NOT NULL DEFAULT 0,
  result JSONB
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key          TEXT PRIMARY KEY,
  method       TEXT NOT NULL,
  path         TEXT NOT NULL,
  status       INTEGER NOT NULL,
  body         TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT 'application/json',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idempotency_created_idx ON idempotency_keys (created_at);
CREATE TABLE IF NOT EXISTS backups (
  id          BIGSERIAL PRIMARY KEY,
  kind        TEXT NOT NULL DEFAULT 'weekly',
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status      TEXT NOT NULL DEFAULT 'running',
  file_name   TEXT NOT NULL DEFAULT '',
  location    TEXT NOT NULL DEFAULT '',
  bytes       BIGINT NOT NULL DEFAULT 0,
  tables      INTEGER NOT NULL DEFAULT 0,
  rows        BIGINT NOT NULL DEFAULT 0,
  error       TEXT NOT NULL DEFAULT '',
  by_user     TEXT NOT NULL DEFAULT ''
);
