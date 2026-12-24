// Source PDF archive e2e: boots the real app against a throwaway sqlite file
// and a fixture archive dir (one valid PDF + its provenance sidecar). Proves
// the listing endpoint, byte serving with the right headers, and that unknown
// or traversal-shaped ids are clean 404s.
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
      title: "Fixture report",
      publisher: "e2e",
      bytes: PDF.length,
      sha256: SHA256,
      downloadedAt: "2026-12-22T00:00:00.000Z",
    },
    null,
    2,
  ),
);

process.env.KYG_DB_DRIVER = "sqlite";
process.env.KYG_DB_FILE = join(tmp, "test.db");
process.env.KYG_PDF_ARCHIVE_DIR = archive;
process.env.JWT_SECRET = "sources-test-secret";

import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/scrypt";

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

  it("lists the archived PDF with provenance and an href", async () => {
    const res = await request(app.getHttpServer()).get("/api/sources/pdfs");
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    const file = res.body.files[0];
    expect(file.id).toBe("fixture-report");
    expect(file.url).toBe("https://example.gov/fixture.pdf");
    expect(file.sha256).toBe(SHA256);
    expect(file.bytes).toBe(PDF.length);
    expect(file.href).toBe("/api/sources/pdfs/fixture-report");
  });

  it("serves the archived bytes as application/pdf", async () => {
    const res = await request(app.getHttpServer()).get("/api/sources/pdfs/fixture-report");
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

  it("404s an id that is not in the archive", async () => {
    const res = await request(app.getHttpServer()).get("/api/sources/pdfs/not-archived");
    expect(res.status).toBe(404);
    expect(String(res.body.message)).toMatch(/local archive/i);
  });

  it("404s traversal-shaped ids instead of touching the filesystem", async () => {
    const dotted = await request(app.getHttpServer()).get("/api/sources/pdfs/..");
    expect(dotted.status).toBe(404);
    const encoded = await request(app.getHttpServer()).get("/api/sources/pdfs/..%2F..%2Fetc%2Fpasswd");
    expect(encoded.status).toBe(404);
    const upper = await request(app.getHttpServer()).get("/api/sources/pdfs/Fixture-Report");
    expect(upper.status).toBe(404);
  });
});
