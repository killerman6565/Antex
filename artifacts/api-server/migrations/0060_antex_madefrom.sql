-- A product can be made from another one (laces cut from braided cord). An order for it raises a job for the cord too.
ALTER TABLE ax_products ADD COLUMN IF NOT EXISTS made_from TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_products ADD COLUMN IF NOT EXISTS made_from_per_m NUMERIC NOT NULL DEFAULT 1;
