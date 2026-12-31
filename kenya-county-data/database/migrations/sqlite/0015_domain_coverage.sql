-- Reconcile all 11 declared county domains and preserve per-row source URLs.
ALTER TABLE representatives ADD COLUMN source_url TEXT;
ALTER TABLE finance_snapshots ADD COLUMN source_url TEXT;
ALTER TABLE national_finance ADD COLUMN source_url TEXT;
ALTER TABLE devolution_history ADD COLUMN source_url TEXT;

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

ALTER TABLE verified_sources ADD COLUMN original_publisher TEXT;
ALTER TABLE verified_sources ADD COLUMN retrieval_method TEXT;
ALTER TABLE verified_sources ADD COLUMN evidence_mode TEXT;
ALTER TABLE verified_sources ADD COLUMN document_version TEXT;
ALTER TABLE verified_sources ADD COLUMN retrieved_at TEXT;
ALTER TABLE crosschecks ADD COLUMN original_publisher_a TEXT;
ALTER TABLE crosschecks ADD COLUMN retrieval_method_a TEXT;
ALTER TABLE crosschecks ADD COLUMN evidence_mode_a TEXT;
ALTER TABLE crosschecks ADD COLUMN document_version_a TEXT;
ALTER TABLE crosschecks ADD COLUMN retrieved_at_a TEXT;
ALTER TABLE crosschecks ADD COLUMN original_publisher_b TEXT;
ALTER TABLE crosschecks ADD COLUMN retrieval_method_b TEXT;
ALTER TABLE crosschecks ADD COLUMN evidence_mode_b TEXT;
ALTER TABLE crosschecks ADD COLUMN document_version_b TEXT;
ALTER TABLE crosschecks ADD COLUMN retrieved_at_b TEXT;
