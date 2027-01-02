-- Kenya GovDash — county data schema (SQLite dev / PostgreSQL prod compatible).
-- Mirrors the JSON files under kenya-county-data/data/**.
-- All figures must carry a source citation; missing public data is NULL, never estimated.

PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS counties (
  code            INTEGER PRIMARY KEY CHECK (code BETWEEN 1 AND 47),
  name            TEXT NOT NULL UNIQUE,
  region          TEXT NOT NULL,
  county_seat     TEXT,
  centroid_lat    REAL,
  centroid_lon    REAL,
  population_2019 INTEGER NOT NULL,
  land_area_sq_km REAL NOT NULL,
  density_per_sq_km REAL NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS representatives (
  id          TEXT PRIMARY KEY,
  full_name   TEXT NOT NULL,
  title       TEXT NOT NULL,
  party       TEXT,
  coalition   TEXT NOT NULL,
  level       TEXT NOT NULL,           -- National | County | Constituency | Ward
  jurisdiction TEXT NOT NULL,
  county_code INTEGER REFERENCES counties(code),
  term_start  TEXT NOT NULL,
  term_end    TEXT NOT NULL,
  verified    INTEGER NOT NULL DEFAULT 0,
  bio         TEXT,
  bio_source  TEXT,
  email       TEXT,
  phone       TEXT,
  twitter     TEXT,
  website     TEXT
);
CREATE INDEX IF NOT EXISTS idx_reps_county ON representatives(county_code);
CREATE INDEX IF NOT EXISTS idx_reps_name ON representatives(full_name);
CREATE INDEX IF NOT EXISTS idx_reps_level ON representatives(level);
CREATE INDEX IF NOT EXISTS idx_reps_county_title_name ON representatives(county_code, title, full_name);

-- Former officeholders are a separate read model, never current representatives.
-- Stable IDs are unique within this table and must not overlap representatives.id.
-- Source and former-status metadata are required because the history API exposes them.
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

CREATE TABLE IF NOT EXISTS finance_snapshots (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  county_code         INTEGER REFERENCES counties(code),
  fiscal_year         TEXT NOT NULL,             -- e.g. '2023/24'
  level               TEXT NOT NULL DEFAULT 'county',
  approved_budget_m   REAL,
  equitable_share_m   REAL,
  osr_target_m        REAL,
  osr_collected_m     REAL,
  actual_expenditure_m REAL,
  recurrent_expenditure_m REAL,
  development_expenditure_m REAL,
  overall_absorption_pct REAL,
  recurrent_absorption_pct REAL,
  development_absorption_pct REAL,
  audit_opinion       TEXT,                    -- Unmodified|Qualified|Adverse|Disclaimer|Not Audited
  pending_bills_m     REAL,
  compliance_score    INTEGER,                 -- CoG 0-100
  notes               TEXT,
  source              TEXT NOT NULL,
  source_url          TEXT,
  UNIQUE(county_code, fiscal_year)
);
CREATE INDEX IF NOT EXISTS idx_finance_county ON finance_snapshots(county_code, fiscal_year);

CREATE TABLE IF NOT EXISTS national_finance (
  fiscal_year TEXT PRIMARY KEY,
  approved_budget_m REAL, actual_expenditure_m REAL,
  recurrent_expenditure_m REAL, development_expenditure_m REAL,
  overall_absorption_pct REAL, recurrent_absorption_pct REAL, development_absorption_pct REAL,
  pending_bills_m REAL, total_debt_m REAL,
  audit_opinion TEXT, notes TEXT, source TEXT NOT NULL
);

-- Budget absorption: one row per published Controller of Budget BIRR record
-- (national, all-counties aggregate, or per-county annual). Entity NULL = the
-- record covers a whole level (aggregate), not one named county.
CREATE TABLE IF NOT EXISTS budget_absorption (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK (level IN ('national','county')),
  entity TEXT,
  fiscal_year TEXT NOT NULL,
  reporting_period TEXT NOT NULL CHECK (reporting_period IN ('quarter','half-year','annual')),
  approved_budget_m REAL NOT NULL,
  actual_expenditure_m REAL NOT NULL,
  overall_absorption_pct REAL NOT NULL,
  recurrent_absorption_pct REAL,
  development_absorption_pct REAL,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_report_date TEXT NOT NULL,
  last_updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_budget_absorption_level_fy ON budget_absorption(level, fiscal_year);

-- Tender anomalies / procurement red flags: entity-level records citing OAG,
-- EACC/ODPP, PPARB and PPRA findings. NULL tender_reference/amount_kes = the
-- cited source does not state one. Seeded from
-- kenya-county-data/data/tender-anomalies/tender-anomalies.json by
-- backend/seed.mjs and server/src/seeder.ts; generated by
-- ingestion/tender-anomalies/fetch_tender_anomalies.mjs (npm run data:tender-anomalies).
CREATE TABLE IF NOT EXISTS tender_anomalies (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  tender_reference TEXT,
  anomaly_type TEXT NOT NULL CHECK (anomaly_type IN ('conflict_of_interest','restricted_procurement_abuse','contract_variation','missing_documentation','shell_related_companies','advance_payment_incomplete_work','tender_splitting','failure_to_declare_interest','other')),
  amount_kes REAL,
  status TEXT NOT NULL CHECK (status IN ('under_investigation','charged','resolved','flagged_in_audit')),
  reporting_date TEXT NOT NULL,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  last_updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tender_anomalies_status ON tender_anomalies(status);
CREATE INDEX IF NOT EXISTS idx_tender_anomalies_type ON tender_anomalies(anomaly_type);

-- Domain tables (health, education, agriculture, infrastructure, projects,
-- procurement, environment). One row per county per domain; NULL = not published.
CREATE TABLE IF NOT EXISTS domain_health (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  referral_hospital TEXT, total_facilities INTEGER, hospital_beds INTEGER,
  health_workers INTEGER, under5_mortality REAL, source TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS domain_education (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  primary_schools INTEGER, secondary_schools INTEGER, enrolment_primary INTEGER,
  enrolment_secondary INTEGER, literacy_rate_pct REAL, kcse_mean_grade TEXT,
  source TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS domain_agriculture (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  main_crops TEXT, livestock_head INTEGER, agriculture_gva_share_pct REAL,
  source TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS domain_infrastructure (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  paved_road_km REAL, electrification_pct REAL, water_coverage_pct REAL,
  source TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS domain_projects (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  active_projects INTEGER, stalled_projects INTEGER,
  development_absorption_pct REAL, source TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS domain_procurement (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  tenders_awarded INTEGER, tender_value_kshs_m REAL, single_sourced_pct REAL,
  source TEXT, updated_at TEXT
);
CREATE TABLE IF NOT EXISTS domain_environment (
  county_code INTEGER PRIMARY KEY REFERENCES counties(code),
  forest_cover_pct REAL, protected_area_sq_km REAL, source TEXT, updated_at TEXT
);

-- Civic tables
CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY, name TEXT, county_code INTEGER REFERENCES counties(code),
  topic TEXT NOT NULL, message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Received', created_at TEXT NOT NULL,
  history TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS finance_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, county_code INTEGER REFERENCES counties(code),
  metric TEXT NOT NULL, threshold REAL NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS whistleblower_envelopes (
  id TEXT PRIMARY KEY,            -- WB-XXXXXXXX
  wrapped_key TEXT NOT NULL,      -- RSA-OAEP wrapped AES key (base64)
  iv TEXT NOT NULL,
  ciphertext TEXT NOT NULL,       -- AES-256-GCM ciphertext only; private key never stored
  category TEXT NOT NULL, county_code INTEGER REFERENCES counties(code),
  status TEXT NOT NULL DEFAULT 'Queued',
  created_at TEXT NOT NULL, history TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS cecm_verification (
  rep_id TEXT PRIMARY KEY REFERENCES representatives(id),
  verified INTEGER NOT NULL DEFAULT 0, verified_by TEXT, verified_at TEXT, note TEXT
);
CREATE TABLE IF NOT EXISTS devolution_history (
  fiscal_year TEXT PRIMARY KEY,
  equitable_share_b REAL, county_budget_b REAL, expenditure_b REAL,
  overall_absorption_pct REAL, development_absorption_pct REAL,
  osr_collected_b REAL, osr_target_b REAL,
  audit_unmodified INTEGER, audit_qualified INTEGER, audit_adverse INTEGER, audit_disclaimer INTEGER,
  source TEXT
);
-- Sourced CECM roster records (official county CECM listings; build-time
-- ingestion — see ingestion/cecm). appointment_date is NULL unless the cited
-- extract states an appointment or last-reassignment date.
CREATE TABLE IF NOT EXISTS cecm_records (
  id TEXT PRIMARY KEY,
  county TEXT NOT NULL,
  name TEXT NOT NULL,
  portfolio TEXT NOT NULL,
  appointment_date TEXT,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  last_updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cecm_records_county ON cecm_records(county);
-- Citizen Voice: public UGC — service-delivery proofs and complaints with
-- media, threaded comments, and chat channels (national + per-county).
-- Runtime data (no seed rows): media lives under server/uploads/voice/.
CREATE TABLE IF NOT EXISTS citizen_posts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('service_proof','complaint')),
  scope TEXT NOT NULL CHECK (scope IN ('national','county')),
  county_code INTEGER REFERENCES counties(code),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_citizen_posts_kind ON citizen_posts(kind);
CREATE INDEX IF NOT EXISTS idx_citizen_posts_scope ON citizen_posts(scope, county_code);
CREATE TABLE IF NOT EXISTS citizen_post_media (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES citizen_posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('image','video')),
  file_name TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_citizen_post_media_post ON citizen_post_media(post_id);
CREATE TABLE IF NOT EXISTS citizen_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES citizen_posts(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES citizen_comments(id) ON DELETE CASCADE,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_citizen_comments_post ON citizen_comments(post_id);
CREATE TABLE IF NOT EXISTS citizen_chat_messages (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_citizen_chat_channel ON citizen_chat_messages(channel, created_at);

-- Structured Ratings & Reviews: independent of free-form Citizen Voice posts.
-- Reviews start pending and become publicly visible only after admin publication.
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

-- Source-specific debt/fiscal register (also applied by migration 0019).
CREATE TABLE IF NOT EXISTS debt_source_observations (
  id TEXT PRIMARY KEY, series TEXT NOT NULL, kind TEXT NOT NULL, section TEXT,
  label TEXT NOT NULL, as_of TEXT, period TEXT, amount REAL, unit TEXT NOT NULL,
  share_pct REAL, basis TEXT NOT NULL, provisional INTEGER NOT NULL CHECK (provisional IN (0,1)),
  source TEXT NOT NULL, source_url TEXT NOT NULL, source_report_date TEXT NOT NULL,
  last_updated TEXT NOT NULL, extract_path TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debt_source_series ON debt_source_observations(series, kind, as_of);
CREATE INDEX IF NOT EXISTS idx_debt_source_as_of ON debt_source_observations(as_of);
CREATE TABLE IF NOT EXISTS debt_reconciliations (
  id TEXT PRIMARY KEY, topic TEXT NOT NULL, as_of TEXT,
  status TEXT NOT NULL CHECK (status IN ('match','material difference','one source only','not comparable')),
  basis_note TEXT NOT NULL, materiality_threshold_ksh_b REAL NOT NULL,
  difference_ksh_b REAL, absolute_difference_ksh_b REAL,
  left_observation_id TEXT, right_observation_id TEXT, last_updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debt_reconciliations_status ON debt_reconciliations(status);
CREATE INDEX IF NOT EXISTS idx_debt_reconciliations_as_of ON debt_reconciliations(as_of);
