// Contract coverage for the current/history read-model boundary and the public
// list/search query contract. The real Nest app runs against throwaway SQLite.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-history-contract-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "history-contract-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { DatabaseService } from "../src/database.service";
import { hashPassword } from "../src/auth/scrypt";

const HISTORICAL_IDS = [
  "pres-jomo-kenyatta",
  "pres-daniel-arap-moi",
  "pres-mwai-kibaki",
  "pres-uhuru-kenyatta",
  "dp-ruto",
  "dp-gachagua",
];

describe("current and historical officeholder API contracts", () => {
  let app: INestApplication;
  let db: DatabaseService;

  beforeAll(async () => {
    process.env.ADMIN_PASSWORD_HASH = hashPassword("history-contract-password", Buffer.alloc(16, 9));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }));
    await app.init();
    db = app.get(DatabaseService);
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("serves only the six approved former officeholders with source metadata", async () => {
    const res = await request(app.getHttpServer()).get("/api/historical-officeholders").expect(200);
    expect(res.body.total).toBe(6);
    expect(res.body.items).toHaveLength(6);
    expect(res.body.items.map((item: { id: string }) => item.id).sort()).toEqual([...HISTORICAL_IDS].sort());
    for (const item of res.body.items) {
      expect(item.verified).toBe(false);
      expect(item.isFormer).toBe(true);
      expect(item.party).toBe("");
      expect(item.bioSource).toBeTruthy();
      expect(item.sourceUrl).toMatch(/^https:\/\//);
      expect(item.termStart).toMatch(/^\d{4}$/);
      expect(item.termEnd).toMatch(/^\d{4}$/);
    }
  });

  it("keeps historical IDs out of current representatives and search people", async () => {
    const historical = await db.query<{ id: string }>("SELECT id FROM historical_officeholders");
    const historicalIds = new Set(historical.map((row) => row.id));
    const current = await request(app.getHttpServer()).get("/api/representatives?limit=500").expect(200);
    expect(Array.isArray(current.body)).toBe(true);
    const currentIds = new Set(current.body.map((row: { id: string }) => row.id));
    for (const id of historicalIds) expect(currentIds.has(id)).toBe(false);

    for (const q of ["Jomo", "Gachagua", "Kibaki"]) {
      const search = await request(app.getHttpServer()).get(`/api/search?q=${q}`).expect(200);
      expect(search.body.people.some((row: { id: string }) => historicalIds.has(row.id))).toBe(false);
    }
  });

  it("keeps public representative statistics equal to the current table only", async () => {
    const current = await db.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM representatives");
    const historical = await db.queryOne<{ n: number | string }>("SELECT COUNT(*) AS n FROM historical_officeholders");
    const currentCount = Number(current?.n ?? 0);
    const historicalCount = Number(historical?.n ?? 0);
    const res = await request(app.getHttpServer()).get("/api/public-stats").expect(200);
    expect(typeof res.body.representatives).toBe("number");
    expect(res.body.representatives).toBe(currentCount);
    expect(res.body.representatives).not.toBe(currentCount + historicalCount);
  });

  it("bounds representative, county, and county-detail pages with metadata", async () => {
    const reps = await request(app.getHttpServer()).get("/api/representatives?limit=2&offset=1").expect(200);
    expect(reps.body).toHaveLength(2);
    expect(Number(reps.headers["x-total-count"])).toBeGreaterThan(2);
    expect(reps.headers["x-limit"]).toBe("2");
    expect(reps.headers["x-offset"]).toBe("1");

    const counties = await request(app.getHttpServer()).get("/api/counties?limit=2&offset=1").expect(200);
    expect(counties.body).toHaveLength(2);
    expect(counties.body[0].code).toBe(2);
    expect(counties.headers["x-total-count"]).toBe("47");

    const detail = await request(app.getHttpServer()).get("/api/counties/47?limit=1&offset=0").expect(200);
    expect(detail.body.representatives).toHaveLength(1);
    expect(Number(detail.headers["x-total-count"])).toBeGreaterThan(1);
  });

  it("applies county filters and bounded search result groups", async () => {
    const reps = await request(app.getHttpServer()).get("/api/representatives?countyCode=47&limit=500").expect(200);
    expect(reps.body.length).toBeGreaterThan(0);
    expect(reps.body.every((row: { county_code: number }) => row.county_code === 47)).toBe(true);

    const search = await request(app.getHttpServer())
      .get("/api/search?q=Nairobi&countyCode=47&limit=1&offset=0")
      .expect(200);
    expect(search.body.counties.length).toBeLessThanOrEqual(1);
    expect(search.body.people.length).toBeLessThanOrEqual(1);
    expect(search.body.finance.length).toBeLessThanOrEqual(1);
    expect(search.body.counties.every((row: { code: number }) => row.code === 47)).toBe(true);
    expect(search.body.people.every((row: { county_code: number }) => row.county_code === 47)).toBe(true);
    expect(search.body.finance.every((row: { county_code: number }) => row.county_code === 47)).toBe(true);
    expect(search.body.pagination.limit).toBe(1);
    expect(search.body.pagination.people.total).toBeGreaterThan(0);
  });

  it("rejects invalid limits, offsets, county codes, and overlong searches", async () => {
    const longQuery = "a".repeat(201);
    const paths = [
      "/api/representatives?limit=0",
      "/api/representatives?limit=501",
      "/api/representatives?offset=-1",
      "/api/representatives?countyCode=0",
      "/api/representatives?countyCode=48",
      "/api/representatives?countyCode=abc",
      `/api/representatives?q=${longQuery}`,
      "/api/search?limit=0",
      "/api/search?offset=100001",
      "/api/search?countyCode=48",
      `/api/search?q=${longQuery}`,
      "/api/historical-officeholders?limit=501",
    ];
    for (const path of paths) {
      await request(app.getHttpServer()).get(path).expect(400);
    }
  });

  it("migrates the county/level indexes used by the read models", async () => {
    const indexes = await db.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ($1,$2,$3)",
      ["idx_reps_level", "idx_reps_county_title_name", "idx_historical_level"],
    );
    expect(indexes.map((row) => row.name).sort()).toEqual([
      "idx_historical_level",
      "idx_reps_county_title_name",
      "idx_reps_level",
    ]);
  });
});
