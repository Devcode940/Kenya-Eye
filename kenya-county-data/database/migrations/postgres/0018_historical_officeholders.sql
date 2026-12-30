-- Keep former officeholders out of the current representatives read model.
-- The stable historical ID must not overlap representatives.id; the seeder
-- validates that invariant before inserting records.
CREATE INDEX IF NOT EXISTS idx_reps_level ON representatives(level);
CREATE INDEX IF NOT EXISTS idx_reps_county_title_name ON representatives(county_code, title, full_name);

CREATE TABLE IF NOT EXISTS historical_officeholders (
  id          TEXT PRIMARY KEY CHECK (length(id) > 0),
  full_name   TEXT NOT NULL,
  title       TEXT NOT NULL,
  party       TEXT,
  coalition   TEXT NOT NULL,
  level       TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  county_code INTEGER REFERENCES counties(code),
  term_start  TEXT NOT NULL,
  term_end    TEXT NOT NULL,
  verified    INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  bio         TEXT,
  bio_source  TEXT NOT NULL,
  source_url  TEXT NOT NULL,
  is_former   INTEGER NOT NULL DEFAULT 1 CHECK (is_former = 1)
);
CREATE INDEX IF NOT EXISTS idx_historical_county ON historical_officeholders(county_code);
CREATE INDEX IF NOT EXISTS idx_historical_level ON historical_officeholders(level);
CREATE INDEX IF NOT EXISTS idx_historical_name ON historical_officeholders(full_name);
