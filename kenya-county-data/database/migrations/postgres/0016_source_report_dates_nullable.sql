-- 0016: source report dates may be unknown; dataset update dates are not report dates.
ALTER TABLE audit_opinions ALTER COLUMN source_report_date DROP NOT NULL;
ALTER TABLE audit_opinions ADD COLUMN IF NOT EXISTS source_date_status TEXT NOT NULL DEFAULT 'not-recorded';
UPDATE audit_opinions SET source_date_status = CASE WHEN source_report_date IS NULL OR source_report_date = last_updated THEN 'not-recorded' ELSE 'verified' END;

ALTER TABLE pending_bills ALTER COLUMN source_report_date DROP NOT NULL;
ALTER TABLE pending_bills ADD COLUMN IF NOT EXISTS source_date_status TEXT NOT NULL DEFAULT 'not-recorded';
UPDATE pending_bills SET source_date_status = CASE WHEN source_report_date IS NULL OR source_report_date = last_updated THEN 'not-recorded' ELSE 'verified' END;
