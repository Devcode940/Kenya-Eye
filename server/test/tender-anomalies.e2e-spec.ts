// Tender anomalies e2e: boots the real app against a throwaway sqlite file.
// On an empty database the migration ledger applies 0000_baseline (+0001/0002/0003)
// and server/src/seeder.ts seeds kenya-county-data/data/tender-anomalies/tender-anomalies.json,
// so these assertions cover migration + seed + controller + mapping end to end.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-tender-anomalies-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "tender-anomalies-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

interface TenderAnomaliesJson {
  _meta: { lastUpdated: string; sources: string[]; recordCount: number };
  records: Array<{
    id: string;
    entity: string;
    tenderReference: string | null;
    anomalyType: string;
    amountKes: number | null;
    status: string;
    reportingDate: string;
    source: string;
    sourceUrl: string;
    lastUpdated: string;
  }>;
}

const TYPES = [
  "conflict_of_interest",
  "restricted_procurement_abuse",
  "contract_variation",
  "missing_documentation",
  "shell_related_companies",
  "advance_payment_incomplete_work",
  "tender_splitting",
  "failure_to_declare_interest",
  "other",
];
const STATUSES = ["under_investigation", "charged", "resolved", "flagged_in_audit"];

const dataset: TenderAnomaliesJson = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "kenya-county-data", "data", "tender-anomalies", "tender-anomalies.json"), "utf8"),
);

describe("GET /api/tender-anomalies (OAG/EACC/PPARB/PPRA dataset)", () => {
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
    const res = await request(app.getHttpServer()).get("/api/tender-anomalies");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(dataset.records.length);
    expect(dataset._meta.recordCount).toBe(dataset.records.length);
    expect(dataset._meta.sources.length).toBeGreaterThan(0);
    for (const row of res.body) {
      expect(typeof row.id).toBe("string");
      expect(row.entity.length).toBeGreaterThan(0);
      expect(TYPES).toContain(row.anomalyType);
      expect(STATUSES).toContain(row.status);
      if (row.amountKes !== null) expect(row.amountKes).toBeGreaterThan(0);
      expect(row.reportingDate).toMatch(/^\d{4}(-\d{2}){0,2}$/);
      expect(row.source.length).toBeGreaterThan(0);
      expect(row.sourceUrl).toMatch(/^https:\/\//);
      expect(row.lastUpdated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    // Exact source figures survive the round trip, nulls stay null.
    const env = res.body.find((r: { id: string }) => r.id === "eacc-environment-clerk-2026");
    expect(env.amountKes).toBe(385993652.65);
    const west = res.body.find((r: { id: string }) => r.id === "eacc-west-pokot-2026");
    expect(west.amountKes).toBeNull();
    expect(west.tenderReference).toBe("CGWP/T/009/2025-2026");
    const kplc = res.body.find((r: { id: string }) => r.id === "pparb-kplc-guarding-2026");
    expect(kplc.amountKes).toBe(1860000000);
    expect(kplc.tenderReference).toBe("KPI/9A.2/OT/069/SS/25-26");
    expect(kplc.status).toBe("resolved");
  });

  it("filters by anomaly type, status, entity and free text", async () => {
    const typed = await request(app.getHttpServer()).get("/api/tender-anomalies?type=conflict_of_interest");
    expect(typed.status).toBe(200);
    expect(typed.body.length).toBe(dataset.records.filter((r) => r.anomalyType === "conflict_of_interest").length);
    expect(typed.body.every((r: { anomalyType: string }) => r.anomalyType === "conflict_of_interest")).toBe(true);

    const charged = await request(app.getHttpServer()).get("/api/tender-anomalies?status=charged");
    expect(charged.status).toBe(200);
    expect(charged.body.length).toBeGreaterThan(0);
    expect(charged.body.every((r: { status: string }) => r.status === "charged")).toBe(true);

    const entity = await request(app.getHttpServer()).get("/api/tender-anomalies?entity=Kitui");
    expect(entity.status).toBe(200);
    expect(entity.body.length).toBe(dataset.records.filter((r) => r.entity.includes("Kitui")).length);

    const q = await request(app.getHttpServer()).get("/api/tender-anomalies?q=Nakuru");
    expect(q.status).toBe(200);
    expect(q.body.length).toBeGreaterThan(0);
    expect(q.body.every((r: { entity: string }) => r.entity.toLowerCase().includes("nakuru"))).toBe(true);
  });

  it("returns [] for unknown enum filter values (finance-style no-match)", async () => {
    const badType = await request(app.getHttpServer()).get("/api/tender-anomalies?type=bribery");
    expect(badType.status).toBe(200);
    expect(badType.body).toEqual([]);

    const badStatus = await request(app.getHttpServer()).get("/api/tender-anomalies?status=convicted");
    expect(badStatus.status).toBe(200);
    expect(badStatus.body).toEqual([]);
  });

  it("searches tender references and sources (distinct params) and matches entity case-insensitively", async () => {
    // Reference-only match: KPI/9A.2/OT/069/SS/25-26 appears in no entity —
    // this regressed when one $n placeholder was reused across the OR clause.
    const ref = await request(app.getHttpServer()).get("/api/tender-anomalies?q=KPI%2F9A.2");
    expect(ref.status).toBe(200);
    expect(ref.body).toHaveLength(1);
    expect(ref.body[0].id).toBe("pparb-kplc-guarding-2026");

    // Source-only match: "nullifying" appears in no entity or reference.
    const src = await request(app.getHttpServer()).get("/api/tender-anomalies?q=nullifying");
    expect(src.status).toBe(200);
    expect(src.body).toHaveLength(1);
    expect(src.body[0].id).toBe("pparb-kplc-guarding-2026");

    // entity= must be case-insensitive on every dialect (SQLite LIKE already is,
    // PostgreSQL LIKE is not — the filter now folds both sides).
    const lower = await request(app.getHttpServer()).get("/api/tender-anomalies?entity=kitui");
    const upper = await request(app.getHttpServer()).get("/api/tender-anomalies?entity=KITUI");
    expect(lower.status).toBe(200);
    expect(upper.status).toBe(200);
    expect(lower.body).toHaveLength(2);
    expect(upper.body.map((r: { id: string }) => r.id)).toEqual(lower.body.map((r: { id: string }) => r.id));
  });

  it("orders newest reporting date first", async () => {
    const res = await request(app.getHttpServer()).get("/api/tender-anomalies");
    expect(res.status).toBe(200);
    const dates = res.body.map((r: { reportingDate: string }) => r.reportingDate);
    expect(dates[0]).toBe("2026-10-30");
    expect([...dates].sort().reverse()).toEqual(dates);
    // All four case statuses are represented in the dataset.
    expect(new Set(res.body.map((r: { status: string }) => r.status)).size).toBe(4);
  });
});
