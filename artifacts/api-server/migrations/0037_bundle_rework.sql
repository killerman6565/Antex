-- Rework on bundles: how many garments in a bundle needed rework when it came off the line, and the defect behind each kind of entry.
-- Additive only. The bundle table is also made lazily by the bundle routes, which add the same column.
ALTER TABLE IF EXISTS bundles ADD COLUMN IF NOT EXISTS reworks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE IF EXISTS bundle_rejects ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'reject';
