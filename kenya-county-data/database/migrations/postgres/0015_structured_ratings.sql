-- 0015_structured_ratings: separate moderated, multi-dimension citizen ratings.
-- One verified account may submit once per target and calendar quarter. The
-- identity is represented only by a keyed HMAC; raw Supabase user IDs are not stored.
CREATE TABLE rating_submissions (
  id TEXT PRIMARY KEY,
  target_key TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('national','county')),
  county_code INTEGER REFERENCES counties(code),
  period TEXT NOT NULL CHECK (length(period) = 7 AND substring(period from 1 for 4) ~ '^[0-9]{4}' AND substring(period from 5 for 3) IN ('-Q1','-Q2','-Q3','-Q4')),
  budget_transparency INTEGER NOT NULL CHECK (budget_transparency BETWEEN 1 AND 5),
  project_delivery INTEGER NOT NULL CHECK (project_delivery BETWEEN 1 AND 5),
  service_delivery INTEGER NOT NULL CHECK (service_delivery BETWEEN 1 AND 5),
  responsiveness INTEGER NOT NULL CHECK (responsiveness BETWEEN 1 AND 5),
  review TEXT CHECK (review IS NULL OR length(review) <= 2000),
  reviewer_hash TEXT NOT NULL CHECK (length(reviewer_hash) = 64),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','published','rejected')),
  created_at TEXT NOT NULL,
  moderated_at TEXT,
  moderation_note TEXT CHECK (moderation_note IS NULL OR length(moderation_note) <= 500),
  CHECK (
    (scope = 'national' AND county_code IS NULL AND target_key = 'national') OR
    (scope = 'county' AND county_code BETWEEN 1 AND 47 AND target_key = 'county:' || county_code)
  ),
  UNIQUE (target_key, reviewer_hash, period)
);

CREATE INDEX idx_rating_target_period_status
  ON rating_submissions(target_key, period, moderation_status, created_at);
CREATE INDEX idx_rating_moderation_queue
  ON rating_submissions(moderation_status, created_at);
),
  budget_transparency INTEGER NOT NULL CHECK (budget_transparency BETWEEN 1 AND 5),
  project_delivery INTEGER NOT NULL CHECK (project_delivery BETWEEN 1 AND 5),
  service_delivery INTEGER NOT NULL CHECK (service_delivery BETWEEN 1 AND 5),
  responsiveness INTEGER NOT NULL CHECK (responsiveness BETWEEN 1 AND 5),
  review TEXT CHECK (review IS NULL OR length(review) <= 2000),
  reviewer_hash TEXT NOT NULL CHECK (length(reviewer_hash) = 64),
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','published','rejected')),
  created_at TEXT NOT NULL,
  moderated_at TEXT,
  moderation_note TEXT CHECK (moderation_note IS NULL OR length(moderation_note) <= 500),
  CHECK (
    (scope = 'national' AND county_code IS NULL AND target_key = 'national') OR
    (scope = 'county' AND county_code BETWEEN 1 AND 47 AND target_key = 'county:' || county_code)
  ),
  UNIQUE (target_key, reviewer_hash, period)
);

CREATE INDEX idx_rating_target_period_status
  ON rating_submissions(target_key, period, moderation_status, created_at);
CREATE INDEX idx_rating_moderation_queue
  ON rating_submissions(moderation_status, created_at);
