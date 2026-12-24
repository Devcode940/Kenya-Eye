#!/usr/bin/env node
// Auto-download the sources cited by this repo — PDFs AND videos — into a
// local, gitignored archive (kenya-county-data/sources/media/). Build-time
// source material, never fetched by the browser.
//
// Discovery (two tracks, deduplicated by URL):
//   1. Every `# url:` header in kenya-county-data/ingestion/**/sources/*.txt
//      whose target is archivable: .pdf / .mp4 / .webm / .mkv, or a
//      YouTube/Vimeo page (fetched via yt-dlp).
//   2. kenya-county-data/sources/sources_manifest.json — sources cited in
//      application code (REPORTS arrays) and curated additions.
//
// Every download is verified: HTTP success, per-entry byte cap, and magic
// bytes — `%PDF-` for pdf, EBML (1A45DFA3) or ISOBMFF `ftyp` for video — so
// an HTML error page is never archived. Each file gets a
// `<id>.<ext>.meta.json` sidecar with url, kind, sha256, bytes, provenance.
// Existing verified files are skipped (idempotent) unless --force.
//
// YouTube/Vimeo sources run through yt-dlp (pip install yt-dlp): single-file
// progressive format up to `maxHeight` (default 480p), never playlists or
// live streams. Missing yt-dlp fails those entries with an install hint.
//
// Usage:
//   node scripts/download-sources.mjs                 # fetch everything missing
//   node scripts/download-sources.mjs --dry-run       # print the plan, fetch nothing
//   node scripts/download-sources.mjs --only ID       # one entry
//   node scripts/download-sources.mjs --force         # re-download even if present
//   node scripts/download-sources.mjs --self-test     # offline e2e proof (local fixture)
//
// Flags: --dry-run --force --only ID --timeout MS --concurrency N
//        --out DIR --manifest PATH --sources-dir DIR --update-pins --self-test
//
// Integrity pins: a manifest entry may carry `sha256`, enforced on every
// download AND on skip (a stale/tampered archive file is re-downloaded; a
// content mismatch fails the run). `--update-pins` writes the verified sha256
// of every successful fetch back into the manifest — the scheduled workflow
// commits those pins so upstream changes are visible in git history.
//
// Exit codes: 0 = all entries downloaded/skipped; 1 = at least one failure
// (or bad usage); self-test: 0 = all checks passed.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SOURCES_DIR = join(ROOT, "kenya-county-data", "ingestion");
const DEFAULT_MANIFEST = join(ROOT, "kenya-county-data", "sources", "sources_manifest.json");
const DEFAULT_OUT = join(ROOT, "kenya-county-data", "sources", "media");

const USER_AGENT = "Kenya-Eye-source-ingest/1.0 (build-time source archive)";
const MAX_BYTES = 200 * 1024 * 1024; // default cap per file
const HARD_MAX_BYTES = 512 * 1024 * 1024; // absolute ceiling (manifest maxBytes)
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_CONCURRENCY = 2;
const DEFAULT_MAX_HEIGHT = 480; // yt-dlp progressive format ceiling
const RETRIES = 2;
const YTDLP_MIN_TIMEOUT_MS = 600_000; // videos need room even when --timeout is small

const DIRECT_EXTS = new Set([".pdf", ".mp4", ".webm", ".mkv"]);
const PLATFORM_HOSTS = ["youtube.com", "youtu.be", "vimeo.com"];

/* ------------------------------ arg parsing ------------------------------ */

function parseArgs(argv) {
  const args = { dryRun: false, force: false, selfTest: false, updatePins: false, only: null, timeout: DEFAULT_TIMEOUT_MS, concurrency: DEFAULT_CONCURRENCY, out: DEFAULT_OUT, manifest: DEFAULT_MANIFEST, sourcesDir: DEFAULT_SOURCES_DIR };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--force") args.force = true;
    else if (a === "--self-test") args.selfTest = true;
    else if (a === "--update-pins") args.updatePins = true;
    else if (a === "--only") args.only = next();
    else if (a === "--timeout") args.timeout = Math.max(1000, Number.parseInt(next(), 10) || DEFAULT_TIMEOUT_MS);
    else if (a === "--concurrency") args.concurrency = Math.max(1, Math.min(4, Number.parseInt(next(), 10) || DEFAULT_CONCURRENCY));
    else if (a === "--out") args.out = next();
    else if (a === "--manifest") args.manifest = next();
    else if (a === "--sources-dir") args.sourcesDir = next();
    else throw new Error(`unknown flag: ${a}`);
  }
  return args;
}

