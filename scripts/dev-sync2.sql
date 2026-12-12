-- OM critical path and user tables, so Replit publish keeps them in production.

CREATE TABLE IF NOT EXISTS cp_steps (key TEXT PRIMARY KEY, stem TEXT NOT NULL, name TEXT NOT NULL, lead_days INTEGER NOT NULL DEFAULT 0, critical BOOLEAN NOT NULL DEFAULT TRUE, days_before_dispatch INTEGER, qty_dependent BOOLEAN NOT NULL DEFAULT FALSE, can_skip BOOLEAN NOT NULL DEFAULT FALSE, is_dispatch BOOLEAN NOT NULL DEFAULT FALSE, position INTEGER NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE);

CREATE TABLE IF NOT EXISTS cp_customers (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE);

CREATE TABLE IF NOT EXISTS cp_lines (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE, position INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS cp_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS critical_path_actuals_v2 (order_id TEXT NOT NULL, step_key TEXT NOT NULL, actual_date TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (order_id, step_key));

CREATE TABLE IF NOT EXISTS cp_step_details (order_id TEXT NOT NULL, step_key TEXT NOT NULL, skipped BOOLEAN NOT NULL DEFAULT FALSE, outcome TEXT, fail_reason TEXT, late_reason TEXT, PRIMARY KEY (order_id, step_key));

CREATE TABLE IF NOT EXISTS cp_order_details (order_id TEXT PRIMARY KEY, seal_not_required BOOLEAN NOT NULL DEFAULT FALSE, production_days INTEGER, duration_mode TEXT NOT NULL DEFAULT 'manual');

CREATE TABLE IF NOT EXISTS cp_readiness (order_id TEXT NOT NULL, item TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY (order_id, item));

CREATE TABLE IF NOT EXISTS cp_readiness_override (order_id TEXT PRIMARY KEY, by_user TEXT NOT NULL, reason TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE IF NOT EXISTS cp_template_versions (id SERIAL PRIMARY KEY, steps TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE IF NOT EXISTS cp_order_template (order_id TEXT PRIMARY KEY, version_id INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS cp_attachments (id SERIAL PRIMARY KEY, order_id TEXT NOT NULL, step_key TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BYTEA NOT NULL, uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

CREATE TABLE IF NOT EXISTS users (
        id           SERIAL PRIMARY KEY,
        email        VARCHAR(255) NOT NULL UNIQUE,
        username     VARCHAR(100) NOT NULL,
        password_hash TEXT NOT NULL,
        role         VARCHAR(20) NOT NULL DEFAULT 'user',
        created_at   TIMESTAMP NOT NULL DEFAULT NOW()
      );

CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token       TEXT PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at  TIMESTAMP NOT NULL
      );
