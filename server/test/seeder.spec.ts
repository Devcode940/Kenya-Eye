import { join } from "node:path";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { DbDriver, SqlParam } from "../src/database.service";
import { seedIfEmpty } from "../src/seeder";

describe("seedIfEmpty CECM synchronization", () => {
  it("upserts the source-backed CECM roster even when counties already exist", async () => {
    const statements: Array<{ sql: string; params: SqlParam[] }> = [];
    const driver: DbDriver = {
      exec: async () => undefined,
      query: async <T>() => [{ n: 47 }] as T[],
      execute: async (sql, params = []) => {
        statements.push({ sql, params });
      },
      close: async () => undefined,
    };

    await seedIfEmpty(driver, {
      dataDir: join(__dirname, "..", "..", "kenya-county-data"),
      dialect: "sqlite",
    });

    expect(statements).toHaveLength(156);
    expect(statements.every(({ sql }) => sql.includes("ON CONFLICT(id) DO UPDATE"))).toBe(true);
    expect(statements.every(({ params }) => params.length === 8)).toBe(true);
    expect(statements.some(({ params }) => params.includes("Baringo"))).toBe(true);
  });

  it("does not silently skip CECM synchronization on repeated initialization", async () => {
    let executeCount = 0;
    const driver: DbDriver = {
      exec: async () => undefined,
      query: async <T>() => [{ n: 47 }] as T[],
      execute: async () => { executeCount += 1; },
      close: async () => undefined,
    };
    const opts = {
      dataDir: join(__dirname, "..", "..", "kenya-county-data"),
      dialect: "sqlite" as const,
    };

    await seedIfEmpty(driver, opts);
    await seedIfEmpty(driver, opts);

    expect(executeCount).toBe(312);
  });
});

  it("rejects duplicate IDs and invalid dates before the first database write", async () => {
    const sourceDir = join(__dirname, "..", "..", "kenya-county-data");
    const dataset = JSON.parse(readFileSync(join(sourceDir, "data", "cecm", "cecm.json"), "utf8")) as {
      records: Array<Record<string, unknown>>;
    };
    dataset.records[1].id = dataset.records[0].id;
    dataset.records[0].lastUpdated = "2026-02-30";

    const tempDir = mkdtempSync(join(tmpdir(), "kenya-eye-cecm-"));
    const targetDir = join(tempDir, "data", "cecm");
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(join(targetDir, "cecm.json"), JSON.stringify(dataset));

    let writes = 0;
    const driver: DbDriver = {
      exec: async () => undefined,
      query: async <T>() => [{ n: 47 }] as T[],
      execute: async () => { writes += 1; },
      close: async () => undefined,
    };

    try {
      await expect(seedIfEmpty(driver, { dataDir: tempDir, dialect: "sqlite" }))
        .rejects.toThrow(/lastUpdated must be a real/);
      expect(writes).toBe(0);

      dataset.records[0].lastUpdated = "2026-02-28";
      writeFileSync(join(targetDir, "cecm.json"), JSON.stringify(dataset));
      await expect(seedIfEmpty(driver, { dataDir: tempDir, dialect: "sqlite" }))
        .rejects.toThrow(/duplicate id/);
      expect(writes).toBe(0);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
