-- The proposal promised 100 x 150 mm labels. The first load stored 100 x 50 as if it had been chosen; move it unless a person has set the size since.
UPDATE ax_settings SET value = '{"v":"100x150"}'::jsonb, updated_at = now()
WHERE key = 'labelSize' AND value->>'v' = '100x50' AND NOT EXISTS (SELECT 1 FROM ax_events WHERE kind = 'settings' AND text ILIKE '%labelSize%');
