-- Start-up work that only has to happen once (backfills, index builds) and scheduled work that must happen once a day however many servers are running or asleep.
-- startup_tasks: a task that finished is not run again at the next start. scheduled_runs: the last day a scheduled job ran, so a server that wakes late catches up
-- and two servers never both run it.
CREATE TABLE IF NOT EXISTS startup_tasks (
  key      TEXT PRIMARY KEY,
  done_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ms       INTEGER NOT NULL DEFAULT 0,
  result   JSONB
);
CREATE TABLE IF NOT EXISTS scheduled_runs (
  key      TEXT PRIMARY KEY,
  day      TEXT NOT NULL,
  ran_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ms       INTEGER NOT NULL DEFAULT 0,
  result   JSONB
);
