-- Two columns on the capacity tables carried a real retailer's name. They are renamed to plain words (guaranteed_units, key_customer). Safe on any database: it only acts where the old
-- column exists, and when the new one already exists (the app adds it at start-up) it copies the old values across and drops the old column.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'capacity_settings' AND column_name = 'pepkor_guaranteed') THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'capacity_settings' AND column_name = 'guaranteed_units') THEN
      EXECUTE 'UPDATE capacity_settings SET guaranteed_units = pepkor_guaranteed';
      EXECUTE 'ALTER TABLE capacity_settings DROP COLUMN pepkor_guaranteed';
    ELSE
      EXECUTE 'ALTER TABLE capacity_settings RENAME COLUMN pepkor_guaranteed TO guaranteed_units';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'capacity_history' AND column_name = 'pepkor') THEN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'capacity_history' AND column_name = 'key_customer') THEN
      EXECUTE 'UPDATE capacity_history SET key_customer = pepkor';
      EXECUTE 'ALTER TABLE capacity_history DROP COLUMN pepkor';
    ELSE
      EXECUTE 'ALTER TABLE capacity_history RENAME COLUMN pepkor TO key_customer';
    END IF;
  END IF;
END $$;
