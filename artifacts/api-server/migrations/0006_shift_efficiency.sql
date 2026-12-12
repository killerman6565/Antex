-- 0006 shift and efficiency (ERP build, phase 3): minutes missed per operator, the minutes behind each day's efficiency, downtime captured at the line.
-- Additive only. Safe to run twice. Needs robot_attendance and robot_dash_daily, which the migration runner makes sure exist first.

-- Minutes an operator was not at work on a day they were marked late (or left early); absent, leave and training count as a whole day without this.
ALTER TABLE robot_attendance ADD COLUMN IF NOT EXISTS minutes_missed INTEGER NOT NULL DEFAULT 0;

-- What the efficiency of a line-day is made of, in operator minutes: present at work, lost for reasons outside the line's control, the shift
-- minutes of the hours that were scored, and where the present figure came from (attendance = the roll call, run = the headcount in Line
-- setup, empty = a row from before this existed). Efficiency on standard = earned / (present - off standard); gross = earned / present.
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS present_minutes      NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS off_standard_minutes NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS shift_minutes        NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS scored_minutes       NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS present_source       TEXT    NOT NULL DEFAULT '';

-- End of shift's lost time row says whether a supervisor has been through it. A row made by stoppages captured at the line starts unreviewed, so
-- the page does not call End of shift done before anyone has looked. Rows that exist already were typed by a person, so they count as reviewed.
ALTER TABLE robot_losses ADD COLUMN IF NOT EXISTS reviewed BOOLEAN NOT NULL DEFAULT TRUE;

-- Stoppages captured at the line (waiting for work, machine down, no trims, quality hold) with a start and a stop. The minutes flow into the
-- day's lost time (robot_losses) so End of shift arrives filled in. reason holds the lost-time reason's name (the lists move onto
-- reason_codes later; reason_id is kept for then). breakdown_id will point at a Maintenance breakdown (phase 6b).
CREATE TABLE IF NOT EXISTS robot_downtime (
  id                BIGSERIAL PRIMARY KEY,
  day               TEXT NOT NULL,
  line_id           TEXT NOT NULL,
  station_id        TEXT NOT NULL DEFAULT '',
  reason            TEXT NOT NULL,
  reason_id         TEXT NOT NULL DEFAULT '',
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at          TIMESTAMPTZ,
  minutes           NUMERIC NOT NULL DEFAULT 0,
  operators_affected INTEGER NOT NULL DEFAULT 0,
  breakdown_id      BIGINT,
  note              TEXT NOT NULL DEFAULT '',
  by_user           TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS robot_downtime_day_idx ON robot_downtime (day, line_id);
CREATE INDEX IF NOT EXISTS robot_downtime_open_idx ON robot_downtime (line_id) WHERE ended_at IS NULL;
