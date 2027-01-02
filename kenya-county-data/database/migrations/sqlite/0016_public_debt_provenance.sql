-- Add explicit publisher and retrieval provenance to public debt records.
ALTER TABLE public_debt ADD COLUMN original_publisher TEXT;
ALTER TABLE public_debt ADD COLUMN source_tier TEXT;
ALTER TABLE public_debt ADD COLUMN evidence_mode TEXT;
ALTER TABLE public_debt ADD COLUMN retrieval_method TEXT;
ALTER TABLE public_debt ADD COLUMN document_version TEXT;
ALTER TABLE public_debt ADD COLUMN retrieved_at TEXT;
