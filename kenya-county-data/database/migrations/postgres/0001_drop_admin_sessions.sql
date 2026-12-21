-- 0001_drop_admin_sessions: admin_sessions was created by the squashed schema but
-- never used — auth is stateless JWT (see server/src/auth/), so the table is dead
-- schema. Drop it on databases that predate this migration; fresh installs never
-- create it (the DDL was removed from schema.sql / schema.postgres.sql).
DROP TABLE IF EXISTS admin_sessions;
