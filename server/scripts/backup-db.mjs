#!/usr/bin/env node
// Backup the SQLite dev database (kenya-county-data/backend/dev.db) to a
// timestamped file, verify it with an integrity check, and keep the newest
// N copies (default 10).
//
// Usage:
//   npm --prefix server run db:backup
//   KYG_BACKUP_KEEP=20 npm --prefix server run db:backup
//
// For production Postgres (KYG_DB_DRIVER=pg) use pg_dump instead:
//   pg_dump "$KYG_DATABASE_URL" | gzip > "backups/govdash-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import initSqlJs from "sql.js";

const serverDir = dirname(dirname(fileURLToPath(import.meta.url)));
const dbFile =
  process.env.KYG_DB_FILE?.trim() || join(serverDir, "..", "kenya-county-data", "backend", "dev.db");
const backupDir = join(serverDir, "backups");
const keep = Number(process.env.KYG_BACKUP_KEEP ?? 10);

if (!existsSync(dbFile)) {
  console.error(`no database at ${dbFile} — nothing to back up`);
  process.exit(1);
}

mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = join(backupDir, `dev.db-${stamp}`);

// The API may be persisting a write at copy time, so verify with an integrity
// check and retry on a torn copy.
const SQL = await initSqlJs();
let lastErr;
for (let attempt = 1; attempt <= 5; attempt++) {
  copyFileSync(dbFile, target);
  try {
    const check = new SQL.Database(readFileSync(target));
    const res = check.exec("PRAGMA integrity_check");
    check.close();
    if (res?.[0]?.values?.[0]?.[0] !== "ok") throw new Error(`integrity_check: ${JSON.stringify(res)}`);
    lastErr = null;
    break;
  } catch (err) {
    lastErr = err;
    await new Promise((r) => setTimeout(r, 200 * attempt));
  }
}
if (lastErr) {
  rmSync(target, { force: true });
  console.error(`backup failed after retries: ${lastErr.message ?? lastErr}`);
  process.exit(1);
}

// Prune old copies (newest first).
const copies = readdirSync(backupDir)
  .filter((f) => f.startsWith("dev.db-"))
  .map((f) => ({ f, t: statSync(join(backupDir, f)).mtimeMs }))
  .sort((a, b) => b.t - a.t);
for (const stale of copies.slice(keep)) rmSync(join(backupDir, stale.f), { force: true });

const bytes = statSync(target).size;
console.log(`backup ok: ${target} (${(bytes / 1024).toFixed(0)} KiB, keeping last ${keep})`);
