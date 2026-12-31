ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS original_publisher TEXT;
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS source_tier TEXT;
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS evidence_mode TEXT;
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS retrieval_method TEXT;
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS document_version TEXT;
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS retrieved_at TEXT;
