-- How the cutting room is flowing: when a cutting start ends the previous job at the same table, the end is recorded as implied; each job carries what it was expected to take and, when it ran long, why.
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS finish_kind      TEXT NOT NULL DEFAULT '';
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS expected_minutes NUMERIC;
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS overrun_reason   TEXT NOT NULL DEFAULT '';
ALTER TABLE cut_sheets ADD COLUMN IF NOT EXISTS cut_station      TEXT NOT NULL DEFAULT '';
