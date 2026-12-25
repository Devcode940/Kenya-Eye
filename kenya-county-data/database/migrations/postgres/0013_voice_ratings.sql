-- 0013_voice_ratings: reviews with a 1–5 rating join proofs and complaints as
-- a Citizen Voice post kind. Postgres can swap the CHECK constraint in place;
-- the inline CHECK from the baseline schema is auto-named citizen_posts_kind_check.
ALTER TABLE citizen_posts ADD COLUMN rating INTEGER
  CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5));
ALTER TABLE citizen_posts DROP CONSTRAINT IF EXISTS citizen_posts_kind_check;
ALTER TABLE citizen_posts ADD CONSTRAINT citizen_posts_kind_check
  CHECK (kind IN ('service_proof','complaint','review'));
