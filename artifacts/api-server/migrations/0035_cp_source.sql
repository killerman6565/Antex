-- Who or what set a critical path date: a person on the Job steps page, the records (fabric received, cutting finished...), or a card moved on the value chain board.
ALTER TABLE critical_path_actuals_v2 ADD COLUMN IF NOT EXISTS source  TEXT NOT NULL DEFAULT 'person';
ALTER TABLE critical_path_actuals_v2 ADD COLUMN IF NOT EXISTS by_user TEXT NOT NULL DEFAULT '';
