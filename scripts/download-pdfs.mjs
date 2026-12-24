#!/usr/bin/env node
// Auto-download the PDF sources cited by this repo into a local, gitignored
// archive — build-time source material, never fetched by the browser.
//
// Discovery (two tracks, deduplicated by URL):
//   1. Every `# url: …pdf` header in kenya-county-data/ingestion/**/sources/*.txt
//      (the verbatim source extracts used by the data pipelines).
//   2. kenya-county-data/sources/pdf_manifest.json — PDFs cited in application
//      code (REPORTS arrays, absorption sources) that no extract links to.
//
// Every download is verified: HTTP success, byte cap, and the `%PDF-` magic —
// a HTML error page served as .pdf is rejected, never archived. Each file gets
// a `<id>.pdf.meta.json` sidecar with url, sha256, bytes and provenance.
// Existing verified files are skipped (idempotent) unless --force.
//
// Usage:
//   node scripts/download-pdfs.mjs                 # download everything missing
//   node scripts/download-pdfs.mjs --dry-run       # print the plan, fetch nothing
//   node scripts/download-pdfs.mjs --only ID       # one entry
//   node scripts/download-pdfs.mjs --force         # re-download even if present
//   node scripts/download-pdfs.mjs --self-test     # offline e2e proof (local HTTP fixture)
//
// Flags: --dry-run --force --only ID --timeout MS --concurrency N
//        --out DIR --manifest PATH --sources-dir DIR --update-pins --self-test
//
// Integrity pins: a manifest entry may carry `sha256`. When present it is
// enforced on every download AND on skip (a stale/tampered archive file is
// re-downloaded; a content mismatch fails the run). `--update-pins` writes
// the verified sha256 of every successful fetch back into the manifest —
// the scheduled workflow commits those pins so upstream changes are visible
// in git history.
//
// Exit codes: 0 = all entries downloaded/skipped; 1 = at least one failure
// (or bad usage); self-test: 0 = all checks passed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SOURCES_DIR = join(ROOT, "kenya-county-data", "ingestion");
const DEFAULT_MANIFEST = join(ROOT, "kenya-county-data", "sources", "pdf_manifest.json");
const DEFAULT_OUT = join(ROOT, "kenya-county-data", "sources", "pdfs");

const USER_AGENT = "Kenya-Eye-source-ingest/1.0 (build-time PDF archive)";
const MAX_BYTES = 200 * 1024 * 1024; // 200 MB hard cap per file
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_CONCURRENCY = 2;
const RETRIES = 2;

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

function isPdfUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function looksLikePdfPath(url) {
  try {
    return new URL(url).pathname.toLowerCase().endsWith(".pdf");
  } catch {
    return false;
  }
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

/** Track 1 — PDF urls cited by the verbatim source extracts. */
function discoverFromExtracts(sourcesDir) {
  const entries = [];
  for (const file of walkTxt(sourcesDir)) {
    const { urls, source, publisher, reportDate } = parseExtractHeaders(file);
    for (const url of urls) {
      if (!isPdfUrl(url) || !looksLikePdfPath(url)) continue;
      const rel = file.replace(ROOT + "/", "").replace(ROOT + "\\", "");
      const base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "source");
      const id = `${slugify(base.replace(/\.pdf$/i, "")) || "source"}-${shortHash(url)}`;
      entries.push({ id, url, title: source, publisher, reportDate, discoveredFrom: rel });
    }
  }
  return entries;
}

/** Track 2 — explicit manifest (code-cited PDFs). Returns the raw document
 * (so --update-pins can write sha256 values back) plus its parsed entries. */
