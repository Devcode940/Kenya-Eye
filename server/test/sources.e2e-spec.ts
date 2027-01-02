// Source archive e2e: boots the real app against a throwaway sqlite file and
// a fixture archive dir (one valid PDF + one valid mp4, each with its
// provenance sidecar). Proves the listing endpoint (kinds + provenance),
// byte serving with the right content types, the legacy /pdfs aliases, and
// that unknown or traversal-shaped ids are clean 404s.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "kyg-sources-"));
const archive = join(tmp, "pdfs");
mkdirSync(archive, { recursive: true });

// Minimal but genuinely valid PDF bytes (magic + EOF), like the downloader's fixture.
const PDF = Buffer.concat([
  Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n", "latin1"),
  Buffer.alloc(64, 0x20),
  Buffer.from("\n%%EOF\n", "latin1"),
]);
const SHA256 = createHash("sha256").update(PDF).digest("hex");
writeFileSync(join(archive, "fixture-report.pdf"), PDF);
writeFileSync(
  join(archive, "fixture-report.pdf.meta.json"),
  JSON.stringify(
    {
      id: "fixture-report",
      url: "https://example.gov/fixture.pdf",
      kind: "pdf",
      title: "Fixture report",
      publisher: "e2e",
      bytes: PDF.length,
      sha256: SHA256,
      contentType: "application/pdf",
      downloadedAt: "2026-12-22T00:00:00.000Z",
    },
    null,
    2,
  ),
);

// ISOBMFF fixture: `ftyp` at offset 4, like a real mp4 header.
const MP4 = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(64, 0x20)]);
writeFileSync(join(archive, "fixture-clip.mp4"), MP4);
writeFileSync(
  join(archive, "fixture-clip.mp4.meta.json"),
  JSON.stringify(
    {
      id: "fixture-clip",
      url: "https://example.gov/clip.mp4",
      kind: "video",
      title: "Fixture clip",
      publisher: "e2e",
      bytes: MP4.length,
      sha256: createHash("sha256").update(MP4).digest("hex"),
      contentType: "video/mp4",
      downloadedAt: "2026-12-24T00:00:00.000Z",
    },
    null,
    2,
  ),
);

process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.KYG_SOURCE_ARCHIVE_DIR = archive;
process.env.JWT_SECRET = "sources-test-secret";

// Load environment-sensitive Nest modules only after their test configuration
// and archive fixtures have been created.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Test } = require("@nestjs/testing") as typeof import("@nestjs/testing");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ValidationPipe } = require("@nestjs/common") as typeof import("@nestjs/common");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AppModule } = require("../src/app.module") as typeof import("../src/app.module");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { hashPassword } = require("../src/auth/scrypt") as typeof import("../src/auth/scrypt");

import request from "supertest";

describe("Source PDF archive (list + serve)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    process.env.ADMIN_PASSWORD_HASH = hashPassword("sources-test-admin", Buffer.alloc(16, 7));
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api");
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  it("lists archived sources with kind + provenance and an href", async () => {
    const res = await request(app.getHttpServer()).get("/api/sources/media");
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    const byId = Object.fromEntries(res.body.files.map((f: { id: string }) => [f.id, f]));
    expect(byId["fixture-report"].kind).toBe("pdf");
    expect(byId["fixture-report"].url).toBe("https://example.gov/fixture.pdf");
    expect(byId["fixture-report"].sha256).toBe(SHA256);
    expect(byId["fixture-report"].bytes).toBe(PDF.length);
    expect(byId["fixture-report"].href).toBe("/api/sources/media/fixture-report");
    expect(byId["fixture-clip"].kind).toBe("video");
    expect(byId["fixture-clip"].sha256).toBe(createHash("sha256").update(MP4).digest("hex"));
  });

  it("serves the archived bytes as application/pdf", async () => {
    const res = await request(app.getHttpServer()).get("/api/sources/media/fixture-report");
    expect(res.status).toBe(200);
    expect(String(res.headers["content-type"])).toContain("application/pdf");
    expect(res.headers["content-disposition"]).toContain("fixture-report.pdf");
    expect(res.headers["content-length"]).toBe(String(PDF.length));
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    // superagent buffers non-text bodies into res.body as a Buffer
    const body: Buffer = res.body;
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("serves an archived video as video/mp4 and keeps the legacy /pdfs aliases", async () => {
    const video = await request(app.getHttpServer()).get("/api/sources/media/fixture-clip");
    expect(video.status).toBe(200);
    expect(String(video.headers["content-type"])).toContain("video/mp4");
    expect(video.headers["content-disposition"]).toContain("fixture-clip.mp4");
    const body: Buffer = video.body;
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(body.subarray(4, 8).toString("latin1")).toBe("ftyp");

    // Backward compatibility: the PDF-only routes from the first iteration.
    const listAlias = await request(app.getHttpServer()).get("/api/sources/pdfs");
    expect(listAlias.status).toBe(200);
    expect(listAlias.body.count).toBe(2);
    const fileAlias = await request(app.getHttpServer()).get("/api/sources/pdfs/fixture-report");
    expect(fileAlias.status).toBe(200);
    expect(String(fileAlias.headers["content-type"])).toContain("application/pdf");
  });

  it("404s an id that is not in the archive", async () => {
    const res = await request(app.getHttpServer()).get("/api/sources/media/not-archived");
    expect(res.status).toBe(404);
    expect(String(res.body.message)).toMatch(/local archive/i);
  });

  it("404s traversal-shaped ids instead of touching the filesystem", async () => {
    const dotted = await request(app.getHttpServer()).get("/api/sources/media/..");
    expect(dotted.status).toBe(404);
    const encoded = await request(app.getHttpServer()).get("/api/sources/media/..%2F..%2Fetc%2Fpasswd");
    expect(encoded.status).toBe(404);
    const upper = await request(app.getHttpServer()).get("/api/sources/media/Fixture-Report");
    expect(upper.status).toBe(404);
  });
});
