ALTER TABLE audit_findings ADD COLUMN original_publisher TEXT;
ALTER TABLE audit_findings ADD COLUMN source_tier TEXT;
ALTER TABLE audit_findings ADD COLUMN evidence_mode TEXT;
ALTER TABLE audit_findings ADD COLUMN retrieval_method TEXT;
ALTER TABLE audit_findings ADD COLUMN document_version TEXT;
ALTER TABLE audit_findings ADD COLUMN retrieved_at TEXT;
