import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-x-posts-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.JWT_SECRET = "x-posts-test-secret";
process.env.X_BEARER_TOKEN = "test-only-bearer-token";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { DatabaseService } from "../src/database.service";

describe("GET /api/representatives/:id/posts", () => {
  let app: INestApplication;
  let db: DatabaseService;
  let representativeId: string;
  const originalFetch = global.fetch;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    db = app.get(DatabaseService);
    const [representative] = await db.query<{ id: string }>(
      "SELECT id FROM representatives WHERE title LIKE 'Governor%' ORDER BY id LIMIT 1",
    );
    if (!representative?.id) throw new Error("E2E fixture requires at least one seeded Governor");
    representativeId = representative.id;
  }, 120_000);

  afterEach(() => {
    global.fetch = originalFetch;
  });

  afterAll(async () => {
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
    delete process.env.X_BEARER_TOKEN;
  });

  it("does not guess or scrape an X account when no curated handle exists", async () => {
    await db.execute("UPDATE representatives SET twitter = NULL WHERE id = $1", [representativeId]);
    const fetchMock = jest.fn();
    global.fetch = fetchMock as typeof fetch;

    const response = await request(app.getHttpServer())
      .get(`/api/representatives/${representativeId}/posts`)
      .expect(200);

    expect(response.body).toEqual({ status: "unlinked", posts: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects arbitrary URLs as handles before making an outbound request", async () => {
    await db.execute("UPDATE representatives SET twitter = $1 WHERE id = $2", ["https://attacker.example/steal", representativeId]);
    const fetchMock = jest.fn();
    global.fetch = fetchMock as typeof fetch;

    const response = await request(app.getHttpServer())
      .get(`/api/representatives/${representativeId}/posts`)
      .expect(200);

    expect(response.body.status).toBe("unlinked");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("looks up the curated X user and returns a bounded, canonical public feed", async () => {
    await db.execute("UPDATE representatives SET twitter = $1 WHERE id = $2", ["@kenya_test_123", representativeId]);
    const [linked] = await db.query<{ twitter: string | null }>(
      "SELECT twitter FROM representatives WHERE id = $1",
      [representativeId],
    );
    expect(linked?.twitter).toBe("@kenya_test_123");
    const fetchMock = jest.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: "123456789", username: "kenya_test_123" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: [{
          id: "1999999999999999999",
          text: "Public county update",
          created_at: "2026-12-25T08:00:00.000Z",
          public_metrics: { like_count: 12, retweet_count: 3, reply_count: 2 },
        }],
      }), { status: 200 }));
    global.fetch = fetchMock as typeof fetch;

    const response = await request(app.getHttpServer())
      .get(`/api/representatives/${representativeId}/posts`)
      .expect(200);

    expect(response.body.status).toBe("ok");
    expect(response.body.username).toBe("kenya_test_123");
    expect(response.body.posts).toHaveLength(1);
    expect(response.body.posts[0]).toMatchObject({
      id: "1999999999999999999",
      text: "Public county update",
      url: "https://x.com/kenya_test_123/status/1999999999999999999",
      likes: 12,
      reposts: 3,
      replies: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("api.x.com/2/users/by/username/kenya_test_123");
    expect(String(fetchMock.mock.calls[1][0])).toContain("api.x.com/2/users/123456789/tweets");
    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-only-bearer-token");
  });

  it("fails closed when X resolves the curated handle to a different username", async () => {
    await db.execute("UPDATE representatives SET twitter = $1 WHERE id = $2", ["kenya_test_123", representativeId]);
    const fetchMock = jest.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { id: "123456789", username: "different_account" } }), { status: 200 }),
    );
    global.fetch = fetchMock as typeof fetch;

    await request(app.getHttpServer())
      .get(`/api/representatives/${representativeId}/posts`)
      .expect(503);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns 404 for malformed representative IDs", async () => {
    await request(app.getHttpServer()).get("/api/representatives/%2Fetc%2Fpasswd/posts").expect(404);
  });
});
