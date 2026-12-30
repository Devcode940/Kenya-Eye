-- 0014_structured_reviews: structured, multi-dimension service reviews.
-- Separate from Citizen Voice posts so free-form proofs/complaints and moderated
-- reviews have independent contracts. No rows are seeded: every review originates
-- from an authenticated citizen submission and starts pending moderation.
CREATE TABLE IF NOT EXISTS service_reviews (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK (scope IN ('national','county')),
  county_code INTEGER REFERENCES counties(code),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','published','hidden')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  moderated_at TEXT,
  moderated_by TEXT,
  CHECK ((scope = 'national' AND county_code IS NULL) OR (scope = 'county' AND county_code IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_service_reviews_status_created ON service_reviews(status, created_at);
CREATE INDEX IF NOT EXISTS idx_service_reviews_scope ON service_reviews(scope, county_code);

CREATE TABLE IF NOT EXISTS service_review_ratings (
  review_id TEXT NOT NULL REFERENCES service_reviews(id) ON DELETE CASCADE,
  dimension TEXT NOT NULL CHECK (dimension IN ('service_quality','transparency','responsiveness','value_for_money')),
  score INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  PRIMARY KEY (review_id, dimension)
);
CREATE INDEX IF NOT EXISTS idx_service_review_ratings_dimension ON service_review_ratings(dimension, score);

CREATE TABLE IF NOT EXISTS service_review_media (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL REFERENCES service_reviews(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  file_name TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_service_review_media_review ON service_review_media(review_id);