/* ----------------------------- url discovery ---------------------------- */

function walkTxt(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name.endsWith(".txt")) out.push(p);
    else if (!name.includes(".")) walkTxt(p, out); // directory without a dot
  }
  return out;
}

function slugify(s) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function shortHash(s) {
  return createHash("sha1").update(s).digest("hex").slice(0, 8);
}

function isHttpUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function isPlatformUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return PLATFORM_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/** What kind of source is this URL? null = not archivable (html pages…). */
function kindFor(url) {
  if (!isHttpUrl(url)) return null;
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  const ext = extname(pathname).toLowerCase();
  if (ext === ".pdf") return "pdf";
  if (DIRECT_EXTS.has(ext)) return "video"; // mp4 / webm / mkv
  if (isPlatformUrl(url)) return "video"; // YouTube/Vimeo page → yt-dlp
  return null;
}

function viaFor(url, entryVia) {
  if (entryVia !== undefined && entryVia !== null) return entryVia;
  return isPlatformUrl(url) ? "yt-dlp" : null;
}

/** Parse `# key: value` headers from one extract file. Collects every
 * `# url:` occurrence (files may cite more than one). */
function parseExtractHeaders(file) {
  const headers = { urls: [], source: null, publisher: null, reportDate: null };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^#\s*([a-zA-Z]+):\s*(.+)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "url") headers.urls.push(value);
    else if (key === "source" && !headers.source) headers.source = value;
    else if (key === "publisher" && !headers.publisher) headers.publisher = value;
    else if (key === "reportdate" && !headers.reportDate) headers.reportDate = value;
  }
  return headers;
}

/** Track 1 — archivable urls cited by the verbatim source extracts. */
function discoverFromExtracts(sourcesDir) {
  const entries = [];
  for (const file of walkTxt(sourcesDir)) {
    const { urls, source, publisher, reportDate } = parseExtractHeaders(file);
    for (const url of urls) {
      const kind = kindFor(url);
      if (!kind) continue;
      const rel = file.replace(ROOT + "/", "").replace(ROOT + "\\", "");
      const u = new URL(url);
      let base;
      if (isPlatformUrl(url)) base = u.searchParams.get("v") ?? u.pathname.split("/").filter(Boolean).pop() ?? "video";
      else base = decodeURIComponent(u.pathname.split("/").pop() || "source");
      const id = `${slugify(base.replace(/\.(pdf|mp4|webm|mkv)$/i, "")) || "source"}-${shortHash(url)}`;
      entries.push({ id, url, kind, via: viaFor(url), title: source, publisher, reportDate, discoveredFrom: rel });
    }
  }
  return entries;
}

/** Track 2 — explicit manifest. Returns the raw document (so --update-pins
 * can write sha256 values back) plus its parsed entries. */
