-- 0005 order units position (ERP build, phase 2): sizes keep the order they were entered in (S M L XL, not L M S XL).
-- Additive only. Safe to run twice. Existing rows get 0, which sorts them by size name as before.
ALTER TABLE order_units ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
