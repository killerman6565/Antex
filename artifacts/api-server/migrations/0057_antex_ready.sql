-- "Tapes across" is 1 until somebody says otherwise, so a 1 that nobody has looked at cannot be told from a real 1. This keeps the difference.
ALTER TABLE ax_products ADD COLUMN IF NOT EXISTS tapes_checked BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE ax_products SET tapes_checked = TRUE WHERE tapes_across > 1;
