// Contract tests for the public CBK and Kenya GovDash same-origin proxies.
// Upstream responses are mocked so CI never depends on third-party availability.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-national-updates-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "national-updates-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

function htmlResponse(body: string, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => body } as unknown as Response;
}

const CBK_POST = (category: number) => ({
  id: 1000 + category,
  date_gmt: "2026-11-01T09:00:00",
  link: `https://centralbank.go.ke/update-${category}/`,
  title: { rendered: `<em>CBK update ${category}</em>` },
  excerpt: { rendered: "<p>Excerpt &amp; details</p>" },
  categories: [category],
});

describe("GET /api/cbk and /api/govdash (public upstream proxies)", () => {
  let app: INestApplication;
  const fetchMock = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    jest.spyOn(globalThis, "fetch").mockImplementation(fetchMock as unknown as typeof fetch);
  }, 120_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("maps every CBK category with a separate, bounded category query", async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const url = new URL(String(input));
      const category = Number(url.searchParams.get("categories"));
      return jsonResponse([CBK_POST(category)]);
    });

    const res = await request(app.getHttpServer()).get("/api/cbk/feed?limit=2").expect(200);

    expect(res.body.source).toBe("https://www.centralbank.go.ke");
    expect(res.body.categories).toHaveLength(9);
    expect(res.body.categories[0]).toMatchObject({
      slug: "banking-sector",
      id: 13,
      name: "Banking Sector",
      status: "ok",
    });
    expect(res.body.categories[0].items[0]).toEqual({
      id: 1013,
      title: "CBK update 13",
      excerpt: "Excerpt & details",
      publishedAt: "2026-11-01T09:00:00",
      url: "https://centralbank.go.ke/update-13/",
      categoryIds: [13],
    });
    expect(fetchMock).toHaveBeenCalledTimes(9);
    for (const call of fetchMock.mock.calls) {
      const url = new URL(String(call[0]));
      expect(url.origin).toBe("https://www.centralbank.go.ke");
      expect(url.pathname).toBe("/wp-json/wp/v2/posts");
      expect(url.searchParams.get("categories")).not.toContain(",");
      expect(url.searchParams.get("per_page")).toBe("2");
      expect(url.searchParams.get("order")).toBe("desc");
    }
  });

  it("distinguishes an empty CBK category from an upstream error", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([]));
    const empty = await request(app.getHttpServer()).get("/api/cbk/feed?category=banking-sector").expect(200);
    expect(empty.body.categories).toHaveLength(1);
    expect(empty.body.categories[0].status).toBe("empty");
    expect(empty.body.categories[0].items).toEqual([]);

    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "boom" }, 500));
    const failed = await request(app.getHttpServer()).get("/api/cbk/feed?category=monetary-policy").expect(200);
    expect(failed.body.categories[0].status).toBe("error");
    expect(failed.body.categories[0].error).toContain("HTTP 500");
    expect(failed.body.categories[0].items).toEqual([]);
  });

  it("rejects an unknown CBK category without calling upstream", async () => {
    await request(app.getHttpServer()).get("/api/cbk/feed?category=not-a-category").expect(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("parses the official CBK daily exchange-rate table", async () => {
    fetchMock.mockResolvedValueOnce(
      htmlResponse(`
        <table>
          <tr><th>Date</th><th>Currency</th><th>Exchange Rate</th></tr>
          <tr><td>29/12/2026</td><td><strong>US DOLLAR</strong></td><td><strong>129.9962</strong></td></tr>
          <tr><td>29/12/2026</td><td>EURO</td><td>138.004</td></tr>
        </table>
      `),
    );

    const res = await request(app.getHttpServer()).get("/api/cbk/exchange-rates").expect(200);

    expect(res.body.sourceUrl).toBe("https://www.centralbank.go.ke/exchange-rates/");
    expect(res.body.rates).toEqual([
      { date: "29/12/2026", currency: "US DOLLAR", code: "USD", rate: 129.9962 },
      { date: "29/12/2026", currency: "EURO", code: "EUR", rate: 138.004 },
    ]);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin).toBe("https://www.centralbank.go.ke");
    expect(url.pathname).toBe("/exchange-rates/");
  });

  it("returns a graceful 502 when CBK exchange rates are unavailable", async () => {
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    const res = await request(app.getHttpServer()).get("/api/cbk/exchange-rates").expect(502);
    expect(String(res.body.message)).toContain("unreachable or timed out");
  });

  it("prefers public dashboard feed activity and maps official source links", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        overallStatus: "live",
        oag: {
          nationalSummaries: [
            {
              reportTitle: "OAG national audit summary FY2023/24",
              publishedDate: "2026-10-01",
              reportUrl: "https://oagkenya.go.ke/reports/national-audit",
            },
          ],
        },
        cob: { nationalBudgets: [], countyBudgets: [] },
        tiKenya: { cpi: [], cbts: [], countyScores: [] },
        eacc: { complianceSummary: [] },
      }),
    );

    const res = await request(app.getHttpServer()).get("/api/govdash/activity?limit=2").expect(200);

    expect(res.body.mode).toBe("dashboard");
    expect(res.body.status).toBe("live");
    expect(res.body.source).toBe("https://kenya-govdash.vercel.app");
    expect(res.body.items).toEqual([
      {
        id: "oag-nationalSummaries-0",
        title: "OAG national audit summary FY2023/24",
        publishedAt: "2026-10-01",
        url: "https://oagkenya.go.ke/reports/national-audit",
        kind: "dashboard-feed",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.origin).toBe("https://kenya-govdash.vercel.app");
    expect(url.pathname).toBe("/api/live-feeds");
  });

  it("marks public commits as a fallback and constructs safe source links", async () => {
    const sha = "21d3a136acfa42c19761daa64c7805472c96074e";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: "dashboard unavailable" }, 503))
      .mockResolvedValueOnce(
        jsonResponse([
          {
            sha,
            html_url: "https://example.invalid/not-the-source",
            commit: {
              message: "feat: expand the national dashboard\n\n- add national finance",
              author: { date: "2026-10-07T04:44:42Z" },
            },
          },
        ]),
      );

    const res = await request(app.getHttpServer()).get("/api/govdash/activity?limit=2").expect(200);

    expect(res.body.mode).toBe("commit-fallback");
    expect(res.body.source).toBe("https://github.com/Devcode940/Kenya-GovDash");
    expect(res.body.items).toEqual([
      {
        id: sha,
        title: "feat: expand the national dashboard",
        publishedAt: "2026-10-07T04:44:42Z",
        url: `https://github.com/Devcode940/Kenya-GovDash/commit/${sha}`,
        kind: "commit",
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const url = new URL(String(fetchMock.mock.calls[1][0]));
    expect(url.origin).toBe("https://api.github.com");
    expect(url.pathname).toBe("/repos/Devcode940/Kenya-GovDash/commits");
    expect(url.searchParams.get("per_page")).toBe("2");
  });

  it("returns a graceful 502 when both GovDash activity sources are unavailable", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ message: "dashboard unavailable" }, 503))
      .mockResolvedValueOnce(jsonResponse({ message: "rate limited" }, 503));
    const res = await request(app.getHttpServer()).get("/api/govdash/activity").expect(502);
    expect(String(res.body.message)).toContain("HTTP 503");
  });
});
