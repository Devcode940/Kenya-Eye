// Versioned schema migrations with a ledger table (Flyway-style baseline-on-migrate).
//
//   1. schema_migrations(version, applied_at) is created idempotently.
//   2. Baseline: on an EMPTY database the squashed schema
//      (database/schema.sql | schema.postgres.sql) is applied and recorded as
//      `0000_baseline`. Databases that already have data are baselined without
//      re-applying (their schema came from the same squashed file).
//   3. Forward migrations: every file in database/migrations/<dialect>/ is
//      applied once, in filename order, atomically together with its ledger row.
//
// Atomicity: Postgres runs the file + ledger INSERT as one simple-query message,
// which PostgreSQL executes as a single implicit transaction; SQLite runs the
// same combined statement inside an explicit BEGIN/COMMIT on its single
// connection. Either a migration and its ledger row commit together, or neither
// does — a failed migration aborts boot with the file name in the error.
//
// To add a migration: drop `<NNNN_description>.sql` into BOTH
// database/migrations/sqlite/ and database/migrations/postgres/ (same content
// when the DDL is dialect-neutral, e.g. DROP TABLE IF EXISTS).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { DbDriver } from "./database.service";

export const BASELINE_VERSION = "0000_baseline";

/** Filenames we accept as versions: our own baseline tag or `<NNNN_...>.sql`. */
const VERSION_RE = /^(0000_baseline|[A-Za-z0-9][A-Za-z0-9_.-]*\.sql)$/;

export interface MigrationOptions {
  /** Absolute path to kenya-county-data/ */
  dataDir: string;
  dialect: "sqlite" | "postgres";
}

async function hasTable(driver: DbDriver, dialect: "sqlite" | "postgres", name: string): Promise<boolean> {
  if (dialect === "postgres") {
    const rows = await driver.query<{ t: string | null }>("SELECT to_regclass($1) AS t", [name]);
    return rows[0]?.t != null;
  }
  const rows = await driver.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = $1", [name]);
  return rows.length > 0;
}

/**
 * The migration SQL plus its ledger INSERT as one unit. Versions are filenames
 * validated by VERSION_RE and timestamps are generated here, so inlining them
 * is injection-safe (and required: one exec = one implicit transaction on pg).
 */
function combinedSql(version: string, body: string): string {
  if (!VERSION_RE.test(version)) throw new Error(`invalid migration version: ${JSON.stringify(version)}`);
  const ts = new Date().toISOString();
  const stmt = body.trim().replace(/;+\s*$/, ""); // normalize: exactly one statement separator
  return `${stmt};\nINSERT INTO schema_migrations (version, applied_at) VALUES ('${version}', '${ts}');`;
}

async function applyAtomic(driver: DbDriver, dialect: "sqlite" | "postgres", sql: string): Promise<void> {
  if (dialect !== "sqlite") {
    await driver.exec(sql); // pg/pglite: multi-statement simple query = one implicit transaction
    return;
  }
  // Connection-level PRAGMAs (schema.sql sets journal_mode=WAL) cannot run inside
  // a transaction — hoist them out first; they are idempotent and auto-committing.
  const pragmas = sql.match(/PRAGMA[^;]*;/gi) ?? [];
  let body = sql;
  for (const p of pragmas) body = body.split(p).join("");
  for (const p of pragmas) await driver.exec(p);

  // One exec for BEGIN … COMMIT: the sqlite driver persists (exports) the file
  // after every exec, and exporting while a transaction is open fails — a single
  // call means the export happens only after COMMIT.
  try {
    await driver.exec(`BEGIN;\n${body}\nCOMMIT;`);
  } catch (err) {
    try {
      await driver.exec("ROLLBACK");
    } catch {
      /* connection may already be unwound */
    }
    throw err;
  }
}

/** Bring the database to the latest schema version, then let the seeder fill data. */
export async function ensureMigrations(driver: DbDriver, opts: MigrationOptions): Promise<void> {
  const { dataDir, dialect } = opts;

  await driver.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const applied = new Set(
    (await driver.query<{ version: string }>("SELECT version FROM schema_migrations")).map((r) => r.version),
  );

  if (!applied.has(BASELINE_VERSION)) {
    if (await hasTable(driver, dialect, "counties")) {
      // Existing database (e.g. dev.db created before the ledger existed): baseline only.
      await driver.execute("INSERT INTO schema_migrations (version, applied_at) VALUES ($1, $2)", [
        BASELINE_VERSION,
        new Date().toISOString(),
      ]);
    } else {
      const schemaFile = dialect === "postgres" ? "schema.postgres.sql" : "schema.sql";
      const schema = readFileSync(join(dataDir, "database", schemaFile), "utf8");
      try {
        await applyAtomic(driver, dialect, combinedSql(BASELINE_VERSION, schema));
      } catch (err) {
        throw new Error(`baseline schema (${schemaFile}) failed: ${err instanceof Error ? err.message : err}`, {
          cause: err,
        });
      }
    }
    applied.add(BASELINE_VERSION);
  }

  const migDir = join(dataDir, "database", "migrations", dialect);
  if (!existsSync(migDir)) return;
  const files = readdirSync(migDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const version of files) {
    if (applied.has(version)) continue;
    const body = readFileSync(join(migDir, version), "utf8");
    try {
      await applyAtomic(driver, dialect, combinedSql(version, body));
    } catch (err) {
      throw new Error(`migration "${version}" failed: ${err instanceof Error ? err.message : err}`, { cause: err });
    }
    applied.add(version);
  }

  // Older pre-ledger SQLite snapshots can be baselined without replaying the
  // schema. Keep public-debt provenance columns present even if a legacy DB
  // already recorded an earlier migration version.
  if (await hasTable(driver, dialect, "public_debt")) {
    const provenanceColumns = ["original_publisher", "source_tier", "evidence_mode", "retrieval_method", "document_version", "retrieved_at"];
    if (dialect === "sqlite") {
      const existing = new Set((await driver.query<{ name: string }>("PRAGMA table_info(public_debt)")).map((row) => row.name));
      for (const column of provenanceColumns) {
        if (!existing.has(column)) await driver.exec("ALTER TABLE public_debt ADD COLUMN " + column + " TEXT");
      }
    } else {
      for (const column of provenanceColumns) {
        await driver.exec("ALTER TABLE public_debt ADD COLUMN IF NOT EXISTS " + column + " TEXT");
      }
    }
  }
}
