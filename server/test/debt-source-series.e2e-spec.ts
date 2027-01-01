// End-to-end contract for the source-specific debt register. Boots the real
// app against a throwaway SQLite file so migration 0019 + independent seed +
// controller mapping are all exercised without touching the development DB.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-debt-source-series-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "debt-source-series-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

const dataset = JSON.parse(
  readFileSync(join(__dirname, "..", "..", "kenya-county-data", "data", "debt", "source-series.json"), "utf8"),
) as {
  records: Array<{ id: string; amount: number | null; unit: string; provisional: boolean }>;
  reconciliations: Array<{ id: string }>;
};

describe("GET /api/debt-source-series (source-specific debt/fiscal register)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("serves every observation with its published unit and provenance", async () => {
    const res = await request(app.getHttpServer()).get("/api/debt-source-series").expect(200);
    expect(res.body).toHaveLength(dataset.records.length);
    const annex = res.body.find((row: { id: string }) => row.id === "treasury-sep-instrument-t-bills");
    expect(annex).toMatchObject({ amount: 1206511.55, unit: "Ksh millions" });
    expect(annex.sourceUrl).toMatch(/^https:\/\//);
    expect(annex.extract).toBe("ingestion/debt/sources/treasury-debt-bulletin-2026-09.txt");
    const nullGrant = res.body.find((row: { id: string; period: string; asOf: string; group: string }) => row.period === "FY 2026/27" && row.asOf === "2026-07-31" && row.group === "grants");
    expect(nullGrant).toMatchObject({ amount: null, provisional: true });
    const septemberCbk = res.body.find((row: { id: string }) => row.id === "cbk-weekly-t10-sep-2026-total");
    expect(septemberCbk.provisional).toBe(true);
    const percent = res.body.find((row: { id: string }) => row.id === "cbk-weekly-t8-2026-12-18-total");
    expect(percent).toMatchObject({ amount: null, unit: "percent", sharePct: 100 });
    const table7Share = res.body.find((row: { id: string }) => row.id === "cbk-weekly-t7-2026-12-18-tbills-securities-share");
    expect(table7Share).toMatchObject({ amount: null, unit: "percent", sharePct: 15.51 });
    const chart2Share = res.body.find((row: { id: string }) => row.id === "treasury-sep-chart2-eurobonds");
    expect(chart2Share).toMatchObject({ amount: null, unit: "percent", sharePct: 23.7 });
    const publishedDash = res.body.find((row: { id: string }) => row.id === "treasury-sep-credit-bilateral-finland");
    expect(publishedDash).toMatchObject({ amount: null, sharePct: null });
    expect(publishedDash.basis).toContain("'-'");
  });

  it("combines filters and returns an empty array for an unknown kind", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/debt-source-series?series=cbk-weekly-2026-12-24-table-10&kind=stock&asOf=2026-09-30")
      .expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((row: { series: string; kind: string; asOf: string }) =>
      row.series === "cbk-weekly-2026-12-24-table-10" && row.kind === "stock" && row.asOf === "2026-09-30",
    )).toBe(true);
    const fiscalPeriod = await request(app.getHttpServer())
      .get("/api/debt-source-series?period=FY%202026%2F27&group=grants")
      .expect(200);
    expect(fiscalPeriod.body.length).toBeGreaterThan(0);
    expect(fiscalPeriod.body.every((row: { period: string; group: string }) => row.period === "FY 2026/27" && row.group === "grants")).toBe(true);
    const bad = await request(app.getHttpServer()).get("/api/debt-source-series?kind=not-a-kind").expect(200);
    expect(bad.body).toEqual([]);
  });

  it("serves pairwise reconciliations without averaging or dropping provenance", async () => {
    const res = await request(app.getHttpServer()).get("/api/debt-source-series/reconciliations").expect(200);
    expect(res.body).toHaveLength(dataset.reconciliations.length);
    const august = res.body.find((row: { id: string }) => row.id === "recon-treasury-cbk-2026-08-domestic");
    expect(august).toMatchObject({ status: "material difference", differenceKshBillions: 7.63 });
    expect(august.left).toMatchObject({ amount: 7668.39, unit: "Ksh billions" });
    expect(august.right).toMatchObject({ amount: 7676.02, unit: "Ksh billions" });
    expect(august.left.sourceUrl).toMatch(/^https:\/\//);
    expect(august.right.sourceUrl).toMatch(/^https:\/\//);
    const september = res.body.find((row: { id: string }) => row.id === "recon-treasury-cbk-2026-09-total");
    expect(september.right.provisional).toBe(true);
    expect(september.left.provisional).toBe(false);
    const oneSource = res.body.find((row: { id: string }) => row.id === "recon-cbk-weekly-2026-12-18-domestic-only");
    expect(oneSource).toMatchObject({ status: "one source only", differenceKshBillions: null, left: null });
    expect(oneSource.right.amount).toBe(8047.09);
  });

  it("filters reconciliation status and handles unknown values", async () => {
    const res = await request(app.getHttpServer()).get("/api/debt-source-series/reconciliations?status=material%20difference").expect(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((row: { status: string }) => row.status === "material difference")).toBe(true);
    const bad = await request(app.getHttpServer()).get("/api/debt-source-series/reconciliations?status=confirming").expect(200);
    expect(bad.body).toEqual([]);
  });
});
