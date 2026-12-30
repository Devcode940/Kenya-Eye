// Shared data access for the NestJS API. Three drivers, one interface:
//   - sqlite (default): sql.js WASM SQLite, zero-config dev, file persisted to dev.db
//   - pglite:           REAL embedded PostgreSQL (WASM build) — production-grade engine
//                       without a server; data persisted to a dataDir (or :memory:)
//   - pg:               client-server PostgreSQL via KYG_DATABASE_URL (e.g. RDS, Cloud SQL)
// Selected with KYG_DB_DRIVER=sqlite|pglite|pg. All SQL uses $1..$n placeholders;
// the sqlite driver rewrites them to ? before binding. On first run (or when empty)
// the schema is applied and the JSON dataset is seeded (see seeder.ts).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import initSqlJs, { type Database as SqlJsDatabase } from "sql.js";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { seedHistoricalOfficeholders, seedIfEmpty } from "./seeder";
import { ensureMigrations } from "./migrations";

const REPO_ROOT = join(__dirname, "..", "..");
const DATA_DIR = join(REPO_ROOT, "kenya-county-data");

export type SqlParam = string | number | null;

export interface DbDriver {
  /** Multi-statement raw SQL (schema apply). No parameters. */
  exec(sql: string): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  execute(sql: string, params?: SqlParam[]): Promise<void>;
  /** Execute a write statement with RETURNING and persist it atomically. */
  executeReturning<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  close(): Promise<void>;
}

/* ---------------- SQLite (sql.js) ---------------- */

class SqliteDriver implements DbDriver {
  private constructor(
    private readonly db: SqlJsDatabase,
    private readonly file: string,
  ) {}

  static async create(file: string): Promise<SqliteDriver> {
    const SQL = await initSqlJs();
    const db = new SQL.Database(existsSync(file) ? readFileSync(file) : undefined);
    return new SqliteDriver(db, file);
  }

  private static toSqlite(sql: string): string {
    return sql.replace(/\$(\d+)/g, "?");
  }

  private persist() {
    writeFileSync(this.file, Buffer.from(this.db.export()));
  }

  async exec(sql: string): Promise<void> {
    this.db.run(sql);
    this.persist();
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const stmt = this.db.prepare(SqliteDriver.toSqlite(sql));
    try {
      stmt.bind(params as never);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<void> {
    this.db.run(SqliteDriver.toSqlite(sql), params as never);
    this.persist();
  }

  async executeReturning<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const stmt = this.db.prepare(SqliteDriver.toSqlite(sql));
    const rows: T[] = [];
    try {
      stmt.bind(params as never);
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
    } finally {
      stmt.free();
    }
    this.persist();
    return rows;
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

/* ---------------- Embedded Postgres (PGlite) ---------------- */

class PgliteDriver implements DbDriver {
  private constructor(private readonly db: PGlite) {}

  /** Empty/undefined dataDir → in-memory database (used by tests). */
  static async create(dataDir?: string): Promise<PgliteDriver> {
    const dir = dataDir && dataDir.trim() ? dataDir.trim() : undefined;
    const db = dir ? new PGlite(dir) : new PGlite();
    await db.waitReady;
    return new PgliteDriver(db);
  }

  async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const res = await this.db.query(sql, params);
    return res.rows as T[];
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<void> {
    await this.db.query(sql, params);
  }

  async executeReturning<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const result = await this.db.query(sql, params);
    return result.rows as T[];
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}

/* ---------------- Client-server PostgreSQL (pg) ---------------- */

class PgDriver implements DbDriver {
  private constructor(private readonly pool: pg.Pool) {}

  static create(connectionString: string): PgDriver {
    return new PgDriver(new pg.Pool({ connectionString, max: 10 }));
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const res = await this.pool.query(sql, params);
    return res.rows as T[];
  }

  async execute(sql: string, params: SqlParam[] = []): Promise<void> {
    await this.pool.query(sql, params);
  }

  async executeReturning<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    const result = await this.pool.query(sql, params);
    return result.rows as T[];
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/* ---------------- NestJS facade ---------------- */

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private driver!: DbDriver;
  /** Human-readable description, e.g. "sqlite(dev.db)" — surfaced by /api/health. */
  readonly description: string;
  readonly dialect: "sqlite" | "postgres";

  constructor() {
    const name = process.env.KYG_DB_DRIVER ?? "sqlite";
    const file = process.env.KYG_DB_FILE ?? join(DATA_DIR, "backend", name === "pglite" ? "dev.pglite" : "dev.db");
    if (name === "pglite") {
      this.description = `postgres(pglite:${process.env.KYG_DB_FILE ?? "memory"})`;
      this.dialect = "postgres";
      this.target = { kind: "pglite", file };
    } else if (name === "pg") {
      if (!process.env.KYG_DATABASE_URL) {
        throw new Error("KYG_DB_DRIVER=pg requires KYG_DATABASE_URL (e.g. postgres://user:pass@host:5432/db)");
      }
      this.description = "postgres(pg)";
      this.dialect = "postgres";
      this.target = { kind: "pg", url: process.env.KYG_DATABASE_URL };
    } else {
      this.description = `sqlite(${file.split("/").pop()})`;
      this.dialect = "sqlite";
      this.target = { kind: "sqlite", file };
    }
  }

  private target: { kind: "sqlite"; file: string } | { kind: "pglite"; file: string } | { kind: "pg"; url: string };

  async onModuleInit(): Promise<void> {
    if (this.target.kind === "sqlite") this.driver = await SqliteDriver.create(this.target.file);
    else if (this.target.kind === "pglite") this.driver = await PgliteDriver.create(process.env.KYG_DB_FILE);
    else this.driver = PgDriver.create(this.target.url);

    // Baseline + forward migrations first (ledger: schema_migrations), then seed.
    await ensureMigrations(this.driver, { dataDir: DATA_DIR, dialect: this.dialect });
    await seedIfEmpty(this.driver, {
      dataDir: DATA_DIR,
      dialect: this.dialect,
    });
    // History is independent of the current-only seed: existing databases must
    // receive it too, rather than returning early because counties exist.
    await seedHistoricalOfficeholders(this.driver, {
      dataDir: DATA_DIR,
      dialect: this.dialect,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.driver?.close();
  }

  query<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return this.driver.query<T>(sql, params);
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    const rows = await this.driver.query<T>(sql, params);
    return rows[0];
  }

  execute(sql: string, params: SqlParam[] = []): Promise<void> {
    return this.driver.execute(sql, params);
  }

  executeReturning<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): Promise<T[]> {
    return this.driver.executeReturning<T>(sql, params);
  }

  async resolveCountyCode(countyCode?: number | null, countyName?: string | null): Promise<number | null> {
    if (countyCode && Number.isInteger(countyCode)) {
      const hit = await this.queryOne<{ code: number }>("SELECT code FROM counties WHERE code = $1", [countyCode]);
      return hit ? hit.code : null;
    }
    if (countyName) {
      const hit = await this.queryOne<{ code: number }>("SELECT code FROM counties WHERE name = $1", [countyName]);
      return hit ? hit.code : null;
    }
    return null;
  }
}
