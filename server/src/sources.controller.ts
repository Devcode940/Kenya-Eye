import { Controller, Get, NotFoundException, Param, Res } from "@nestjs/common";
import type { Response } from "express";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Source PDF archive — serves the build-time archive produced by
 * `npm run sources:pdfs` (scripts/download-pdfs.mjs).
 *
 *   GET /api/sources/pdfs          → every archived PDF with provenance
 *   GET /api/sources/pdfs/:id      → the PDF bytes (application/pdf)
 *
 * The archive lives in kenya-county-data/sources/pdfs/ (gitignored binaries +
 * `<id>.pdf.meta.json` sidecars written by the downloader). An empty or
 * missing directory is a valid state — the list is simply empty and the UI
 * falls back to the remote source links. Ids are slug-validated before any
 * path is built, so traversal is impossible.
 */

const ARCHIVE_DIR =
  process.env.KYG_PDF_ARCHIVE_DIR ?? join(__dirname, "..", "..", "kenya-county-data", "sources", "pdfs");
const PDF_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

interface Sidecar {
  id: string;
  url: string;
  title?: unknown;
  publisher?: unknown;
  fiscalYear?: unknown;
  bytes?: unknown;
  sha256?: unknown;
  downloadedAt?: unknown;
}

function isSidecar(v: unknown): v is Sidecar {
  return typeof v === "object" && v !== null && typeof (v as Sidecar).id === "string" && typeof (v as Sidecar).url === "string";
}

@Controller("sources/pdfs")
export class SourcesController {
  /** Archived PDFs with provenance — drives the "local copy" links in the UI. */
  @Get()
  list() {
    if (!existsSync(ARCHIVE_DIR)) return { count: 0, files: [] };
    const files = readdirSync(ARCHIVE_DIR)
      .filter((name) => name.endsWith(".meta.json"))
      .map((name) => {
        try {
          const parsed: unknown = JSON.parse(readFileSync(join(ARCHIVE_DIR, name), "utf8"));
          return isSidecar(parsed) ? parsed : null;
        } catch {
          return null; // corrupt sidecar → skip, never crash the listing
        }
      })
      .filter((m): m is Sidecar => m !== null)
      .map((m) => ({
        id: m.id,
        url: m.url,
        title: typeof m.title === "string" ? m.title : null,
        publisher: typeof m.publisher === "string" ? m.publisher : null,
        fiscalYear: typeof m.fiscalYear === "string" ? m.fiscalYear : null,
        bytes: typeof m.bytes === "number" ? m.bytes : null,
        sha256: typeof m.sha256 === "string" ? m.sha256 : null,
        downloadedAt: typeof m.downloadedAt === "string" ? m.downloadedAt : null,
        href: `/api/sources/pdfs/${m.id}`,
      }))
      .sort((a, b) => String(b.downloadedAt ?? "").localeCompare(String(a.downloadedAt ?? "")));
    return { count: files.length, files };
  }

  /** Stream one archived PDF. Manual @Res: we own the response end-to-end. */
  @Get(":id")
  serve(@Param("id") id: string, @Res() res: Response) {
    if (!id || !PDF_ID_RE.test(id)) throw new NotFoundException("not in local archive");
    const root = resolve(ARCHIVE_DIR);
    const path = resolve(root, `${id}.pdf`);
    if (!path.startsWith(`${root}/`) || !existsSync(path)) {
      throw new NotFoundException("not in local archive — run npm run sources:pdfs");
    }
    const stat = statSync(path);
    if (!stat.isFile()) throw new NotFoundException("not in local archive");
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", `inline; filename="${id}.pdf"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=3600");
    const stream = createReadStream(path);
    stream.on("error", () => {
      res.destroy();
    });
    stream.pipe(res);
  }
}
