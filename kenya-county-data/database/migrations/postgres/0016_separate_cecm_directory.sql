-- 0016_separate_cecm_directory: CECMs have a dedicated, source-backed roster.
-- Remove legacy generated CECM rows (including 404 "Not publicly verified"
-- placeholders) from the elected-representatives table. The source-backed CECM
-- records are seeded separately into cecm_records and exposed by /api/cecm.
DELETE FROM representatives WHERE LOWER(title) LIKE 'cecm%';
