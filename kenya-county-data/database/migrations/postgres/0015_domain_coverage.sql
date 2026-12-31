-- Reconcile all 11 declared county domains and preserve per-row source URLs.
ALTER TABLE representatives ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE finance_snapshots ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE national_finance ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE devolution_history ADD COLUMN IF NOT EXISTS source_url TEXT;

DELETE FROM representatives WHERE id = 'mp-22-dagoretti-south';

CREATE TABLE IF NOT EXISTS domain_demographics (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  payload_json TEXT NOT NULL,
  source TEXT,
  source_url TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS domain_finance (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  payload_json TEXT NOT NULL,
  source TEXT,
  source_url TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS domain_governance (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  payload_json TEXT NOT NULL,
  source TEXT,
  source_url TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS domain_elections (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  payload_json TEXT NOT NULL,
  source TEXT,
  source_url TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS data_seed_versions (
  dataset TEXT PRIMARY KEY,
  revision TEXT NOT NULL,
  applied_at TEXT NOT NULL
);
