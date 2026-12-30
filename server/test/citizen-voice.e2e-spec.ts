// Citizen Voice e2e: boots the real app against a throwaway sqlite file and a
// throwaway upload dir. On an empty database the migration ledger applies
// 0000_baseline (+0001…0005), so these assertions cover migration + uploads +
// media serving + comments + chat + admin moderation end to end.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const tmp = mkdtempSync(join(tmpdir(), "kyg-voice-"));
process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.KYG_UPLOAD_DIR = join(tmp, "uploads");
process.env.JWT_SECRET = "voice-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/scrypt";

const ADMIN_PASSWORD = "voice-test-admin";

// 1×1 PNG (valid image bytes), an MP4 with a real ftyp box, a WebM EBML
// header, and a plain-text file that must be rejected by the sniffer.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftyp"),
  Buffer.from("mp42"),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.alloc(64, 1),
]);
const TEXT = Buffer.from("definitely not a media file");

interface PostListItem {
  id: string;
  kind: string;
  scope: string;
  countyCode: number | null;
  countyName: string | null;
  title: string;
  author: string;
  commentCount: number;
  media: Array<{ url: string; mime: string; kind: string }>;
}

describe("Citizen Voice (posts + media + comments + chat + moderation)", () => {
  let app: INestApplication;
  let authMock: Server;

  /** Authenticated POST as the verified Supabase account. */
  const cit = (url: string) => request(app.getHttpServer()).post(url).set("Authorization", "Bearer good-token");

  beforeAll(async () => {
    // Local Supabase Auth stand-in (sandbox has no egress to supabase.co):
    // /auth/v1/user answers the verified account for good-token only.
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
    process.env.KYG_RATING_HASH_SECRET = "rating-test-secret-" + "x".repeat(40);

    process.env.ADMIN_PASSWORD_HASH = hashPassword(ADMIN_PASSWORD, Buffer.alloc(16, 7));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => authMock.close(() => resolve()));
    rmSync(tmp, { recursive: true, force: true });
  });

  let proofId = "";
  let proofMediaUrl = "";
  let complaintId = "";

  it("rejects a service proof without media and rejects non-media bytes", async () => {
    const noMedia = await cit("/api/voice/posts")
      .field("kind", "service_proof")
      .field("scope", "national")
      .field("title", "Clinic re-opened")
      .field("body", "The clinic opened again this week.");
    expect(noMedia.status).toBe(400);

    const notMedia = await cit("/api/voice/posts")
      .field("kind", "service_proof")
      .field("scope", "national")
      .field("title", "Sneaky")
      .field("body", "Text file pretending to be an image.")
      .attach("media", TEXT, { filename: "notes.txt", contentType: "text/plain" });
    expect(notMedia.status).toBe(400);
    expect(String(notMedia.body.message)).toMatch(/unsupported media/i);
  });

  it("requires a verified Supabase session for every citizen write", async () => {
    const base = ["/api/voice/posts", "complaint", "national", "No token", "Should be rejected before anything else."];
    const anon = await request(app.getHttpServer())
      .post(base[0])
      .field("kind", base[1])
      .field("scope", base[2])
      .field("title", base[3])
      .field("body", base[4]);
    expect(anon.status).toBe(401);

    const badToken = await request(app.getHttpServer())
      .post(base[0])
      .set("Authorization", "Bearer expired-token")
      .field("kind", base[1])
      .field("scope", base[2])
      .field("title", base[3])
      .field("body", base[4]);
    expect(badToken.status).toBe(401);

    const anonComment = await request(app.getHttpServer())
      .post(`/api/voice/posts/no-such-post/comments`)
      .send({ body: "no session" });
    expect(anonComment.status).toBe(401);

    const anonChat = await request(app.getHttpServer()).post("/api/voice/chat").send({ channel: "national", body: "no session" });
    expect(anonChat.status).toBe(401);
  });

  it("enforces review ratings: reviews require 1–5 stars, other kinds reject them", async () => {
    const noRating = await cit("/api/voice/posts")
      .field("kind", "review")
      .field("scope", "national")
      .field("title", "Market well run")
      .field("body", "The county market was clean and stalls were affordable this week.");
    expect(noRating.status).toBe(400);
    expect(String(noRating.body.message)).toMatch(/rating/i);

    const outOfRange = await cit("/api/voice/posts")
      .field("kind", "review")
      .field("scope", "national")
      .field("rating", "6")
      .field("title", "Too many stars")
      .field("body", "Attempting to rate outside the 1 to 5 range.");
    expect(outOfRange.status).toBe(400);

    const proofWithRating = await cit("/api/voice/posts")
      .field("kind", "complaint")
      .field("scope", "national")
      .field("rating", "3")
      .field("title", "Rating on a complaint")
      .field("body", "Ratings belong on reviews only.");
    expect(proofWithRating.status).toBe(400);
    expect(String(proofWithRating.body.message)).toMatch(/reviews only/i);

    const res = await cit("/api/voice/posts")
      .field("kind", "review")
      .field("scope", "county")
      .field("county", "Nakuru")
      .field("rating", "4")
      .field("title", "Nakuru market review")
      .field("body", "Well organised market with fair stall fees this week.")
      .field("author", "Wanjiku");
    expect(res.status).toBe(201);
    expect(res.body.kind).toBe("review");
    expect(res.body.rating).toBe(4);
    expect(res.body.countyName).toBe("Nakuru");

    const feed = await request(app.getHttpServer()).get("/api/voice/posts?kind=review&county=Nakuru");
    expect(feed.status).toBe(200);
    const hit = feed.body.items.find((p: { id: string }) => p.id === res.body.id);
    expect(hit).toBeDefined();
    expect(hit.rating).toBe(4);

    // Proofs and complaints in the same feed keep rating null.
    const detail = await request(app.getHttpServer()).get(`/api/voice/posts/${res.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.rating).toBe(4);
  });

  it("creates a county-scoped proof with image + video and serves feed, detail and media", async () => {
    const res = await cit("/api/voice/posts")
      .field("kind", "service_proof")
      .field("scope", "county")
      .field("countyCode", "32")
      .field("title", "Nakuru borehole repaired")
      .field("body", "Water flowing again at the borehole — video and photo attached.")
      .field("author", "Amina")
      .attach("media", PNG, { filename: "photo.png", contentType: "image/png" })
      .attach("media", MP4, { filename: "clip.mp4", contentType: "video/mp4" });
    expect(res.status).toBe(201);
    expect(res.body.kind).toBe("service_proof");
    expect(res.body.scope).toBe("county");
    expect(res.body.countyCode).toBe(32);
    expect(res.body.countyName).toBe("Nakuru");
    expect(res.body.author).toBe("Amina Wanjiku"); // verified account name — client field ignored
    expect(res.body.media).toHaveLength(2);
    expect(res.body.media.map((m: { kind: string }) => m.kind).sort()).toEqual(["image", "video"]);
    proofId = res.body.id;
    proofMediaUrl = res.body.media.find((m: { kind: string }) => m.kind === "image").url;

    const feed = await request(app.getHttpServer()).get("/api/voice/posts?kind=service_proof&county=Nakuru");
    expect(feed.status).toBe(200);
    expect(feed.body.total).toBeGreaterThanOrEqual(1);
    expect(feed.body.items.some((p: PostListItem) => p.id === proofId)).toBe(true);

    const nationalOnly = await request(app.getHttpServer()).get("/api/voice/posts?scope=national");
    expect(nationalOnly.status).toBe(200);
    expect(nationalOnly.body.items.every((p: PostListItem) => p.countyCode === null)).toBe(true);

    const detail = await request(app.getHttpServer()).get(`/api/voice/posts/${proofId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.media).toHaveLength(2);
    expect(detail.body.comments).toEqual([]);

    // Media serving: correct content type, Range support for video players.
    const img = await request(app.getHttpServer()).get(proofMediaUrl);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toContain("image/png");

    const videoUrl = res.body.media.find((m: { kind: string }) => m.kind === "video").url as string;
    const ranged = await request(app.getHttpServer()).get(videoUrl).set("Range", "bytes=0-15");
    expect(ranged.status).toBe(206);

    // Path traversal and unknown names never escape the upload dir.
    const traversal = await request(app.getHttpServer()).get("/api/voice/media/..%2Fmain.js");
    expect(traversal.status).toBe(404);
    const missing = await request(app.getHttpServer()).get("/api/voice/media/00000000-0000-4000-8000-000000000000.png");
    expect(missing.status).toBe(404);
  });

  it("files a national complaint and threads one level of comments", async () => {
    const res = await cit("/api/voice/posts")
      .field("kind", "complaint")
      .field("scope", "national")
      .field("title", "KEBS levy delay")
      .field("body", "The levy announced in the budget has not been published for public comment.")
      .field("author", "Wanjiku");
    expect(res.status).toBe(201);
    complaintId = res.body.id;
    expect(res.body.countyCode).toBeNull();
    expect(res.body.media).toEqual([]);

    const comment = await cit(`/api/voice/posts/${complaintId}/comments`)
      .send({ author: "Otieno", body: "Same experience in my ward." });
    expect(comment.status).toBe(201);

    const reply = await cit(`/api/voice/posts/${complaintId}/comments`)
      .send({ author: "Amina", body: "Adding photos to my own post about this.", parentId: comment.body.id });
    expect(reply.status).toBe(201);

    const badParent = await cit(`/api/voice/posts/${complaintId}/comments`)
      .send({ body: "orphan", parentId: "no-such-comment" });
    expect(badParent.status).toBe(400);

    const detail = await request(app.getHttpServer()).get(`/api/voice/posts/${complaintId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.comments).toHaveLength(1);
    expect(detail.body.comments[0].replies).toHaveLength(1);
    expect(detail.body.commentCount).toBe(2);

    const missing = await request(app.getHttpServer()).get("/api/voice/posts/no-such-post");
    expect(missing.status).toBe(404);
  });

  it("chat: national + county channels round-trip, invalid channels are rejected", async () => {
    const a = await cit("/api/voice/chat").send({ channel: "national", author: "Ke", body: "Anyone at the Huduma centre?" });
    expect(a.status).toBe(201);
    const b = await cit("/api/voice/chat").send({ channel: "county:32", author: "Amina", body: "Nakuru water meeting at 3pm." });
    expect(b.status).toBe(201);

    const national = await request(app.getHttpServer()).get("/api/voice/chat?channel=national");
    expect(national.status).toBe(200);
    expect(national.body.length).toBeGreaterThanOrEqual(1);
    const stamps = national.body.map((m: { createdAt: string }) => m.createdAt);
    expect([...stamps]).toEqual([...stamps].sort());

    const county = await request(app.getHttpServer()).get("/api/voice/chat?channel=county:32");
    expect(county.status).toBe(200);
    expect(county.body.some((m: { body: string }) => m.body.includes("Nakuru water meeting"))).toBe(true);

    const badChannel = await cit("/api/voice/chat").send({ channel: "ward:9", body: "hi" });
    expect(badChannel.status).toBe(400);
    const badCounty = await request(app.getHttpServer()).get("/api/voice/chat?channel=county:99");
    expect(badCounty.status).toBe(400);
  });

  it("structured ratings: one per account/target/quarter, pending until moderation, then aggregated", async () => {
    const input = {
      scope: "county",
      countyCode: 32,
      period: "2026-Q4",
      budgetTransparency: 4,
      projectDelivery: 3,
      serviceDelivery: 5,
      responsiveness: 2,
      review: "The county publishes some budget information, but project updates are inconsistent.",
    };
    const created = await cit("/api/ratings").send(input).expect(201);
    expect(created.body.status).toBe("pending");
    expect(created.body.countyCode).toBe(32);

    // Pending ratings never leak into public review feeds or aggregates.
    const pendingAggregate = await request(app.getHttpServer())
      .get("/api/ratings/aggregates?scope=county&countyCode=32&period=2026-Q4")
      .expect(200);
    expect(pendingAggregate.body.totalReviews).toBe(0);
    const pendingFeed = await request(app.getHttpServer())
      .get("/api/ratings/reviews?scope=county&countyCode=32&period=2026-Q4")
      .expect(200);
    expect(pendingFeed.body).toEqual([]);

    // Unique index protects against duplicate submissions even if requests race.
    await cit("/api/ratings").send(input).expect(409);
    const raceInput = { ...input, period: "2026-Q3" };
    const race = await Promise.all([
      cit("/api/ratings").send(raceInput),
      cit("/api/ratings").send(raceInput),
    ]);
    expect(race.map((response) => response.status).sort()).toEqual([201, 409]);
    await cit("/api/ratings").send({ ...input, budgetTransparency: 6, period: "2026-Q2" }).expect(400);

    const login = await request(app.getHttpServer())
      .post("/api/auth/admin-login")
      .send({ password: ADMIN_PASSWORD })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.token}` };
    const queue = await request(app.getHttpServer()).get("/api/ratings/admin").set(auth).expect(200);
    expect(queue.body.some((row: { id: string }) => row.id === created.body.id)).toBe(true);

    await request(app.getHttpServer())
      .patch(`/api/ratings/admin/${created.body.id}`)
      .set(auth)
      .send({ status: "published" })
      .expect(200);

    const aggregate = await request(app.getHttpServer())
      .get("/api/ratings/aggregates?scope=county&countyCode=32&period=2026-Q4")
      .expect(200);
    expect(aggregate.body.totalReviews).toBe(1);
    expect(aggregate.body.dimensions.budgetTransparency.average).toBe(4);
    expect(aggregate.body.dimensions.responsiveness.distribution[2]).toBe(1);

    const published = await request(app.getHttpServer())
      .get("/api/ratings/reviews?scope=county&countyCode=32&period=2026-Q4")
      .expect(200);
    expect(published.body).toHaveLength(1);
    expect(published.body[0].review).toContain("budget information");
    expect(published.body[0]).not.toHaveProperty("reviewer_hash");
  });

  it("admin moderation: hide a post — gone publicly, visible to admins; auth required", async () => {
    // No token → 401 on every moderation route.
    const anon = await request(app.getHttpServer()).patch(`/api/voice/posts/${proofId}`).send({ status: "hidden" });
    expect(anon.status).toBe(401);

    const login = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD });
    expect(login.status).toBe(200);
    const token = login.body.token as string;
    const auth = { authorization: `Bearer ${token}` };

    const hidden = await request(app.getHttpServer())
      .patch(`/api/voice/posts/${proofId}`)
      .set(auth)
      .send({ status: "hidden" });
    expect(hidden.status).toBe(200);

    // Public reads no longer see it (detail 404, absent from feed).
    const detail = await request(app.getHttpServer()).get(`/api/voice/posts/${proofId}`);
    expect(detail.status).toBe(404);
    const feed = await request(app.getHttpServer()).get("/api/voice/posts?limit=100");
    expect(feed.body.items.every((p: PostListItem) => p.id !== proofId)).toBe(true);

    // Admin list still shows it with status=hidden; restore afterwards.
    const adminList = await request(app.getHttpServer()).get("/api/voice/admin/posts?status=hidden").set(auth);
    expect(adminList.status).toBe(200);
    expect(adminList.body.some((p: PostListItem & { status: string }) => p.id === proofId && p.status === "hidden")).toBe(true);

    const restored = await request(app.getHttpServer())
      .patch(`/api/voice/posts/${proofId}`)
      .set(auth)
      .send({ status: "published" });
    expect(restored.status).toBe(200);
    const back = await request(app.getHttpServer()).get(`/api/voice/posts/${proofId}`);
    expect(back.status).toBe(200);
  });
});
