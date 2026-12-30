-- The time between the old job ending and the first good metre of the next one, on one machine. One row for each changeover, kept apart
-- from the stops so that no minute is counted twice.

-- When the job first became something the machine could change to. The changeover clock never starts before this: with no next job
-- planned there is nothing to change to, and that time is "no work planned", not a changeover.
ALTER TABLE ax_jobs ADD COLUMN IF NOT EXISTS ready_at TIMESTAMPTZ;
UPDATE ax_jobs SET ready_at = created_at WHERE ready_at IS NULL AND machine <> '' AND status IN ('planned', 'ready', 'running', 'stopped');

CREATE OR REPLACE FUNCTION ax_job_ready() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.machine = '' OR NEW.status = 'draft' THEN
    NEW.ready_at := NULL;
  ELSIF NEW.status IN ('planned', 'ready', 'running', 'stopped') AND (NEW.ready_at IS NULL OR (TG_OP = 'UPDATE' AND OLD.machine IS DISTINCT FROM NEW.machine)) THEN
    NEW.ready_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ax_job_ready_trg ON ax_jobs;
CREATE TRIGGER ax_job_ready_trg BEFORE INSERT OR UPDATE ON ax_jobs FOR EACH ROW EXECUTE FUNCTION ax_job_ready();

CREATE TABLE IF NOT EXISTS ax_changeovers (
  id            SERIAL PRIMARY KEY,
  machine       TEXT NOT NULL,
  lane          INTEGER NOT NULL DEFAULT 1,
  heads         INTEGER NOT NULL DEFAULT 1,
  dept          TEXT NOT NULL DEFAULT '',
  from_job      INTEGER,
  to_job        INTEGER,
  from_product  TEXT NOT NULL DEFAULT '',
  to_product    TEXT NOT NULL DEFAULT '',
  size          TEXT NOT NULL DEFAULT '',          -- small | medium | big | restart (the same product again)
  ended_at      TIMESTAMPTZ NOT NULL,              -- the clock started
  setup_at      TIMESTAMPTZ,                       -- somebody started the set-up
  first_good_at TIMESTAMPTZ,                       -- set-up signed or first metres booked; NULL while it is still going
  waiting_min   NUMERIC,                           -- working minutes, breakdowns taken out
  setup_min     NUMERIC,
  total_min     NUMERIC,                           -- the whole of it; waiting and setting up are NULL when nobody recorded the set-up start
  target_min    NUMERIC,
  setter        TEXT NOT NULL DEFAULT '',
  reason        TEXT NOT NULL DEFAULT '',          -- asked when it runs half as long again as the target
  stop_id       INTEGER,                           -- the "Changeover" stop the operator pressed, if there was one
  source        TEXT NOT NULL DEFAULT 'tablet'
);
CREATE INDEX IF NOT EXISTS ax_changeovers_machine_idx ON ax_changeovers (machine, ended_at);
CREATE UNIQUE INDEX IF NOT EXISTS ax_changeovers_open_idx ON ax_changeovers (machine, lane) WHERE first_good_at IS NULL;

-- The five reasons on the tablet, kept with the other reasons so the office can change them.
INSERT INTO ax_reasons (kind, dept, name, sort) VALUES
  ('changeover', '', 'Waiting for a setter', 1), ('changeover', '', 'Waiting for yarn or a beam', 2), ('changeover', '', 'Set-up trouble, adjusting', 3),
  ('changeover', '', 'Machine fault', 4), ('changeover', '', 'Other', 5)
ON CONFLICT DO NOTHING;
