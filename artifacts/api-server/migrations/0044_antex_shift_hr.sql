-- 0044 Antex platform: shift report and huddle, skills, attendance, roster, factory calendar, server backups, scheduled reports. Additive only. Safe to run twice.

-- Handover notes written by a supervisor at the end of a shift.
CREATE TABLE IF NOT EXISTS ax_shift_notes (
  id     SERIAL PRIMARY KEY,
  day    DATE NOT NULL,
  shift  TEXT NOT NULL DEFAULT '',
  dept   TEXT NOT NULL DEFAULT '',
  kind   TEXT NOT NULL DEFAULT 'note',                -- note | issue | safety
  text   TEXT NOT NULL,
  by     TEXT NOT NULL DEFAULT '',
  at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_shift_notes_day_idx ON ax_shift_notes (day);

-- A shift report that a supervisor signed off: the numbers as they were at that moment, so a later change does not rewrite history.
CREATE TABLE IF NOT EXISTS ax_shift_reports (
  id      SERIAL PRIMARY KEY,
  day     DATE NOT NULL,
  dept    TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  data    JSONB NOT NULL DEFAULT '{}'::jsonb,
  by      TEXT NOT NULL DEFAULT '',
  at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_shift_reports_day_idx ON ax_shift_reports (day);

-- Actions agreed at the morning huddle.
CREATE TABLE IF NOT EXISTS ax_huddle_actions (
  id       SERIAL PRIMARY KEY,
  day      DATE NOT NULL,
  dept     TEXT NOT NULL DEFAULT '',
  text     TEXT NOT NULL,
  owner    TEXT NOT NULL DEFAULT '',
  due      DATE,
  status   TEXT NOT NULL DEFAULT 'open',              -- open | done
  by       TEXT NOT NULL DEFAULT '',
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ax_huddle_actions_status_idx ON ax_huddle_actions (status, due);

-- Skills matrix: what each person can do, from 0 (cannot) to 4 (can train others).
CREATE TABLE IF NOT EXISTS ax_skills (
  id     SERIAL PRIMARY KEY,
  name   TEXT NOT NULL,
  dept   TEXT NOT NULL DEFAULT '',                    -- blank = every department
  sort   INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (dept, name)
);
CREATE TABLE IF NOT EXISTS ax_person_skills (
  clock      TEXT NOT NULL,
  skill_id   INTEGER NOT NULL,
  level      INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  by         TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (clock, skill_id)
);

CREATE TABLE IF NOT EXISTS ax_attendance (
  day    DATE NOT NULL,
  clock  TEXT NOT NULL,
  status TEXT NOT NULL,                               -- present | absent | late | sick | leave | training
  note   TEXT NOT NULL DEFAULT '',
  by     TEXT NOT NULL DEFAULT '',
  at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, clock)
);

-- Roster: who works which shift on which day. A person with no row follows the shift on their record.
CREATE TABLE IF NOT EXISTS ax_roster (
  day   DATE NOT NULL,
  clock TEXT NOT NULL,
  shift TEXT NOT NULL,                                -- a shift name, or Off
  by    TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (day, clock)
);

-- Factory calendar: days the factory is closed or runs short or runs extra.
CREATE TABLE IF NOT EXISTS ax_calendar (
  day  DATE PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'closed',                -- closed | short | extra
  note TEXT NOT NULL DEFAULT '',
  by   TEXT NOT NULL DEFAULT ''
);

-- Server backups: the whole of the ax_ data, one JSON object (a list of rows for each table).
CREATE TABLE IF NOT EXISTS ax_backups (
  id     SERIAL PRIMARY KEY,
  at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind   TEXT NOT NULL DEFAULT 'manual',              -- manual | daily | before_restore
  label  TEXT NOT NULL DEFAULT '',
  by     TEXT NOT NULL DEFAULT '',
  tables INTEGER NOT NULL DEFAULT 0,
  rows   INTEGER NOT NULL DEFAULT 0,
  bytes  INTEGER NOT NULL DEFAULT 0,
  data   JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- Scheduled reports: the server saves a copy of the chosen report on the chosen days.
CREATE TABLE IF NOT EXISTS ax_report_schedules (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  report     TEXT NOT NULL,                           -- shift | uptime | lost-time | rejects | output
  dept       TEXT NOT NULL DEFAULT '',
  frequency  TEXT NOT NULL DEFAULT 'weekly',          -- daily | weekly | monthly
  dow        INTEGER NOT NULL DEFAULT 1,              -- weekly: 1 Monday to 7 Sunday. monthly: day of month (1 to 28) is kept in dom
  dom        INTEGER NOT NULL DEFAULT 1,
  hour       INTEGER NOT NULL DEFAULT 6,
  recipients TEXT NOT NULL DEFAULT '',                -- who it is for (shown on the copy; the system does not send email yet)
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  last_run   TIMESTAMPTZ,
  by         TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ax_report_runs (
  id          SERIAL PRIMARY KEY,
  schedule_id INTEGER,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  name        TEXT NOT NULL,
  report      TEXT NOT NULL,
  period      TEXT NOT NULL DEFAULT '',
  rows        INTEGER NOT NULL DEFAULT 0,
  csv         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_report_runs_at_idx ON ax_report_runs (at DESC);
