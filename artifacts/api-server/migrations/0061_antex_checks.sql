-- A check can record a number. Stretch is asked at Antex's own times as a figure, not OK or Not OK.
ALTER TABLE ax_checklist_defs ADD COLUMN IF NOT EXISTS spec_name TEXT NOT NULL DEFAULT '';
UPDATE ax_checklist_defs SET spec_name = 'Stretch' WHERE code = 'Machine stretch-Knitting' AND spec_name = '';
-- the header row of the Fusion export was loaded as a check
DELETE FROM ax_checklist_defs WHERE code = 'Code' AND text = 'Text';
-- drawcord is braided, not knitted
UPDATE ax_checklist_defs SET dept = 'braiding' WHERE code = 'Daily Quality Checks- Drawcord' AND dept = 'knitting';
-- recovery sits next to stretch (est. limits until Antex gives theirs); a new database gets it with the starter plan
INSERT INTO ax_qc_specs (name, unit, target, min_v, max_v, freq_min, est, dept, created_by)
SELECT 'Recovery', '%', 95, 90, 100, NULL, TRUE, d, 'starter plan' FROM unnest(ARRAY['knitting','weaving']) d
WHERE EXISTS (SELECT 1 FROM ax_qc_specs) AND NOT EXISTS (SELECT 1 FROM ax_qc_specs WHERE name = 'Recovery');
