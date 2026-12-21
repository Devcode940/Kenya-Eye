// Observability end-to-end tests: JSON access logs, trace-context propagation,
// and the Prometheus scrape endpoint — using the exact AppModule wiring that
// production (src/main.ts) runs.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-obs-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "obs-e2e-secret";
delete process.env.KYG_LOG_FORMAT; // default = JSON
delete process.env.KYG_METRICS_TOKEN;

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/scrypt";

interface HttpLogLine {
  event?: string;
  trace_id?: string;
  span_id?: string;
  request_id?: string;
  method?: string;
  path?: string;
  route?: string;
  status?: number;
  ms?: number;
}

describe("Observability (JSON logs · trace context · Prometheus metrics)", () => {
  let app: INestApplication;
  let logSpy: jest.SpyInstance;

  beforeAll(async () => {
    process.env.ADMIN_PASSWORD_HASH = hashPassword("obs-admin-password", Buffer.alloc(16, 9));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    await app.init();
  }, 120_000);

  afterAll(async () => {
    logSpy?.mockRestore();
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  const httpLines = (): HttpLogLine[] =>
    logSpy.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.startsWith("{"))
      .flatMap((l) => {
        try {
          const parsed = JSON.parse(l) as HttpLogLine;
          return parsed.event === "http" ? [parsed] : [];
        } catch {
          return [];
        }
      });

  it("emits one JSON access-log line per request with trace/request ids", async () => {
    logSpy.mockClear();
    await request(app.getHttpServer()).get("/api/counties").expect(200);

    const line = httpLines().find((l) => l.path === "/api/counties");
    expect(line).toBeDefined();
    expect(line).toMatchObject({ method: "GET", status: 200, route: "/api/counties" });
    expect(line?.trace_id).toMatch(/^[0-9a-f]{32}$/);
    expect(line?.span_id).toMatch(/^[0-9a-f]{16}$/);
    expect(line?.request_id).toMatch(/^[0-9a-f]{16}$/);
    expect(typeof line?.ms).toBe("number");
  });

  it("echoes x-request-id and honors an incoming W3C traceparent", async () => {
    logSpy.mockClear();
    const traceparent = `00-${"a".repeat(32)}-${"b".repeat(16)}-01`;
    const res = await request(app.getHttpServer())
      .get("/api/counties/1")
      .set("traceparent", traceparent)
      .set("x-request-id", "probe-42")
      .expect(200);

    expect(res.headers["x-request-id"]).toBe("probe-42");
    const line = httpLines().find((l) => l.path === "/api/counties/1");
    expect(line?.trace_id).toBe("a".repeat(32));
    expect(line?.span_id).toBe("b".repeat(16));
    expect(line?.route).toBe("/api/counties/:code");
  });

  it("keeps health and metrics probes out of the access log", async () => {
    logSpy.mockClear();
    await request(app.getHttpServer()).get("/api/health").expect(200);
    await request(app.getHttpServer()).get("/api/metrics").expect(200);
    expect(httpLines()).toHaveLength(0);
  });

  it("GET /api/metrics exposes Prometheus text with process + HTTP metrics", async () => {
    const res = await request(app.getHttpServer()).get("/api/metrics").expect(200);
    expect(res.headers["content-type"]).toContain("text/plain");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.text).toContain("# HELP http_requests_total");
    expect(res.text).toContain("process_cpu_user_seconds_total");
    expect(res.text).toContain('route="/api/counties"');

    const line = res.text
      .split("\n")
      .find((l) => l.startsWith("http_requests_total{") && l.includes('route="/api/counties"'));
    expect(line).toBeDefined();
    const value = Number(line!.slice(line!.lastIndexOf(" ") + 1));
    expect(value).toBeGreaterThanOrEqual(1);
  });

  it("KYG_METRICS_TOKEN gates the scrape endpoint when configured", async () => {
    process.env.KYG_METRICS_TOKEN = "scrape-secret";
    await request(app.getHttpServer()).get("/api/metrics").expect(401);
    await request(app.getHttpServer())
      .get("/api/metrics")
      .set("authorization", "Bearer scrape-secret")
      .expect(200);
    delete process.env.KYG_METRICS_TOKEN;
  });
});
