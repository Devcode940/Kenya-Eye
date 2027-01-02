-- Store the actual date a current officeholder assumed office, separately from election dates.
ALTER TABLE representatives ADD COLUMN effective_date TEXT;