function loadManifest(path) {
  const raw = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : { pdfs: [] };
  if (!Array.isArray(raw.pdfs)) throw new Error(`${path}: "pdfs" array missing`);
  const entries = raw.pdfs.map((p, i) => {
    if (!p.id || !/^[a-z0-9][a-z0-9-]*$/.test(p.id)) throw new Error(`${path}: pdfs[${i}] needs a lowercase slug id`);
    if (!p.url || !isPdfUrl(p.url)) throw new Error(`${path}: pdfs[${i}] needs a valid http(s) url`);
    if (p.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(p.sha256)) throw new Error(`${path}: pdfs[${i}].sha256 must be 64 lowercase hex chars`);
    return { ...p, citedIn: p.citedIn ?? null };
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
  if (!raw || !Array.isArray(raw.pdfs)) return 0;
  let changed = 0;
  for (const r of results) {
    if ((r.status !== "downloaded" && r.status !== "skipped") || !r.sha256) continue;
    const entry = raw.pdfs.find((p) => p.url === r.url);
    if (entry) {
      if (entry.sha256 !== r.sha256) {
        entry.sha256 = r.sha256;
        changed++;
      }
    } else {
      const added = { id: r.id, url: r.url };
      if (r.title) added.title = r.title;
      if (r.publisher) added.publisher = r.publisher;
      if (r.fiscalYear) added.fiscalYear = r.fiscalYear;
      if (r.citedIn) added.citedIn = r.citedIn;
      if (r.discoveredFrom) added.discoveredFrom = r.discoveredFrom;
      added.sha256 = r.sha256;
      raw.pdfs.push(added);
      changed++;
    }
  }
  return changed;
}

/* ------------------------------- downloading ------------------------------ */

function planFor(entries, outDir) {
  return entries.map((e) => {
    const dest = join(outDir, `${e.id}.pdf`);
    return { ...e, dest, meta: `${dest}.meta.json` };
  });
}

async function fetchWithRetry(url, timeoutMs) {
  let lastErr = null;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { "user-agent": USER_AGENT, accept: "application/pdf,*/*" },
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

async function downloadOne(item, { force, timeout }) {
  const pin = item.sha256 ?? null;
  if (!force && existsSync(item.dest) && existsSync(item.meta)) {
    try {
      const head = readFileSync(item.dest).subarray(0, 5).toString("latin1");
      if (head.startsWith("%PDF-")) {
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
    const res = await fetchWithRetry(item.url, timeout);
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES) throw new Error(`content-length ${declared} exceeds ${MAX_BYTES} byte cap`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) throw new Error("empty body");
    if (buf.length > MAX_BYTES) throw new Error(`body ${buf.length} exceeds ${MAX_BYTES} byte cap`);
    if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") {
      const ctype = res.headers.get("content-type") ?? "unknown";
      throw new Error(`not a PDF (content-type: ${ctype}, first bytes: ${JSON.stringify(buf.subarray(0, 16).toString("latin1"))})`);
    }
    const sha256 = createHash("sha256").update(buf).digest("hex");
    if (pin && sha256 !== pin) throw new Error(`checksum mismatch (manifest pins ${pin}, got ${sha256})`);
    const meta = {
      id: item.id,
      url: item.url,
      title: item.title ?? null,
      publisher: item.publisher ?? null,
      fiscalYear: item.fiscalYear ?? null,
      citedIn: item.citedIn ?? null,
      discoveredFrom: item.discoveredFrom ?? null,
      reportDate: item.reportDate ?? null,
      bytes: buf.length,
      sha256,
      contentType: res.headers.get("content-type"),
      downloadedAt: new Date().toISOString(),
    };
    mkdirSync(dirname(item.dest), { recursive: true });
    writeFileSync(item.dest, buf);
    writeFileSync(item.meta, JSON.stringify(meta, null, 2) + "\n");
    return { ...item, status: "downloaded", bytes: buf.length, sha256 };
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
    console.error("download-pdfs: no PDF sources discovered (extracts + manifest both empty)");
    process.exit(1);
  }
  const plan = planFor(entries, args.out);

  if (args.dryRun) {
    console.log(`download-pdfs: ${plan.length} PDF source(s) planned → ${args.out}`);
    for (const p of plan) {
      const have = existsSync(p.dest) ? "present" : "missing";
      console.log(`  [${have}] ${p.id}\n           ${p.url}`);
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
  console.log(`download-pdfs: ${counts.downloaded} downloaded, ${counts.skipped} skipped, ${counts.failed} failed (${plan.length} total)`);
  if (args.updatePins) {
    const changed = applyPins(manifestRaw, results);
    if (changed > 0) {
      mkdirSync(dirname(args.manifest), { recursive: true });
      writeFileSync(args.manifest, JSON.stringify(manifestRaw, null, 2) + "\n");
      console.log(`download-pdfs: wrote ${changed} sha256 pin(s) → ${args.manifest}`);
    } else {
      console.log("download-pdfs: sha256 pins already current");
    }
  }
  if (counts.failed > 0) process.exitCode = 1;
}

/* ------------------------------- self-test ------------------------------- */

/** Offline end-to-end proof: local HTTP fixture server serving a real %PDF-,
 * an HTML page masquerading as .pdf (must be rejected), and a 404 — plus a
 * discovery round-trip through a temp extract. No external network. */
async function selfTest() {
  const checks = [];
  const check = (name, ok) => {
    checks.push([name, ok]);
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  };

  const fixturePdf = Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n", "latin1"), Buffer.alloc(64, 0x20), Buffer.from("\n%%EOF\n", "latin1")]);
  const server = createServer((req, res) => {
    if (req.url === "/ok.pdf" || req.url === "/ok2.pdf") {
      res.writeHead(200, { "content-type": "application/pdf" });
      res.end(fixturePdf);
    } else if (req.url === "/fake.pdf") {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<html><body>login required</body></html>");
    } else {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("nope");
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const tmp = mkdtempSync(join(tmpdir(), "kyg-pdfs-"));
  try {
    // Manifest track: valid / fake / missing.
    const manifestPath = join(tmp, "manifest.json");
    writeFileSync(
      manifestPath,
      JSON.stringify({
        pdfs: [
          { id: "fixture-ok", url: `${base}/ok.pdf`, title: "Fixture PDF", publisher: "self-test" },
          { id: "fixture-pinned", url: `${base}/ok2.pdf`, title: "Pinned but wrong", publisher: "self-test", sha256: "0".repeat(64) },
          { id: "fixture-fake", url: `${base}/fake.pdf`, title: "HTML masquerade", publisher: "self-test" },
          { id: "fixture-missing", url: `${base}/missing.pdf`, title: "Gone", publisher: "self-test" },
        ],
      }),
    );
    // Discovery track: an extract whose `# url:` header points at the fixture.
    const sourcesDir = join(tmp, "sources");
    mkdirSync(sourcesDir, { recursive: true });
    writeFileSync(
      join(sourcesDir, "fixture-extract.txt"),
      `# source: Fixture report\n# publisher: self-test\n# url: ${base}/ok.pdf\n# reportDate: 2026-12-22\n\nfixture body\n`,
    );
    const outDir = join(tmp, "pdfs");

    const run = (extra = []) => {
      const args = parseArgs(["--manifest", manifestPath, "--sources-dir", sourcesDir, "--out", outDir, "--timeout", "5000", ...extra]);
      return main(args);
    };

    // Run 1 — but main() uses process.exit on failure paths; call internals
    // directly for assertion granularity instead.
    const { raw: manifestRaw, entries: manifestEntries } = loadManifest(manifestPath);
    const entries = mergeEntries(manifestEntries, discoverFromExtracts(sourcesDir));
    check("discovery finds the extract's # url: pdf", entries.some((e) => e.discoveredFrom?.endsWith("fixture-extract.txt")));
    check("manifest and discovery merged and deduped by url", entries.length === 4); // ok.pdf cited twice → 4 unique urls

    const plan = planFor(entries, outDir);
    const results = await pool(plan, 2, (item) => downloadOne(item, { force: false, timeout: 5000 }));
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));

    const okEntry = results.find((r) => r.url === `${base}/ok.pdf`);
    check("valid pdf downloads", okEntry.status === "downloaded");
    check("archived file starts with %PDF-", existsSync(okEntry.dest) && readFileSync(okEntry.dest).subarray(0, 5).toString("latin1") === "%PDF-");
    const meta = JSON.parse(readFileSync(okEntry.meta, "utf8"));
    check("meta sidecar has url + sha256 + bytes", meta.url === okEntry.url && /^[0-9a-f]{64}$/.test(meta.sha256) && meta.bytes === fixturePdf.length);

    check("html masquerading as pdf is rejected", byId["fixture-fake"]?.status === "failed" && /not a PDF/.test(byId["fixture-fake"].error));
    check("404 is a failure, not an archive entry", byId["fixture-missing"]?.status === "failed" && !existsSync(join(outDir, "fixture-missing.pdf")));
    check("manifest pin mismatch fails the download", byId["fixture-pinned"]?.status === "failed" && /checksum mismatch/.test(byId["fixture-pinned"].error));

    // Run 2 — idempotent skip.
    const again = await downloadOne(okEntry, { force: false, timeout: 5000 });
    check("second run skips the verified archive entry", again.status === "skipped");

    // Dry-run never touches the network.
    const dryEntries = planFor(entries, outDir);
    check("dry-run plan covers every entry", dryEntries.length === 4);

    // Pin flow: --update-pins records verified hashes; pinned entries then
    // enforce them on skip (stale/tampered archives re-download).
    const changedPins = applyPins(manifestRaw, results);
    writeFileSync(manifestPath, JSON.stringify(manifestRaw, null, 2) + "\n");
    const repinned = JSON.parse(readFileSync(manifestPath, "utf8"));
    check(
      "--update-pins writes the verified sha256 into the manifest",
      changedPins === 1 && repinned.pdfs.find((p) => p.id === "fixture-ok")?.sha256 === meta.sha256,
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
