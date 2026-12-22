-- 0005_citizen_voice: Citizen Voice — public UGC for service-delivery proofs
-- and complaints (images/videos), threaded comments, and chat channels scoped
-- to national or per-county. Runtime data: seeded nowhere (no fabricated
-- rows); uploaded media is stored under server/uploads/voice/ (gitignored).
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
