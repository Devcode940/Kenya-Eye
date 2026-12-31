-- Reconcile all 11 declared county domains and preserve per-row source URLs.
ALTER TABLE representatives ADD COLUMN IF NOT EXISTS source_url TEXT;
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

ALTER TABLE verified_sources ADD COLUMN IF NOT EXISTS original_publisher TEXT;
ALTER TABLE verified_sources ADD COLUMN IF NOT EXISTS retrieval_method TEXT;
ALTER TABLE verified_sources ADD COLUMN IF NOT EXISTS evidence_mode TEXT;
ALTER TABLE verified_sources ADD COLUMN IF NOT EXISTS document_version TEXT;
ALTER TABLE verified_sources ADD COLUMN IF NOT EXISTS retrieved_at TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS original_publisher_a TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS retrieval_method_a TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS evidence_mode_a TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS document_version_a TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS retrieved_at_a TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS original_publisher_b TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS retrieval_method_b TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS evidence_mode_b TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS document_version_b TEXT;
ALTER TABLE crosschecks ADD COLUMN IF NOT EXISTS retrieved_at_b TEXT;

-- Preserve publisher and retrieval provenance for public-debt records.
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS original_publisher TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS source_tier TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS evidence_mode TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS retrieval_method TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS document_version TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS retrieved_at TEXT;

-- Preserve per-county availability, partial-field, note and source metadata on legacy domain tables.
ALTER TABLE domain_health ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_health ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_health ADD COLUMN note TEXT;
ALTER TABLE domain_health ADD COLUMN source_url TEXT;
ALTER TABLE domain_education ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_education ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_education ADD COLUMN note TEXT;
ALTER TABLE domain_education ADD COLUMN source_url TEXT;
ALTER TABLE domain_agriculture ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_agriculture ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_agriculture ADD COLUMN note TEXT;
ALTER TABLE domain_agriculture ADD COLUMN source_url TEXT;
ALTER TABLE domain_infrastructure ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_infrastructure ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_infrastructure ADD COLUMN note TEXT;
ALTER TABLE domain_infrastructure ADD COLUMN source_url TEXT;
ALTER TABLE domain_projects ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_projects ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_projects ADD COLUMN note TEXT;
ALTER TABLE domain_projects ADD COLUMN source_url TEXT;
ALTER TABLE domain_procurement ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_procurement ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_procurement ADD COLUMN note TEXT;
ALTER TABLE domain_procurement ADD COLUMN source_url TEXT;
ALTER TABLE domain_environment ADD COLUMN data_available BOOLEAN;
ALTER TABLE domain_environment ADD COLUMN partial_fields_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE domain_environment ADD COLUMN note TEXT;
ALTER TABLE domain_environment ADD COLUMN source_url TEXT;

-- Keep unresolved identity collisions explicit instead of silently merging records.
ALTER TABLE representatives ADD COLUMN IF NOT EXISTS identity_review_status TEXT;
ALTER TABLE representatives ADD COLUMN IF NOT EXISTS identity_review_note TEXT;

-- Store the effective date separately from the original election declaration date.
ALTER TABLE representatives ADD COLUMN IF NOT EXISTS effective_date TEXT;
