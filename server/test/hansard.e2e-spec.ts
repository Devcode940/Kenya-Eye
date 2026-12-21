// Hansard proxy e2e: boots the real app and exercises GET /api/hansard with a
// mocked upstream fetch (the DSpace repository is third-party and must not be
// hit from CI). Covers response mapping, URL construction, parameter clamping
// and the graceful-502 failure paths.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-hansard-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "hansard-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";

/** Realistic DSpace 7 discover/search/objects payload (documented REST contract). */
const DSSPACE_FIXTURE = {
  _embedded: {
    searchResult: {
      _embedded: {
        objects: [
          {
            _embedded: {
              indexableObject: {
                uuid: "9f1a2b3c-0001-4000-8000-000000000001",
                name: "Hansard Report - Wednesday, 22, July , 1998 (A)",
                handle: "10567/1",
                metadata: { "dc.date.issued": [{ value: "1998-07-22" }] },
                type: "item",
              },
            },
            type: "searchResult",
          },
          {
            // Flattened variant (no _embedded wrapper) must also map.
            indexableObject: {
              uuid: "9f1a2b3c-0002-4000-8000-000000000002",
              name: "Hansard Report - Thursday, 23, July , 1998",
              metadata: {},
            },
            type: "searchResult",
          },
        ],
        page: { number: 0, size: 10, totalElements: 1330, totalPages: 133 },
      },
      page: { number: 0, size: 10, totalElements: 1330, totalPages: 133 },
    },
  },
};

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

describe("GET /api/hansard (DSpace proxy)", () => {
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

  it("maps the DSpace payload to stable items and calls the documented endpoint", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(DSSPACE_FIXTURE));

    const res = await request(app.getHttpServer()).get("/api/hansard?q=committee%20on%20finance").expect(200);

    expect(res.body.query).toBe("committee on finance");
    expect(res.body.totalElements).toBe(1330);
    expect(res.body.source).toBe("https://hansardsn.parliament.go.ke");
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items[0]).toEqual({
      id: "9f1a2b3c-0001-4000-8000-000000000001",
      title: "Hansard Report - Wednesday, 22, July , 1998 (A)",
      issued: "1998-07-22",
      url: "https://hansardsn.parliament.go.ke/handle/10567/1",
    });
    // Flattened object without dc.date.issued → null issued, /items/ uuid fallback URL.
    expect(res.body.items[1].issued).toBeNull();
    expect(res.body.items[1].url).toBe("https://hansardsn.parliament.go.ke/items/9f1a2b3c-0002-4000-8000-000000000002");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const upstreamUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(upstreamUrl.origin).toBe("https://hansardsn.parliament.go.ke");
    expect(upstreamUrl.pathname).toBe("/server/api/discover/search/objects");
    expect(upstreamUrl.searchParams.get("query")).toBe("committee on finance");
    expect(upstreamUrl.searchParams.get("dsoType")).toBe("ITEM");
    expect(upstreamUrl.searchParams.get("sort")).toBe("dc.date.issued,DESC");
    expect(upstreamUrl.searchParams.get("page")).toBe("0");
    expect(upstreamUrl.searchParams.get("size")).toBe("10");
  });

  it("clamps page/size and omits an empty query", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(DSSPACE_FIXTURE));

    await request(app.getHttpServer()).get("/api/hansard?size=999&page=-5").expect(200);

    const upstreamUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(upstreamUrl.searchParams.get("size")).toBe("20");
    expect(upstreamUrl.searchParams.get("page")).toBe("0");
    expect(upstreamUrl.searchParams.has("query")).toBe(false);
  });

  it("survives a malformed upstream payload with an empty result", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ unexpected: true }));

    const res = await request(app.getHttpServer()).get("/api/hansard?q=x").expect(200);
    expect(res.body.items).toEqual([]);
    expect(res.body.totalElements).toBe(0);
  });

  it("returns a graceful 502 when the upstream responds non-2xx", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "boom" }, 500));

    const res = await request(app.getHttpServer()).get("/api/hansard?q=x").expect(502);
    expect(String(res.body.message)).toContain("HTTP 500");
  });

  it("returns a graceful 502 when the upstream is unreachable or times out", async () => {
    const timeout = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    fetchMock.mockRejectedValueOnce(timeout);

    const res = await request(app.getHttpServer()).get("/api/hansard?q=x").expect(502);
    expect(String(res.body.message)).toContain("unreachable");
  });

  it("returns a graceful 502 when the upstream body is not JSON", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("Unexpected token < in JSON");
      },
    } as unknown as Response);

    const res = await request(app.getHttpServer()).get("/api/hansard?q=x").expect(502);
    expect(String(res.body.message)).toContain("invalid JSON");
  });
});