function loadManifest(path) {
  const raw = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { sources: [] };
  if (!Array.isArray(raw.sources)) throw new Error(`${path}: "sources" array missing`);
  const entries = raw.sources.map((p, i) => {
    if (!p.id || !/^[a-z0-9][a-z0-9-]*$/.test(p.id)) throw new Error(`${path}: sources[${i}] needs a lowercase slug id`);
    if (!p.url || !isHttpUrl(p.url)) throw new Error(`${path}: sources[${i}] needs a valid http(s) url`);
    const kind = p.kind ?? kindFor(p.url);
    if (kind !== "pdf" && kind !== "video") throw new Error(`${path}: sources[${i}] is not an archivable pdf/video url`);
    if (p.via !== undefined && p.via !== "yt-dlp") throw new Error(`${path}: sources[${i}].via must be "yt-dlp"`);
    if (p.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error(`${path}: sources[${i}].sha256 must be 64 lowercase hex chars`);
    if (p.maxBytes !== undefined && (!Number.isInteger(p.maxBytes) || p.maxBytes < 1 || p.maxBytes > HARD_MAX_BYTES)) throw new Error(`${path}: sources[${i}].maxBytes must be an integer <= ${HARD_MAX_BYTES}`);
    if (p.maxHeight !== undefined && (!Number.isInteger(p.maxHeight) || p.maxHeight < 144 || p.maxHeight > 720)) throw new Error(`${path}: sources[${i}].maxHeight must be an integer 144..720`);
    return { ...p, kind, via: viaFor(p.url, p.via), citedIn: p.citedIn ?? null };
  });
  return { raw, entries };
}

/** Merge by URL: manifest metadata wins; extract provenance is appended. */
function mergeEntries(manifestEntries, discoveredEntries) {
  const byUrl = new Map();
  for (const e of manifestEntries) byUrl.set(e.url, { ...e });
  for (const e of discoveredEntries) {
    const existing = byUrl.get(e.url);
    if (existing) {
      existing.discoveredFrom = existing.discoveredFrom ?? e.discoveredFrom;
      if (!existing.title) existing.title = e.title;
      if (!existing.publisher) existing.publisher = e.publisher;
    } else {
      byUrl.set(e.url, { ...e });
    }
  }
  return [...byUrl.values()];
}

/** --update-pins: record the verified sha256 of every successful fetch into
 * the raw manifest document (existing entries get refreshed, new URLs are
 * appended with their provenance). Returns how many entries changed. */
function applyPins(raw, results) {
  if (!raw || !Array.isArray(raw.sources)) return 0;
  let changed = 0;
  for (const r of results) {
    if ((r.status !== "downloaded" && r.status !== "skipped") || !r.sha256) continue;
    const entry = raw.sources.find((p) => p.url === r.url);
    if (entry) {
      if (entry.sha256 !== r.sha256) {
        entry.sha256 = r.sha256;
        changed++;
      }
    } else {
      const added = { id: r.id, url: r.url, kind: r.kind };
      if (r.via) added.via = r.via;
      if (r.title) added.title = r.title;
      if (r.publisher) added.publisher = r.publisher;
      if (r.fiscalYear) added.fiscalYear = r.fiscalYear;
      if (r.citedIn) added.citedIn = r.citedIn;
      if (r.discoveredFrom) added.discoveredFrom = r.discoveredFrom;
      added.sha256 = r.sha256;
      raw.sources.push(added);
      changed++;
    }
  }
  return changed;
}

/* ------------------------------- downloading ------------------------------ */

function capFor(item) {
  return Math.min(Number(item.maxBytes) || MAX_BYTES, HARD_MAX_BYTES);
}

function archiveExt(item) {
  if (item.kind === "pdf") return ".pdf";
  try {
    const ext = extname(new URL(item.url).pathname).toLowerCase();
    if (ext === ".mp4" || ext === ".webm" || ext === ".mkv") return ext;
  } catch {
    /* platform url → default below */
  }
  return ".mp4"; // yt-dlp progressive downloads are mp4
}

function planFor(entries, outDir) {
  return entries.map((e) => {
    const dest = join(outDir, `${e.id}${archiveExt(e)}`);
    return { ...e, dest, meta: `${dest}.meta.json` };
  });
}

/** Magic-byte verification: `%PDF-` for pdf; EBML (webm/mkv) or ISOBMFF
 * `ftyp` at offset 4 (mp4/mov) for video. */
function magicOk(buf, kind) {
  if (kind === "pdf") return buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-";
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) return true;
  if (buf.length >= 8 && buf.subarray(4, 8).toString("latin1") === "ftyp") return true;
  return false;
}

function contentTypeForExt(ext) {
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mkv") return "video/x-matroska";
  return "application/octet-stream";
}

async function fetchWithRetry(url, timeoutMs) {
  let lastErr = null;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": USER_AGENT, accept: "application/pdf,video/*,*/*" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < RETRIES) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastErr;
}

let ytdlpState = null;
function hasYtDlp() {
  if (ytdlpState === null) {
    try {
      ytdlpState = spawnSync("yt-dlp", ["--version"], { stdio: "ignore" }).status === 0;
    } catch {
      ytdlpState = false;
    }
  }
  return ytdlpState;
}

/** Spawn yt-dlp WITHOUT blocking the event loop: a spawnSync here would
 * freeze the fixture HTTP server in --self-test (and starve the other pool
 * worker) until yt-dlp's own request times out. */
