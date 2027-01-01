// Database driver regression tests:
//  - PGlite must use the persistent default data directory (not in-memory)
//    when KYG_DB_FILE is unset, so data survives restarts.
//  - SQLite placeholder translation must never rewrite a literal "$n" inside
//    a string literal, quoted identifier, or comment.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseService } from "../src/database.service";

const originalEnv = { ...process.env };
let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kyg-db-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

afterAll(() => {
  process.env = originalEnv;
});

describe("pglite data directory", () => {
  it("uses the persistent default data directory when KYG_DB_FILE is unset", () => {
    process.env.KYG_DB_DRIVER = "pglite";
    delete process.env.KYG_DB_FILE;
    const svc = new DatabaseService();
    expect(svc.description).toBe("postgres(pglite:dev.pglite)");
  });

  it("runs in-memory only when KYG_DB_FILE is explicitly empty", () => {
    process.env.KYG_DB_DRIVER = "pglite";
    process.env.KYG_DB_FILE = "";
    const svc = new DatabaseService();
    expect(svc.description).toBe("postgres(pglite:memory)");
  });

  it("persists data across restarts when a data directory is configured", async () => {
    process.env.KYG_DB_DRIVER = "pglite";
    process.env.KYG_DB_FILE = join(tmp, "pg");

    const first = new DatabaseService();
    await first.onModuleInit();
    await first.execute("CREATE TABLE IF NOT EXISTS persistence_probe (id TEXT PRIMARY KEY, note TEXT)");
    await first.execute("INSERT INTO persistence_probe (id, note) VALUES ($1, $2)", ["k1", "survives restart"]);
    await first.onModuleDestroy();

    const second = new DatabaseService();
    await second.onModuleInit();
    const row = await second.queryOne<{ note: string }>("SELECT note FROM persistence_probe WHERE id = $1", ["k1"]);
    expect(row?.note).toBe("survives restart");
    await second.onModuleDestroy();
  }, 120_000);
});

describe("sqlite placeholder translation", () => {
  let svc: DatabaseService;

  beforeEach(async () => {
    process.env.KYG_DB_DRIVER = "sqlite";
    process.env.KYG_DB_FILE = join(tmp, "test.db");
    svc = new DatabaseService();
    await svc.onModuleInit();
    await svc.execute("CREATE TABLE IF NOT EXISTS placeholder_probe (id INTEGER PRIMARY KEY, note TEXT)");
    await svc.execute("INSERT INTO placeholder_probe (note) VALUES ($1)", ["cost is $1 total"]);
    await svc.execute("INSERT INTO placeholder_probe (note) VALUES ($1)", ["it's $2"]);
  });

  afterEach(async () => {
    await svc.onModuleDestroy();
  });

  it("does not rewrite $n inside string literals", async () => {
    const rows = await svc.query("SELECT note FROM placeholder_probe WHERE note = 'cost is $1 total'");
    expect(rows).toHaveLength(1);
  });

  it("handles escaped quotes next to placeholder-like text", async () => {
    const rows = await svc.query("SELECT note FROM placeholder_probe WHERE note = 'it''s $2'");
    expect(rows).toHaveLength(1);
  });

  it("does not rewrite $n inside comments", async () => {
    const line = await svc.query<{ n: number | string }>(
      "SELECT COUNT(*) AS n FROM placeholder_probe -- $1 in a line comment\nWHERE note = $1",
      ["cost is $1 total"],
    );
    expect(Number(line[0].n)).toBe(1);

    const block = await svc.query<{ n: number | string }>(
      "SELECT COUNT(*) AS n /* $1 in a block comment */ FROM placeholder_probe WHERE note = $1",
      ["it's $2"],
    );
    expect(Number(block[0].n)).toBe(1);
  });

  it("does not rewrite $n inside quoted identifiers", async () => {
    await svc.execute('CREATE TABLE IF NOT EXISTS "odd $1" (id INTEGER PRIMARY KEY, note TEXT)');
    await svc.execute('INSERT INTO "odd $1" (note) VALUES ($1)', ["x"]);
    const rows = await svc.query('SELECT note FROM "odd $1" WHERE note = $1', ["x"]);
    expect(rows).toHaveLength(1);
  });

  it("still binds real placeholders alongside literal $n text", async () => {
    const rows = await svc.query(
      "SELECT note FROM placeholder_probe WHERE note = $1 AND note = 'cost is $1 total'",
      ["cost is $1 total"],
    );
    expect(rows).toHaveLength(1);
  });
});
