import { Controller, Get, NotFoundException, Param, Res } from "@nestjs/common";
import type { Response } from "express";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Source archive — serves the build-time media archive produced by
 * `npm run sources:fetch` (scripts/download-sources.mjs: PDFs + videos).
 *
 *   GET /api/sources/media         → every archived source with provenance
 *   GET /api/sources/media/:id     → the bytes (application/pdf | video/*)
 *
 * The legacy `/api/sources/pdfs` routes are kept as aliases so older clients
 * keep working. The archive lives in kenya-county-data/sources/media/
 * (gitignored binaries + `<id>.<ext>.meta.json` sidecars). An empty or
 * missing directory is a valid state — the list is simply empty and the UI
 * falls back to the remote source links. Ids are slug-validated before any
 * path is built, so traversal is impossible.
 */

function archiveDir(): string {
  // Resolve at request time: tests and serverless deployments may set the
  // archive directory after module evaluation but before the app is initialized.
  return process.env.KYG_SOURCE_archiveDir() ??
    process.env.KYG_PDF_archiveDir() ?? // legacy env name from the PDF-only era
    join(__dirname, "..", "..", "kenya-county-data", "sources", "media");
}
const PDF_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const ARCHIVE_EXTS = [".pdf", ".mp4", ".webm", ".mkv"];
const CONTENT_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
};

interface Sidecar {
  id: string;
  url: string;
  kind?: unknown;
  title?: unknown;
  publisher?: unknown;
  fiscalYear?: unknown;
  bytes?: unknown;
  sha256?: unknown;
  contentType?: unknown;
  downloadedAt?: unknown;
}

function isSidecar(v: unknown): v is Sidecar {
  return typeof v === "object" && v !== null && typeof (v as Sidecar).id === "string" && typeof (v as Sidecar).url === "string";
}

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

@Controller("sources")
export class SourcesController {
  /** Archived sources with provenance — drives the "local copy" chips in the UI. */
  @Get(["media", "pdfs"])
  list() {
    if (!existsSync(archiveDir())) return { count: 0, files: [] };
    const files = readdirSync(archiveDir())
      .filter((name) => name.endsWith(".meta.json"))
      .map((name) => {
        try {
          const parsed: unknown = JSON.parse(readFileSync(join(archiveDir(), name), "utf8"));
          return isSidecar(parsed) ? parsed : null;
        } catch {
          return null; // corrupt sidecar → skip, never crash the listing
        }
      })
      .filter((m): m is Sidecar => m !== null)
      .map((m) => {
        const contentType = str(m.contentType);
        return {
          id: m.id,
          url: m.url,
          kind: m.kind === "video" || m.kind === "pdf" ? m.kind : contentType?.startsWith("video/") ? "video" : "pdf",
          title: str(m.title),
          publisher: str(m.publisher),
          fiscalYear: str(m.fiscalYear),
          bytes: typeof m.bytes === "number" ? m.bytes : null,
          sha256: str(m.sha256),
          downloadedAt: str(m.downloadedAt),
          href: `/api/sources/media/${m.id}`,
        };
      })
      .sort((a, b) => String(b.downloadedAt ?? "").localeCompare(String(a.downloadedAt ?? "")));
    return { count: files.length, files };
  }

  /** Stream one archived source (pdf or video). Manual @Res: we own the
   * response end-to-end so Nest does not try to serialize the stream. */
  @Get(["media/:id", "pdfs/:id"])
  serve(@Param("id") id: string, @Res() res: Response) {
    if (!id || !PDF_ID_RE.test(id)) throw new NotFoundException("not in local archive");
    const root = resolve(archiveDir());
    let path: string | null = null;
    let ext = "";
    for (const e of ARCHIVE_EXTS) {
      const candidate = resolve(root, `${id}${e}`);
      if (candidate.startsWith(`${root}/`) && existsSync(candidate)) {
        path = candidate;
        ext = e;
        break;
      }
    }
    if (!path) throw new NotFoundException("not in local archive — run npm run sources:fetch");
    const stat = statSync(path);
    if (!stat.isFile()) throw new NotFoundException("not in local archive");

    let contentType: string | null = null;
    try {
      const sidecar: unknown = JSON.parse(readFileSync(`${path}.meta.json`, "utf8"));
      if (isSidecar(sidecar)) contentType = str(sidecar.contentType);
    } catch {
      /* sidecar optional for serving — fall back to the extension map */
    }
    res.setHeader("Content-Type", contentType ?? CONTENT_BY_EXT[ext] ?? "application/octet-stream");
    res.setHeader("Content-Length", stat.size);
    res.setHeader("Content-Disposition", `inline; filename="${id}${ext}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=3600");
    const stream = createReadStream(path);
    stream.on("error", () => {
      res.destroy();
    });
    stream.pipe(res);
  }
}
