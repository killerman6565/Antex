-- Tapes across: how many tapes a machine makes side by side. 1 (the default) changes nothing. A job keeps the number it was started with.
ALTER TABLE ax_products ADD COLUMN IF NOT EXISTS tapes_across INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ax_jobs     ADD COLUMN IF NOT EXISTS tapes_across INTEGER NOT NULL DEFAULT 1;
