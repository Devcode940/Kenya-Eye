-- 0019_debt_source_series: source-specific debt/fiscal observations and explicit
-- pairwise reconciliations. Amounts stay in their published unit; reconciliation
-- differences are separately stored in KSh billions. Seeded from
-- kenya-county-data/data/debt/source-series.json.
CREATE TABLE IF NOT EXISTS debt_source_observations (
  id                TEXT PRIMARY KEY,
  series            TEXT NOT NULL,
  kind              TEXT NOT NULL,
  section           TEXT,
  label             TEXT NOT NULL,
  as_of             TEXT,
  period            TEXT,
  amount            REAL,
  unit              TEXT NOT NULL,
  share_pct         REAL,
  basis             TEXT NOT NULL,
  provisional       INTEGER NOT NULL CHECK (provisional IN (0, 1)),
  source            TEXT NOT NULL,
  source_url        TEXT NOT NULL,
  source_report_date TEXT NOT NULL,
  last_updated      TEXT NOT NULL,
  extract_path      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debt_source_series ON debt_source_observations(series, kind, as_of);
CREATE INDEX IF NOT EXISTS idx_debt_source_as_of ON debt_source_observations(as_of);

CREATE TABLE IF NOT EXISTS debt_reconciliations (
  id                         TEXT PRIMARY KEY,
  topic                      TEXT NOT NULL,
  as_of                      TEXT,
  status                     TEXT NOT NULL CHECK (status IN ('match','material difference','one source only','not comparable')),
  basis_note                 TEXT NOT NULL,
  materiality_threshold_ksh_b REAL NOT NULL,
  difference_ksh_b           REAL,
  absolute_difference_ksh_b  REAL,
  left_observation_id        TEXT,
  right_observation_id       TEXT,
  last_updated               TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_debt_reconciliations_status ON debt_reconciliations(status);
CREATE INDEX IF NOT EXISTS idx_debt_reconciliations_as_of ON debt_reconciliations(as_of);
