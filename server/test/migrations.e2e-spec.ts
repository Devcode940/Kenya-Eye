// Migration runner regression tests (SQLite, real sql.js driver, temp data dirs):
//  - a failing migration rolls back fully and leaves no ledger row
//  - table rebuilds keep foreign_keys OFF during the migration body and restore ON after
//  - migrations cannot control the transaction or set unsupported PRAGMAs
//  - sqlite and postgres migration file lists stay in parity
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ensureMigrations } from "../src/migrations";
import { SqliteDriver } from "../src/database.service";

const REPO_DATA = resolve(__dirname, "../../kenya-county-data");

const SCHEMA = `
CREATE TABLE parent (id TEXT PRIMARY KEY);
CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT NOT NULL REFERENCES parent(id));
`;

let dataDir: string;

function writeMigration(name: string, sql: string) {
  writeFileSync(join(dataDir, "database", "migrations", "sqlite", name), sql);
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "kyg-migrations-"));
  mkdirSync(join(dataDir, "database", "migrations", "sqlite"), { recursive: true });
  writeFileSync(join(dataDir, "database", "schema.sql"), SCHEMA);
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

async function openDriver(): Promise<SqliteDriver> {
  return SqliteDriver.create(join(dataDir, "test.db"));
}

describe("sqlite migration runner", () => {
  it("rolls back a failing migration completely and records no ledger row", async () => {
    writeMigration("0001_ok.sql", "CREATE TABLE ok_table (id INTEGER PRIMARY KEY);");
    writeMigration(
      "0002_broken.sql",
      "CREATE TABLE partial_table (id INTEGER);\nINSERT INTO no_such_table VALUES (1);",
    );
    const driver = await openDriver();

    await expect(ensureMigrations(driver, { dataDir, dialect: "sqlite" })).rejects.toThrow(
      /migration "0002_broken\.sql" failed/,
    );

    const versions = (await driver.query<{ version: string }>("SELECT version FROM schema_migrations")).map(
      (r) => r.version,
    );
    expect(versions).toContain("0001_ok.sql");
    expect(versions).not.toContain("0002_broken.sql");
    const partial = await driver.query("SELECT name FROM sqlite_master WHERE name = 'partial_table'");
    expect(partial).toHaveLength(0);
  });

  it("keeps foreign_keys OFF during a table rebuild and restores ON afterwards", async () => {
    const driver = await openDriver();
    await driver.exec("CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    await driver.exec("INSERT INTO schema_migrations VALUES ('0000_baseline', 'x')");
    await driver.exec(SCHEMA);
    await driver.exec("INSERT INTO parent (id) VALUES ('p1')");
    await driver.exec("INSERT INTO child (id, parent_id) VALUES ('c1', 'p1')");

    // Dropping a referenced parent table only succeeds while foreign keys are OFF.
    writeMigration(
      "0001_rebuild_parent.sql",
      [
        "PRAGMA foreign_keys = OFF;",
        "DROP TABLE parent;",
        "CREATE TABLE parent (id TEXT PRIMARY KEY);",
        "PRAGMA foreign_keys = ON;",
      ].join("\n"),
    );

    await ensureMigrations(driver, { dataDir, dialect: "sqlite" });

    const fk = await driver.query<{ foreign_keys: number }>("PRAGMA foreign_keys");
    expect(Number(fk[0].foreign_keys)).toBe(1);
    const versions = (await driver.query<{ version: string }>("SELECT version FROM schema_migrations")).map(
      (r) => r.version,
    );
    expect(versions).toContain("0001_rebuild_parent.sql");
  });

  it("restores the prior foreign_keys state when a rebuild migration fails", async () => {
    const driver = await openDriver();
    await driver.exec("CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    await driver.exec("INSERT INTO schema_migrations VALUES ('0000_baseline', 'x')");
    await driver.exec(SCHEMA);
    // Start from an explicit ON so the restore-on-failure path is actually exercised.
    await driver.exec("PRAGMA foreign_keys = ON");
    writeMigration("0001_fails.sql", "PRAGMA foreign_keys = OFF;\nDROP TABLE parent;\nSELECT * FROM missing_table;\nPRAGMA foreign_keys = ON;");

    await expect(ensureMigrations(driver, { dataDir, dialect: "sqlite" })).rejects.toThrow(/0001_fails\.sql/);
    const fk = await driver.query<{ foreign_keys: number }>("PRAGMA foreign_keys");
    expect(Number(fk[0].foreign_keys)).toBe(1);
    const parent = await driver.query("SELECT name FROM sqlite_master WHERE name = 'parent'");
    expect(parent).toHaveLength(1);
  });

  it("rejects migrations that control the transaction", async () => {
    writeMigration("0001_txn.sql", "BEGIN;\nCREATE TABLE t (id INTEGER);\nCOMMIT;");
    const driver = await openDriver();
    await expect(ensureMigrations(driver, { dataDir, dialect: "sqlite" })).rejects.toThrow(
      /transaction control statements/,
    );
  });

  it("rejects unsupported PRAGMA statements instead of silently hoisting them", async () => {
    writeMigration("0001_pragma.sql", "PRAGMA cache_size = 1000;\nCREATE TABLE t (id INTEGER);");
    const driver = await openDriver();
    await expect(ensureMigrations(driver, { dataDir, dialect: "sqlite" })).rejects.toThrow(/unsupported PRAGMA/);
  });
});

describe("migration file parity", () => {
  const list = (dialect: string) =>
    readdirSync(join(REPO_DATA, "database", "migrations", dialect)).filter((f) => f.endsWith(".sql")).sort();

  it("sqlite and postgres ship the same migration files", () => {
    expect(list("sqlite")).toEqual(list("postgres"));
  });

  it("only the known legacy numeric prefixes are duplicated", () => {
    const counts = new Map<string, number>();
    for (const f of list("sqlite")) {
      const prefix = f.slice(0, 4);
      counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
    }
    const duplicated = [...counts.entries()].filter(([, n]) => n > 1).map(([p]) => p).sort();
    // Versions are full filenames, so these are distinct and ordered. Any new
    // duplicate prefix must be a deliberate change to this list.
    expect(duplicated).toEqual(["0014", "0015", "0016", "0017", "0018"]);
  });
});
