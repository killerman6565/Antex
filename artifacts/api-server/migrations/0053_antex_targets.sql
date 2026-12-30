-- Targets live in one table (Settings, Targets). A target applies from a day, so last month's report keeps last month's target.
-- scope: factory | dept | group (product or machine group) | machine; scope_key: '' | knitting | SH | KM12. value NULL = "no target of its own from this day".
CREATE TABLE IF NOT EXISTS ax_targets (
  id        SERIAL PRIMARY KEY,
  kind      TEXT NOT NULL,
  scope     TEXT NOT NULL DEFAULT 'factory',
  scope_key TEXT NOT NULL DEFAULT '',
  value     NUMERIC,
  warn      NUMERIC,
  basis     TEXT NOT NULL DEFAULT '',
  est       BOOLEAN NOT NULL DEFAULT TRUE,
  from_day  DATE NOT NULL DEFAULT CURRENT_DATE,
  set_by    TEXT NOT NULL DEFAULT '',
  UNIQUE (kind, scope, scope_key, from_day)
);
