-- 0013_voice_ratings: reviews with a 1–5 rating join proofs and complaints as
-- a Citizen Voice post kind. SQLite cannot alter a CHECK constraint in place,
-- so the posts table is rebuilt with the widened kind list plus the new
-- rating column, preserving every existing row. Foreign-key enforcement is
-- off on this connection (the schema never enables it), so the child tables
-- citizen_post_media / citizen_comments keep their rows and re-resolve by
-- name after the rename. Both indexes are recreated because DROP TABLE
-- removes them.
CREATE TABLE citizen_posts_rebuild (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('service_proof','complaint','review')),
  scope TEXT NOT NULL CHECK (scope IN ('national','county')),
  county_code INTEGER REFERENCES counties(code),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Anonymous',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at TEXT NOT NULL,
  rating INTEGER CHECK (rating IS NULL OR (rating BETWEEN 1 AND 5))
);
INSERT INTO citizen_posts_rebuild (id, kind, scope, county_code, title, body, author, status, created_at, rating)
  SELECT id, kind, scope, county_code, title, body, author, status, created_at, NULL
    FROM citizen_posts;
DROP TABLE citizen_posts;
ALTER TABLE citizen_posts_rebuild RENAME TO citizen_posts;
CREATE INDEX IF NOT EXISTS idx_citizen_posts_kind ON citizen_posts(kind);
CREATE INDEX IF NOT EXISTS idx_citizen_posts_scope ON citizen_posts(scope, county_code);