function runYtDlp(args, limitMs) {
  return new Promise((resolve) => {
    const child = spawn("yt-dlp", args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), limitMs);
    child.stderr.on("data", (d) => {
      stderr += d;
      if (stderr.length > 64 * 1024) stderr = stderr.slice(-64 * 1024);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ error, status: null, signal: null, stderr });
    });
    child.on("close", (status, signal) => {
      clearTimeout(timer);
      resolve({ error: null, status, signal, stderr });
    });
  });
}

/** Download one YouTube/Vimeo (or explicitly via:yt-dlp) source as a single
 * progressive file — no playlists, no live streams, height- and size-capped. */
async function ytDlpFetch(item, timeoutMs) {
  if (!hasYtDlp()) throw new Error("yt-dlp not installed — pip install yt-dlp (required for YouTube/Vimeo sources)");
  const tmp = mkdtempSync(join(tmpdir(), "kyg-yt-"));
  try {
    const height = Math.min(Number(item.maxHeight) || DEFAULT_MAX_HEIGHT, 720);
    const cap = capFor(item);
    const limitMs = Math.max(timeoutMs, YTDLP_MIN_TIMEOUT_MS);
    const r = await runYtDlp(
      [
        "--no-playlist",
        "--no-warnings",
        "--retries",
        "3",
        "--max-filesize",
        String(cap),
        "--match-filter",
        "!is_live",
        "-f",
        `b[height<=${height}]/b`,
        "-o",
        join(tmp, "media.%(ext)s"),
        item.url,
      ],
      limitMs,
    );
    if (r.error && r.error.code === "ENOENT") throw new Error("yt-dlp not installed — pip install yt-dlp");
    if (r.signal) throw new Error(`yt-dlp timed out after ${limitMs}ms`);
    if (r.status !== 0) {
      const tail = String(r.stderr || "")
        .trim()
        .split("\n")
        .slice(-3)
        .join(" | ");
      throw new Error(`yt-dlp failed (exit ${r.status}): ${tail}`);
    }
    const files = readdirSync(tmp)
      .filter((f) => !f.endsWith(".part") && !f.endsWith(".ytdl") && !f.endsWith(".temp"))
      .map((f) => ({ f, size: statSync(join(tmp, f)).size }))
      .sort((a, b) => b.size - a.size);
    if (files.length === 0) throw new Error("yt-dlp produced no file");
    const name = files[0].f;
    return { buf: readFileSync(join(tmp, name)), contentType: contentTypeForExt(extname(name).toLowerCase()) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Shared post-fetch verification: size cap → magic bytes → sha256 pin →
 * archive write (file + provenance sidecar). Throws on any violation. */
function finalize(item, buf, contentType) {
  if (buf.length === 0) throw new Error("empty body");
  const cap = capFor(item);
  if (buf.length > cap) throw new Error(`body ${buf.length} exceeds ${cap} byte cap`);
  if (!magicOk(buf, item.kind)) {
    throw new Error(`not a valid ${item.kind} (content-type: ${contentType ?? "unknown"}, first bytes: ${JSON.stringify(buf.subarray(0, 16).toString("latin1"))})`);
  }
  const sha256 = createHash("sha256").update(buf).digest("hex");
  if (item.sha256 && sha256 !== item.sha256) throw new Error(`checksum mismatch (manifest pins ${item.sha256}, got ${sha256})`);
  const meta = {
    id: item.id,
    url: item.url,
    kind: item.kind,
    via: item.via ?? null,
    title: item.title ?? null,
    publisher: item.publisher ?? null,
    fiscalYear: item.fiscalYear ?? null,
    citedIn: item.citedIn ?? null,
    discoveredFrom: item.discoveredFrom ?? null,
    reportDate: item.reportDate ?? null,
    bytes: buf.length,
    sha256,
    contentType: contentType ?? contentTypeForExt(archiveExt(item)),
    downloadedAt: new Date().toISOString(),
  };
  mkdirSync(dirname(item.dest), { recursive: true });
  writeFileSync(item.dest, buf);
  writeFileSync(item.meta, JSON.stringify(meta, null, 2) + "\n");
  return { status: "downloaded", bytes: buf.length, sha256 };
}

async function downloadOne(item, { force, timeout }) {
  const pin = item.sha256 ?? null;
  if (!force && existsSync(item.dest) && existsSync(item.meta)) {
    try {
      const head = readFileSync(item.dest).subarray(0, 16);
      if (magicOk(head, item.kind)) {
        let archivedSha = null;
        try {
          archivedSha = JSON.parse(readFileSync(item.meta, "utf8")).sha256 ?? null;
        } catch {
          /* unreadable sidecar → treat as unpinned and keep the skip */
        }
        // A pin mismatch means the archive is stale or tampered with: fall
        // through and re-download instead of silently skipping.
        if (!pin || archivedSha === pin) return { ...item, status: "skipped", sha256: archivedSha };
      }
    } catch {
      /* corrupt archive entry — re-download below */
    }
  }
  try {
    if (item.via === "yt-dlp") {
      const { buf, contentType } = await ytDlpFetch(item, timeout);
      return { ...item, ...finalize(item, buf, contentType) };
    }
    const res = await fetchWithRetry(item.url, timeout);
    const cap = capFor(item);
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > cap) throw new Error(`content-length ${declared} exceeds ${cap} byte cap`);
    const buf = Buffer.from(await res.arrayBuffer());
    return { ...item, ...finalize(item, buf, res.headers.get("content-type")) };
  } catch (err) {
    return { ...item, status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}

async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

/* --------------------------------- main ---------------------------------- */

async function main(args) {
  const { raw: manifestRaw, entries: manifestEntries } = loadManifest(args.manifest);
  const discovered = discoverFromExtracts(args.sourcesDir);
  let entries = mergeEntries(manifestEntries, discovered);
  if (args.only) entries = entries.filter((e) => e.id === args.only);
  if (entries.length === 0) {
    console.error("download-sources: no sources discovered (extracts + manifest both empty)");
    process.exit(1);
  }
  const plan = planFor(entries, args.out);

  if (args.dryRun) {
    console.log(`download-sources: ${plan.length} source(s) planned → ${args.out}`);
    for (const p of plan) {
      const have = existsSync(p.dest) ? "present" : "missing";
      console.log(`  [${have}] ${p.kind}${p.via ? `/${p.via}` : ""} ${p.id}\n           ${p.url}`);
    }
    return;
  }

  mkdirSync(args.out, { recursive: true });
  const results = await pool(plan, args.concurrency, (item) => downloadOne(item, args));
  const counts = { downloaded: 0, skipped: 0, failed: 0 };
  for (const r of results) {
    counts[r.status]++;
    if (r.status === "failed") console.error(`FAIL ${r.id}: ${r.error}\n      ${r.url}`);
    else if (r.status === "downloaded") console.log(`OK   ${r.id} (${r.bytes} bytes)`);
    else console.log(`SKIP ${r.id} (already archived)`);
  }
  console.log(`download-sources: ${counts.downloaded} downloaded, ${counts.skipped} skipped, ${counts.failed} failed (${plan.length} total)`);
  if (args.updatePins) {
    const changed = applyPins(manifestRaw, results);
    if (changed > 0) {
      mkdirSync(dirname(args.manifest), { recursive: true });
      writeFileSync(args.manifest, JSON.stringify(manifestRaw, null, 2) + "\n");
      console.log(`download-sources: wrote ${changed} sha256 pin(s) → ${args.manifest}`);
    } else {
      console.log("download-sources: sha256 pins already current");
    }
  }
  if (counts.failed > 0) process.exitCode = 1;
}

/* ------------------------------- self-test ------------------------------- */

/** Offline end-to-end proof: local HTTP fixture server serving a real %PDF-,
 * a real mp4 (ftyp), a real webm (EBML), HTML masquerades (must be
 * rejected), and a 404 — plus a discovery round-trip through a temp extract
 * and (when yt-dlp is installed) a yt-dlp fetch. No external network. */
async function selfTest() {
  const checks = [];
  const check = (name, ok) => {
    checks.push([name, ok]);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  };
  const skip = (name) => console.log(`SKIP  ${name} (yt-dlp not installed)`);

  const fixturePdf = Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n", "latin1"), Buffer.alloc(64, 0x20), Buffer.from("\n%%EOF\n", "latin1")]);
  const fixtureMp4 = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from("ftypisom", "latin1"), Buffer.alloc(64, 0x20)]);
  const fixtureWebm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 0x20)]);
  const fixtureHtml = Buffer.from("<html><body>login required</body></html>");

  const server = createServer((req, res) => {
    if (req.url === "/ok.pdf" || req.url === "/ok2.pdf") {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end(fixturePdf);
    } else if (req.url === "/clip.mp4" || req.url === "/clip2.mp4") {
      res.writeHead(200, { "content-type": "video/mp4" });
      res.end(fixtureMp4);
    } else if (req.url === "/clip.webm") {
      res.writeHead(200, { "content-type": "video/webm" });
      res.end(fixtureWebm);
    } else if (req.url === "/fake.pdf" || req.url === "/fake.mp4") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(fixtureHtml);
    } else {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("nope");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const tmp = mkdtempSync(join(tmpdir(), "kyg-sources-"));
  try {
    // Manifest track: pdf ok/pinned/fake/missing + direct videos + optional yt-dlp.
    const manifestPath = join(tmp, "manifest.json");
    const sources = [
      { id: "fixture-ok", url: `${base}/ok.pdf`, title: "Fixture PDF", publisher: "self-test" },
      { id: "fixture-pinned", url: `${base}/ok2.pdf`, title: "Pinned but wrong", publisher: "self-test", sha256: "0".repeat(64) },
      { id: "fixture-fake", url: `${base}/fake.pdf`, title: "HTML masquerade", publisher: "self-test" },
      { id: "fixture-missing", url: `${base}/missing.pdf`, title: "Gone", publisher: "self-test" },
      { id: "fixture-clip", url: `${base}/clip.mp4`, kind: "video", title: "Fixture mp4", publisher: "self-test" },
      { id: "fixture-fake-video", url: `${base}/fake.mp4`, kind: "video", title: "HTML as video", publisher: "self-test" },
      { id: "fixture-webm", url: `${base}/clip.webm`, kind: "video", title: "Fixture webm", publisher: "self-test" },
    ];
    const ytdlpAvailable = hasYtDlp();
    if (ytdlpAvailable) {
      sources.push({ id: "fixture-ytdlp", url: `${base}/clip2.mp4`, kind: "video", via: "yt-dlp", title: "Fixture via yt-dlp", publisher: "self-test" });
    }
    writeFileSync(manifestPath, JSON.stringify({ sources }, null, 2));
    const expectedCount = ytdlpAvailable ? 8 : 7;

    // Discovery track: an extract whose `# url:` headers point at the fixtures.
    const sourcesDir = join(tmp, "sources");
    mkdirSync(sourcesDir, { recursive: true });
    writeFileSync(
      join(sourcesDir, "fixture-extract.txt"),
      `# source: Fixture report\n# publisher: self-test\n# url: ${base}/ok.pdf\n# reportDate: 2026-12-24\n\nfixture body\n`,
    );
    const outDir = join(tmp, "media");

    const run = (extra = []) => {
      const args = parseArgs(["--manifest", manifestPath, "--sources-dir", sourcesDir, "--out", outDir, "--timeout", "5000", ...extra]);
      return main(args);
    };

    // Run 1 — but main() uses process.exit on failure paths; call internals
    // directly for assertion granularity instead.
    const { raw: manifestRaw, entries: manifestEntries } = loadManifest(manifestPath);
    const entries = mergeEntries(manifestEntries, discoverFromExtracts(sourcesDir));
    check("discovery finds the extract's # url: pdf", entries.some((e) => e.discoveredFrom?.endsWith("fixture-extract.txt")));
    check("manifest and discovery merged and deduped by url", entries.length === expectedCount);

    const plan = planFor(entries, outDir);
    const results = await pool(plan, 2, (item) => downloadOne(item, { force: false, timeout: 5000 }));
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));

    // --- pdf track ---
    const okEntry = results.find((r) => r.url === `${base}/ok.pdf`);
    check("valid pdf downloads", okEntry.status === "downloaded");
    check("archived pdf starts with %PDF-", existsSync(okEntry.dest) && readFileSync(okEntry.dest).subarray(0, 5).toString("latin1") === "%PDF-");
    const meta = JSON.parse(readFileSync(okEntry.meta, "utf8"));
    check("meta sidecar has url + sha256 + bytes + kind", meta.url === okEntry.url && /^[0-9a-f]{64}$/.test(meta.sha256) && meta.bytes === fixturePdf.length && meta.kind === "pdf");
    check("html masquerading as pdf is rejected", byId["fixture-fake"]?.status === "failed" && /not a valid pdf/.test(byId["fixture-fake"].error));
    check("404 is a failure, not an archive entry", byId["fixture-missing"]?.status === "failed" && !existsSync(join(outDir, "fixture-missing.pdf")));
    check("manifest pin mismatch fails the download", byId["fixture-pinned"]?.status === "failed" && /checksum mismatch/.test(byId["fixture-pinned"].error));

    // --- video track ---
    const clip = byId["fixture-clip"];
    check("valid mp4 downloads with ftyp magic", clip?.status === "downloaded" && readFileSync(clip.dest).subarray(4, 8).toString("latin1") === "ftyp");
    check("mp4 sidecar carries kind: video", JSON.parse(readFileSync(byId["fixture-clip"].meta, "utf8")).kind === "video");
    check("html masquerading as video is rejected", byId["fixture-fake-video"]?.status === "failed" && /not a valid video/.test(byId["fixture-fake-video"].error));
    const webm = byId["fixture-webm"];
    check("valid webm downloads with EBML magic", webm?.status === "downloaded" && readFileSync(webm.dest).readUInt32BE(0) === 0x1a45dfa3);

    // --- yt-dlp track (conditional: binary may be absent in CI) ---
    if (ytdlpAvailable) {
      const yt = byId["fixture-ytdlp"];
      check("yt-dlp entry downloads through the yt-dlp path", yt?.status === "downloaded" && JSON.parse(readFileSync(yt.meta, "utf8")).via === "yt-dlp");
    } else {
      skip("yt-dlp entry downloads through the yt-dlp path");
    }

    // --- idempotency + pins ---
    const again = await downloadOne(okEntry, { force: false, timeout: 5000 });
    check("second run skips the verified archive entry", again.status === "skipped");

    const dryEntries = planFor(entries, outDir);
    check("dry-run plan covers every entry", dryEntries.length === expectedCount);

    const changedPins = applyPins(manifestRaw, results);
    writeFileSync(manifestPath, JSON.stringify(manifestRaw, null, 2) + "\n");
    const repinned = JSON.parse(readFileSync(manifestPath, "utf8"));
    check(
      "--update-pins writes the verified sha256 into the manifest",
      changedPins >= 3 && repinned.sources.find((p) => p.id === "fixture-ok")?.sha256 === meta.sha256,
    );

    const pinnedOk = planFor(loadManifest(manifestPath).entries, outDir).find((p) => p.id === "fixture-ok");
    const skipWithPin = await downloadOne(pinnedOk, { force: false, timeout: 5000 });
    check("pinned archive entry still skips when the checksum matches", skipWithPin.status === "skipped");

    const tamperedMeta = JSON.parse(readFileSync(pinnedOk.meta, "utf8"));
    writeFileSync(pinnedOk.meta, JSON.stringify({ ...tamperedMeta, sha256: "0".repeat(64) }));
    const repaired = await downloadOne(pinnedOk, { force: false, timeout: 5000 });
    check(
      "pin mismatch on a stale archive forces a re-download",
      repaired.status === "downloaded" && JSON.parse(readFileSync(pinnedOk.meta, "utf8")).sha256 === meta.sha256,
    );

    // And the CLI end-to-end (only the valid id → overall exit 0 path).
    process.exitCode = 0;
    await run(["--only", "fixture-ok"]);
    check("cli run with only=fixture-ok exits cleanly", process.exitCode === 0);
  } finally {
    server.close();
    rmSync(tmp, { recursive: true, force: true });
  }

  const failed = checks.filter(([, ok]) => !ok);
  console.log(`\nself-test: ${checks.length - failed.length}/${checks.length} checks passed`);
  process.exit(failed.length === 0 ? 0 : 1);
}

/* -------------------------------- entry ---------------------------------- */

const args = parseArgs(process.argv.slice(2));
if (args.selfTest) {
  await selfTest();
} else {
  await main(args);
}
