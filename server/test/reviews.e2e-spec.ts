// Structured Ratings & Reviews e2e: real migrations, authenticated writes,
// optional media, published-only aggregation, and admin moderation.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const tmp = mkdtempSync(join(tmpdir(), "kyg-reviews-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.KYG_UPLOAD_DIR = join(tmp, "uploads");
process.env.JWT_SECRET = "reviews-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/scrypt";

const ADMIN_PASSWORD = "reviews-test-admin";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

describe("Structured Ratings & Reviews", () => {
  let app: INestApplication;
  let authMock: Server;
  let adminToken = "";

  const citizen = (url: string) => request(app.getHttpServer()).post(url).set("Authorization", "Bearer good-token");
  const admin = (url: string) => request(app.getHttpServer()).patch(url).set("Authorization", `Bearer ${adminToken}`);

  beforeAll(async () => {
    authMock = createServer((req, res) => {
      if (req.url === "/auth/v1/user" && req.headers.authorization === "Bearer good-token") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ id: "user-1", email: "amina@example.com", user_metadata: { full_name: "Amina Wanjiku" } }));
        return;
      }
      res.statusCode = 401;
      res.end("{}");
    });
    await new Promise<void>((resolve) => authMock.listen(0, "127.0.0.1", resolve));
    process.env.SUPABASE_URL = `http://127.0.0.1:${(authMock.address() as AddressInfo).port}`;
    process.env.SUPABASE_ANON_KEY = "test-anon-key";
    process.env.ADMIN_PASSWORD_HASH = hashPassword(ADMIN_PASSWORD, Buffer.alloc(16, 9));

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
    await app.init();
    const login = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD });
    expect(login.status).toBe(200);
    adminToken = login.body.token;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => authMock.close(() => resolve()));
    rmSync(tmp, { recursive: true, force: true });
  });

  it("requires authentication, a written review, and at least one valid dimension", async () => {
    const anon = await request(app.getHttpServer())
      .post("/api/reviews")
      .field("scope", "national")
      .field("title", "No session")
      .field("body", "This must not be created.")
      .field("serviceQuality", "5");
    expect(anon.status).toBe(401);

    const noRating = await citizen("/api/reviews")
      .field("scope", "national")
      .field("title", "No rating")
      .field("body", "A written review without a dimension score.");
    expect(noRating.status).toBe(400);

    const badRating = await citizen("/api/reviews")
      .field("scope", "national")
      .field("title", "Bad rating")
      .field("body", "A score outside the allowed range.")
      .field("serviceQuality", "6");
    expect(badRating.status).toBe(400);

    const badCounty = await citizen("/api/reviews")
      .field("scope", "county")
      .field("county", "Not a county")
      .field("title", "Bad county")
      .field("body", "This must not be created.")
      .field("serviceQuality", "4");
    expect(badCounty.status).toBe(400);
  });

  let nationalId = "";
  let mediaUrl = "";

  it("creates a pending national review with optional media and keeps it private", async () => {
    const res = await citizen("/api/reviews")
      .field("scope", "national")
      .field("title", "National service review")
      .field("body", "A detailed account of the national service experience.")
      .field("serviceQuality", "5")
      .field("transparency", "3")
      .attach("media", PNG, { filename: "review.png", contentType: "image/png" });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("pending");
    expect(res.body.ratings).toEqual({ serviceQuality: 5, transparency: 3, responsiveness: null, valueForMoney: null });
    expect(res.body.averageRating).toBe(4);
    expect(res.body.media).toHaveLength(1);
    nationalId = res.body.id;
    mediaUrl = res.body.media[0].url;

    const feed = await request(app.getHttpServer()).get("/api/reviews");
    expect(feed.status).toBe(200);
    expect(feed.body.total).toBe(0);
    const aggregate = await request(app.getHttpServer()).get("/api/reviews/aggregate");
    expect(aggregate.body.reviewCount).toBe(0);
    expect(aggregate.body.overallAverage).toBeNull();
    const detail = await request(app.getHttpServer()).get(`/api/reviews/${nationalId}`);
    expect(detail.status).toBe(404);
    const pendingMedia = await request(app.getHttpServer()).get(mediaUrl);
    expect(pendingMedia.status).toBe(404);
  });

  it("publishes through admin and aggregates only the submitted dimensions", async () => {
    const moderation = await request(app.getHttpServer())
      .get("/api/reviews/admin/reviews?status=pending")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(moderation.status).toBe(200);
    expect(moderation.body.some((r: { id: string }) => r.id === nationalId)).toBe(true);
    const pendingPreview = moderation.body.find((r: { id: string }) => r.id === nationalId);
    expect(pendingPreview.media[0].url).toMatch(/^\/api\/reviews\/admin\/media\//);
    const adminMedia = await request(app.getHttpServer()).get(pendingPreview.media[0].url).set("Authorization", `Bearer ${adminToken}`);
    expect(adminMedia.status).toBe(200);

    const published = await admin(`/api/reviews/admin/reviews/${nationalId}`).send({ status: "published" });
    expect(published.status).toBe(200);
    expect(published.body.status).toBe("published");

    const feed = await request(app.getHttpServer()).get("/api/reviews?scope=national");
    expect(feed.body.total).toBe(1);
    expect(feed.body.items[0].id).toBe(nationalId);
    const image = await request(app.getHttpServer()).get(mediaUrl);
    expect(image.status).toBe(200);
    expect(image.headers["content-type"]).toContain("image/png");

    const aggregate = await request(app.getHttpServer()).get("/api/reviews/aggregate?scope=national");
    expect(aggregate.body.reviewCount).toBe(1);
    expect(aggregate.body.ratingCount).toBe(2);
    expect(aggregate.body.overallAverage).toBe(4);
    expect(aggregate.body.dimensions.serviceQuality).toEqual({ average: 5, count: 1 });
    expect(aggregate.body.dimensions.transparency).toEqual({ average: 3, count: 1 });
    expect(aggregate.body.dimensions.responsiveness).toEqual({ average: null, count: 0 });
    expect(aggregate.body.dimensions.valueForMoney).toEqual({ average: null, count: 0 });
  });

  it("supports county scope and removes hidden reviews from public feeds and aggregates", async () => {
    const county = await citizen("/api/reviews")
      .field("scope", "county")
      .field("county", "Nakuru")
      .field("title", "Nakuru responsiveness review")
      .field("body", "A written county review with two dimension scores.")
      .field("responsiveness", "1")
      .field("valueForMoney", "5");
    expect(county.status).toBe(201);
    expect(county.body.countyName).toBe("Nakuru");
    const countyId = county.body.id;
    expect((await admin(`/api/reviews/admin/reviews/${countyId}`).send({ status: "published" })).status).toBe(200);

    const countyAggregate = await request(app.getHttpServer()).get("/api/reviews/aggregate?county=Nakuru");
    expect(countyAggregate.body.reviewCount).toBe(1);
    expect(countyAggregate.body.overallAverage).toBe(3);
    expect(countyAggregate.body.dimensions.serviceQuality).toEqual({ average: null, count: 0 });
    expect(countyAggregate.body.dimensions.responsiveness).toEqual({ average: 1, count: 1 });
    expect(countyAggregate.body.dimensions.valueForMoney).toEqual({ average: 5, count: 1 });

    expect((await admin(`/api/reviews/admin/reviews/${nationalId}`).send({ status: "hidden" })).status).toBe(200);
    const nationalFeed = await request(app.getHttpServer()).get("/api/reviews?scope=national");
    expect(nationalFeed.body.total).toBe(0);
    expect((await request(app.getHttpServer()).get(`/api/reviews/${nationalId}`)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(mediaUrl)).status).toBe(404);
    const allAggregate = await request(app.getHttpServer()).get("/api/reviews/aggregate");
    expect(allAggregate.body.reviewCount).toBe(1);
    expect(allAggregate.body.overallAverage).toBe(3);
  });
});
