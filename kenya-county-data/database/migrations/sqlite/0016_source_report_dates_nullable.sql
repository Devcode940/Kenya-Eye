-- 0016: source report dates may be unknown; dataset update dates are not report dates.
PRAGMA foreign_keys = OFF;

CREATE TABLE audit_opinions_new (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK (level IN ('national','county')),
  entity TEXT,
  fiscal_year TEXT NOT NULL,
  opinion TEXT CHECK (opinion IN ('Unmodified','Qualified','Adverse','Disclaimer','Not Audited')),
  audited_n INTEGER,
  unmodified_n INTEGER,
  qualified_n INTEGER,
  adverse_n INTEGER,
  disclaimer_n INTEGER,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_report_date TEXT,
  source_date_status TEXT NOT NULL DEFAULT 'not-recorded' CHECK (source_date_status IN ('verified','not-recorded')),
  last_updated TEXT NOT NULL
);
INSERT INTO audit_opinions_new (id,level,entity,fiscal_year,opinion,audited_n,unmodified_n,qualified_n,adverse_n,disclaimer_n,source,source_url,source_report_date,source_date_status,last_updated)
SELECT id,level,entity,fiscal_year,opinion,audited_n,unmodified_n,qualified_n,adverse_n,disclaimer_n,source,source_url,source_report_date,
  CASE WHEN source_report_date IS NULL OR source_report_date = last_updated THEN 'not-recorded' ELSE 'verified' END,last_updated
FROM audit_opinions;
DROP TABLE audit_opinions;
ALTER TABLE audit_opinions_new RENAME TO audit_opinions;
CREATE INDEX IF NOT EXISTS idx_audit_opinions_level ON audit_opinions(level, fiscal_year);
CREATE INDEX IF NOT EXISTS idx_audit_opinions_entity ON audit_opinions(entity);

CREATE TABLE pending_bills_new (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK (level IN ('national','county')),
  entity TEXT,
  fiscal_year TEXT NOT NULL,
  as_of TEXT NOT NULL,
  amount_m REAL NOT NULL,
  state_corporations_m REAL,
  mdas_m REAL,
  executive_m REAL,
  assembly_m REAL,
  donor_funded_m REAL,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_report_date TEXT,
  source_date_status TEXT NOT NULL DEFAULT 'not-recorded' CHECK (source_date_status IN ('verified','not-recorded')),
  last_updated TEXT NOT NULL
);
INSERT INTO pending_bills_new (id,level,entity,fiscal_year,as_of,amount_m,state_corporations_m,mdas_m,executive_m,assembly_m,donor_funded_m,source,source_url,source_report_date,source_date_status,last_updated)
SELECT id,level,entity,fiscal_year,as_of,amount_m,state_corporations_m,mdas_m,executive_m,assembly_m,donor_funded_m,source,source_url,source_report_date,
  CASE WHEN source_report_date IS NULL OR source_report_date = last_updated THEN 'not-recorded' ELSE 'verified' END,last_updated
FROM pending_bills;
DROP TABLE pending_bills;
ALTER TABLE pending_bills_new RENAME TO pending_bills;
CREATE INDEX IF NOT EXISTS idx_pending_bills_level ON pending_bills(level, fiscal_year);
CREATE INDEX IF NOT EXISTS idx_pending_bills_entity ON pending_bills(entity);

PRAGMA foreign_keys = ON;
