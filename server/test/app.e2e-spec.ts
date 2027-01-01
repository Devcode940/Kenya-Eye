// End-to-end API tests. Boot the real Nest application against a throwaway SQLite
// file — every controller, the auth guard, validation and the $n→? translation path
// are exercised. The embedded-Postgres (PGlite) path is verified by test/smoke.mjs,
// which runs the same checks against real PostgreSQL outside jest's vm (PGlite needs
// the native loader for its WASM imports).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-e2e-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "e2e-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/scrypt";
import { DatabaseService } from "../src/database.service";

const ADMIN_PASSWORD = "test-admin-password";

describe("Kenya GovDash API (e2e, throwaway SQLite)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.ADMIN_PASSWORD_HASH = hashPassword(ADMIN_PASSWORD, Buffer.alloc(16, 7));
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

  it("GET /api/health → ok, sqlite driver, 47 counties", async () => {
    const res = await request(app.getHttpServer()).get("/api/health").expect(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.dialect).toBe("sqlite");
    expect(res.body.counties).toBe(47);
  });

  it("GET /api/counties → 47 rows ordered by code", async () => {
    const res = await request(app.getHttpServer()).get("/api/counties").expect(200);
    expect(res.body).toHaveLength(47);
    expect(res.body[0].code).toBe(1);
  });

  it("GET /api/counties/47 → Nairobi City + representatives", async () => {
    const res = await request(app.getHttpServer()).get("/api/counties/47").expect(200);
    expect(res.body.name).toBe("Nairobi City");
    expect(Array.isArray(res.body.representatives)).toBe(true);
    expect(res.body.representatives.length).toBeGreaterThan(0);
  });

  it("GET /api/counties/999 → 404", async () => {
    await request(app.getHttpServer()).get("/api/counties/999").expect(404);
  });

  it("GET /api/counties/32/projects → domain row", async () => {
    const res = await request(app.getHttpServer()).get("/api/counties/32/projects").expect(200);
    expect(res.body.county_code).toBe(32);
    expect(res.body.row).not.toBeNull();
  });

  it("GET /api/counties/1/definitely-not-a-domain → 404", async () => {
    await request(app.getHttpServer()).get("/api/counties/1/definitely-not-a-domain").expect(404);
  });

  it("GET /api/finance?fy=2023/24 → national + county rows", async () => {
    const res = await request(app.getHttpServer()).get("/api/finance?fy=2023/24").expect(200);
    expect(res.body.national.length).toBeGreaterThan(0);
    expect(res.body.counties.length).toBeGreaterThan(0);
  });

  it("GET /api/finance?format=csv → text/csv with header", async () => {
    const res = await request(app.getHttpServer()).get("/api/finance?format=csv").expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text).toContain("county,fy,approvedBudget");
  });

  it("GET /api/search?q=nakuru → finds the county and people", async () => {
    const res = await request(app.getHttpServer()).get("/api/search?q=nakuru").expect(200);
    expect(res.body.counties.map((c: { name: string }) => c.name)).toContain("Nakuru");
    expect(res.body.people.length).toBeGreaterThan(0);
  });

  it("GET /api/reports and /api/devolution → FY history", async () => {
    const reports = await request(app.getHttpServer()).get("/api/reports").expect(200);
    expect(reports.body.reports.length).toBeGreaterThanOrEqual(12);
    const devolution = await request(app.getHttpServer()).get("/api/devolution").expect(200);
    expect(devolution.body.length).toBeGreaterThanOrEqual(12);
  });

  it("admin routes reject anonymous access (401)", async () => {
    await request(app.getHttpServer()).get("/api/feedback").expect(401);
    await request(app.getHttpServer()).get("/api/alerts").expect(401);
    await request(app.getHttpServer()).get("/api/whistleblower").expect(401);
    await request(app.getHttpServer()).patch("/api/feedback/does-not-exist").send({ status: "Closed" }).expect(401);
  });

  it("admin login: wrong password 401, right password 200", async () => {
    await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: "wrong-password" }).expect(401);
    const res = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD }).expect(200);
    expect(res.body.token).toBeTruthy();
  });

  it("feedback: create → anonymous cannot list → admin can → triage status round-trip", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/feedback")
      .send({ name: "E2E Tester", county: "Nakuru", topic: "Roads", message: "Pothole on the test highway." })
      .expect(201);

    await request(app.getHttpServer()).get("/api/feedback").expect(401);

    const login = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD }).expect(200);
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const list = await request(app.getHttpServer()).get("/api/feedback").set(auth).expect(200);
    const mine = list.body.find((f: { id: string }) => f.id === created.body.id);
    expect(mine).toBeDefined();
    expect(mine.county_name).toBe("Nakuru");

    const patched = await request(app.getHttpServer())
      .patch(`/api/feedback/${created.body.id}`)
      .set(auth)
      .send({ status: "Under review" })
      .expect(200);
    expect(patched.body.status).toBe("Under review");
    expect(patched.body.history).toHaveLength(2);
  });

  it("whistleblower: secret-gated status, no metadata leak, admin triage with token", async () => {
    const created = await request(app.getHttpServer())
      .post("/api/whistleblower")
      .send({ wrappedKey: "d3JhcHBlZA==", iv: "aXY=", ciphertext: "Y2lwaGVy", category: "Procurement", county: "Nakuru" })
      .expect(201);
    const ticket: string = created.body.ticket;
    const trackingSecret: string = created.body.trackingSecret;
    expect(ticket).toMatch(/^WB-[A-F0-9]{32}$/);
    expect(trackingSecret).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const db = app.get(DatabaseService);
    const stored = await db.queryOne<{ tracking_secret_hash: string }>(
      "SELECT tracking_secret_hash FROM whistleblower_envelopes WHERE id = $1",
      [ticket],
    );
    expect(stored?.tracking_secret_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(stored?.tracking_secret_hash).not.toBe(trackingSecret);

    await request(app.getHttpServer())
      .post("/api/whistleblower/status")
      .send({ ticket, trackingSecret: "A".repeat(43) })
      .expect(404);

    const pub = await request(app.getHttpServer())
      .post("/api/whistleblower/status")
      .send({ ticket, trackingSecret })
      .expect(200);
    expect(pub.body.status).toBe("Queued");
    expect(pub.body).not.toHaveProperty("category");
    expect(pub.body).not.toHaveProperty("county_name");
    expect(pub.body).not.toHaveProperty("history");
    expect(pub.body).not.toHaveProperty("tracking_secret_hash");

    // Legacy short ticket identifiers must not remain publicly enumerable.
    await request(app.getHttpServer())
      .post("/api/whistleblower/status")
      .send({ ticket: "WB-ABCDEF12", trackingSecret })
      .expect(404);

    const login = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD }).expect(200);
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const patched = await request(app.getHttpServer()).patch(`/api/whistleblower/${ticket}`).set(auth).send({ status: "Under review" }).expect(200);
    expect(patched.body.status).toBe("Under review");
    expect(patched.body.wrapped_key).toBe("d3JhcHBlZA==");
  });

  it("alerts: subscribe → anonymous cannot list (emails are PII) → admin can", async () => {
    await request(app.getHttpServer())
      .post("/api/alerts")
      .send({ email: "e2e@example.com", county: "Kisumu", metric: "overallAbsorption", threshold: 65 })
      .expect(201);

    await request(app.getHttpServer()).get("/api/alerts").expect(401);

    const login = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD }).expect(200);
    const res = await request(app.getHttpServer()).get("/api/alerts").set({ Authorization: `Bearer ${login.body.token}` }).expect(200);
    expect(res.body.map((a: { email: string }) => a.email)).toContain("e2e@example.com");
  });

  it("keeps CECMs out of the elected directory and serves only source-backed CECM records", async () => {
    const elected = await request(app.getHttpServer()).get("/api/representatives").expect(200);
    expect(elected.body).toHaveLength(437);
    expect(elected.body.filter((row: { level: string }) => row.level === "Constituency")).toHaveLength(289);
    const countySenators = elected.body.filter((row: { title: string }) => row.title.startsWith("Senator,"));
    expect(countySenators).toHaveLength(47);
    expect(countySenators.every((row: { source_url: string }) => /^https:\/\/www\.parliament\.go\.ke\//.test(row.source_url))).toBe(true);
    expect(new Set(elected.body.filter((row: { level: string }) => row.level === "Constituency").map((row: { jurisdiction: string }) => row.jurisdiction)).size).toBe(289);
    const dagorettiSouth = elected.body.find((row: { jurisdiction: string }) => row.jurisdiction === "Dagoretti South");
    expect(dagorettiSouth?.county_code).toBe(47);
    expect(dagorettiSouth?.full_name).toBe("Waweru John Kiarie");
    expect(elected.body.some((row: { title: string }) => /^CECM/i.test(row.title))).toBe(false);
    expect(elected.body.some((row: { full_name: string }) => /Not publicly verified/i.test(row.full_name))).toBe(false);

    const cecms = await request(app.getHttpServer()).get("/api/cecm").expect(200);
    expect(cecms.body).toHaveLength(156);
    expect(cecms.body.every((row: { sourceUrl: string; name: string }) => /^https:\/\//.test(row.sourceUrl) && !/Not publicly verified/i.test(row.name))).toBe(true);
  });

  it("GET /api/public-stats → public, non-PII counts", async () => {
    const res = await request(app.getHttpServer()).get("/api/public-stats").expect(200);
    expect(res.body.counties).toBe(47);
    expect(res.body.representatives).toBe(437); // elected/public representatives only; CECMs have their own sourced roster
    expect(res.body.feedback).toBeGreaterThanOrEqual(1); // from the earlier test
    expect(res.body.alerts).toBeGreaterThanOrEqual(1);
    expect(res.body).not.toHaveProperty("email");
  });

  it("validation: bad feedback payload rejected with 400", async () => {
    await request(app.getHttpServer()).post("/api/feedback").send({ message: "" }).expect(400);
  });
});
