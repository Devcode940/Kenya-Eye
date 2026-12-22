// Budget absorption e2e: boots the real app against a throwaway sqlite file.
// On an empty database the migration ledger applies0000_baseline (+0001/0002)
// and server/src/seeder.ts seeds kenya-county-data/data/absorption/absorption.json,
// so these assertions cover migration + seed + controller + mapping end to end.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-absorption-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "absorption-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

interface AbsorptionJson {
  _meta: { lastUpdated: string; sources: unknown[] };
  records: Array<{
    id: string;
    level: string;
    entity: string | null;
    fiscalYear: string;
    reportingPeriod: string;
    approvedBudget: number;
    source: string;
    sourceUrl: string;
    sourceReportDate: string;
    lastUpdated: string;
  }>;
}

const dataset: AbsorptionJson = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "kenya-county-data", "data", "absorption", "absorption.json"), "utf8"),
);

describe("GET /api/budget-absorption (CoB BIRR dataset)", () => {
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

  it("serves every seeded record with source attribution", async () => {
    const res = await request(app.getHttpServer()).get("/api/budget-absorption");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(dataset.records.length);
    for (const row of res.body) {
      expect(typeof row.id).toBe("string");
      expect(["national", "county"]).toContain(row.level);
      expect(row.approvedBudget).toBeGreaterThan(0);
      expect(typeof row.actualExpenditure).toBe("number");
      expect(typeof row.overallAbsorption).toBe("number");
      expect(row.source.length).toBeGreaterThan(0);
      expect(row.sourceUrl).toMatch(/^https:\/\//);
      expect(row.sourceReportDate).toMatch(/^\d{4}(-\d{2}){0,2}$/);
      expect(row.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // Rows with no published rate stay null — never a fabricated zero.
    const missingRate = res.body.find((r: { id: string }) => r.id === "ng-fy2024-25-annual");
    expect(missingRate.developmentAbsorption).toBeNull();
    expect(missingRate.recurrentAbsorption).toBe(94);
  });

  it("filters by level, fiscal year, period and county", async () => {
    const national = await request(app.getHttpServer()).get("/api/budget-absorption?level=national");
    expect(national.status).toBe(200);
    expect(national.body.length).toBe(dataset.records.filter((r) => r.level === "national").length);
    expect(national.body.every((r: { level: string }) => r.level === "national")).toBe(true);

    const fy = await request(app.getHttpServer()).get("/api/budget-absorption?fy=2023/24");
    expect(fy.status).toBe(200);
    expect(fy.body.length).toBeGreaterThan(0);
    expect(fy.body.every((r: { fiscalYear: string }) => r.fiscalYear === "2023/24")).toBe(true);

    const annual = await request(app.getHttpServer()).get("/api/budget-absorption?period=annual");
    expect(annual.status).toBe(200);
    expect(annual.body.every((r: { reportingPeriod: string }) => r.reportingPeriod === "annual")).toBe(true);

    const nairobi = await request(app.getHttpServer()).get("/api/budget-absorption?county=Nairobi");
    expect(nairobi.status).toBe(200);
    expect(nairobi.body.length).toBeGreaterThan(0);
    expect(
      nairobi.body.every((r: { entity: string | null }) => typeof r.entity === "string" && r.entity.includes("Nairobi")),
    ).toBe(true);
  });

  it("returns [] for unknown enum filter values (finance-style no-match)", async () => {
    const badLevel = await request(app.getHttpServer()).get("/api/budget-absorption?level=provincial");
    expect(badLevel.status).toBe(200);
    expect(badLevel.body).toEqual([]);

    const badPeriod = await request(app.getHttpServer()).get("/api/budget-absorption?period=biennial");
    expect(badPeriod.status).toBe(200);
    expect(badPeriod.body).toEqual([]);

    const badFy = await request(app.getHttpServer()).get("/api/budget-absorption?fy=1999/00");
    expect(badFy.status).toBe(200);
    expect(badFy.body).toEqual([]);
  });

  it("orders newest fiscal year first with aggregates before named counties", async () => {
    const res = await request(app.getHttpServer()).get("/api/budget-absorption");
    expect(res.status).toBe(200);
    const years = res.body.map((r: { fiscalYear: string }) => r.fiscalYear);
    expect(years[0]).toBe("2024/25");
    expect([...years].sort().reverse()).toEqual(years);
    const firstCountyIdx = res.body.findIndex((r: { level: string }) => r.level === "county");
    expect(firstCountyIdx).toBeGreaterThan(0);
    expect(res.body[firstCountyIdx].entity).toBeNull(); // all-counties aggregate precedes named rows
  });
});
