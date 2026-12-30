-- Store only a one-way verifier for the one-time public tracking secret.
-- Existing tickets retain NULL and are no longer publicly trackable; admins can
-- still triage/export them through the protected endpoint.
ALTER TABLE whistleblower_envelopes ADD COLUMN tracking_secret_hash TEXT;
