-- Add explicit publisher and retrieval provenance to public debt records.
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS original_publisher TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS source_tier TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS evidence_mode TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS retrieval_method TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS document_version TEXT;
ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS retrieved_at TEXT;
