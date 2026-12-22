// CECM roster e2e: boots the real app against a throwaway sqlite file.
// On an empty database the migration ledger applies 0000_baseline (+0001…0004)
// and server/src/seeder.ts seeds kenya-county-data/data/cecm/cecm.json, so these
// assertions cover migration + seed + controller + mapping end to end.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-cecm-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "cecm-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

interface CecmJson {
  _meta: { lastUpdated: string; sources: string[]; recordCount: number; countiesCovered: number; countiesTotal: number };
  records: Array<{
    id: string;
    county: string;
    name: string;
    portfolio: string;
    appointmentDate: string | null;
    source: string;
    sourceUrl: string;
    lastUpdated: string;
  }>;
}

const dataset: CecmJson = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "kenya-county-data", "data", "cecm", "cecm.json"), "utf8"),
);

describe("GET /api/cecm (sourced County Executive Committee roster)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("serves every seeded record with per-record source attribution", async () => {
    const res = await request(app.getHttpServer()).get("/api/cecm");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(dataset.records.length);
    expect(dataset._meta.recordCount).toBe(dataset.records.length);
    expect(dataset._meta.sources.length).toBeGreaterThan(0);
    expect(dataset._meta.countiesCovered).toBeGreaterThanOrEqual(1);
    for (const row of res.body) {
      expect(typeof row.id).toBe("string");
      expect(row.county.length).toBeGreaterThan(0);
      expect(row.name.length).toBeGreaterThan(0);
      expect(row.portfolio.length).toBeGreaterThan(0);
      if (row.appointmentDate !== null) expect(row.appointmentDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(row.source.length).toBeGreaterThan(0);
      expect(row.sourceUrl).toMatch(/^https:\/\//);
      expect(row.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // Exact published values survive the round trip.
    const orimba = res.body.find((r: { id: string }) => r.id === "cecm-kisumu-01");
    expect(orimba.name).toBe("Mr. Salmon Orimba");
    expect(orimba.county).toBe("Kisumu");
    expect(orimba.portfolio).toContain("Public Service, County Administration");
    expect(orimba.appointmentDate).toBeNull();
    const nairobi = res.body.find((r: { id: string }) => r.id === "cecm-nairobi-city-10");
    expect(nairobi.name).toBe("Mr. Charles Kerich");
    expect(nairobi.portfolio).toBe("CECM – Mobility and Works");
  });

  it("filters by county and free text over name, portfolio and county", async () => {
    const kisumu = await request(app.getHttpServer()).get("/api/cecm?county=Kisumu");
    expect(kisumu.status).toBe(200);
    expect(kisumu.body.length).toBe(dataset.records.filter((r) => r.county === "Kisumu").length);
    expect(kisumu.body.every((r: { county: string }) => r.county === "Kisumu")).toBe(true);

    // q over name only (appears in no portfolio or county).
    const byName = await request(app.getHttpServer()).get("/api/cecm?q=Silantoi");
    expect(byName.status).toBe(200);
    expect(byName.body.length).toBeGreaterThan(0);
    expect(byName.body.every((r: { name: string }) => r.name.toLowerCase().includes("silantoi"))).toBe(true);

    // q over portfolio only — one distinct parameter per predicate (the sqlite
    // driver rewrites each $n, so a reused placeholder would drop matches).
    const byPortfolio = await request(app.getHttpServer()).get("/api/cecm?q=Green%20Nairobi");
    expect(byPortfolio.status).toBe(200);
    expect(byPortfolio.body.length).toBeGreaterThan(0);
    expect(byPortfolio.body.every((r: { portfolio: string }) => r.portfolio.toLowerCase().includes("green nairobi"))).toBe(true);

    // Combined county + q.
    const both = await request(app.getHttpServer()).get("/api/cecm?county=Nakuru&q=health");
    expect(both.status).toBe(200);
    expect(both.body.length).toBeGreaterThan(0);
    expect(both.body.every((r: { county: string; portfolio: string }) => r.county === "Nakuru" && r.portfolio.toLowerCase().includes("health"))).toBe(true);
  });

  it("returns [] for an unknown county (finance-style no-match)", async () => {
    const res = await request(app.getHttpServer()).get("/api/cecm?county=Not%20A%20County");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);

    const q = await request(app.getHttpServer()).get("/api/cecm?q=zzz-no-such-cecm");
    expect(q.status).toBe(200);
    expect(q.body).toEqual([]);
  });

  it("orders by county then name, with coverage meta matching the data", async () => {
    const res = await request(app.getHttpServer()).get("/api/cecm");
    expect(res.status).toBe(200);
    const counties = res.body.map((r: { county: string }) => r.county);
    expect([...counties]).toEqual([...counties].sort());
    expect(new Set(counties).size).toBe(dataset._meta.countiesCovered);
    expect(dataset._meta.countiesCovered).toBeLessThanOrEqual(dataset._meta.countiesTotal);
  });
});
