-- The nightly "does it all add up": one row for each run, with what it found.
CREATE TABLE IF NOT EXISTS ax_health_runs (
  id       SERIAL PRIMARY KEY,
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  problems INTEGER NOT NULL DEFAULT 0,          -- how many checks found something
  findings JSONB NOT NULL DEFAULT '[]'::jsonb
);
