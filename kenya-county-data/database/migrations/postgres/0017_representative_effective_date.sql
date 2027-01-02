-- Store the actual date a current officeholder assumed office, separately from election dates.
ALTER TABLE representatives ADD COLUMN IF NOT EXISTS effective_date TEXT;
