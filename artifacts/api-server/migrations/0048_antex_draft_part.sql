-- A part split off by the draft plan is marked, so drafting again or discarding can join it back into the job it came from. A split made by hand is left alone.
ALTER TABLE ax_jobs ADD COLUMN IF NOT EXISTS draft_part BOOLEAN NOT NULL DEFAULT FALSE;
