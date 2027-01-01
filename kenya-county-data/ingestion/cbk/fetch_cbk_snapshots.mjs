#!/usr/bin/env node
// ingestion/cbk/fetch_cbk_snapshots.mjs — fetch live Central Bank of Kenya pages.
//
// The debt and cross-check datasets were built from hand-copied search-index extracts
// because the CBK pages could not be fetched from the ingest environment. This step
// acquires the pages themselves: it downloads each CBK page, checks that the expected
// table markers are present, and stores the raw HTML with its sha256 in
// kenya-county-data/ingestion/cbk/snapshots/manifest.json.
//
// It fails hard on an HTTP error, a timeout, an empty body, or a page that lacks the
// expected markers, so a changed or blocked page never produces a silent snapshot.
// It does not parse figures into datasets; that step is a follow-up once the live
// table structure has been confirmed from a real fetch.
//
// Env: KYG_CBK_ORIGIN (default https://www.centralbank.go.ke) and KYG_CBK_OUT (tests).

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_OUT = join(HERE, "snapshots");
export const TIMEOUT_MS = 30_000;

export const PAGES = [
  {
    id: "public-debt",
    path: "/public-debt/",
    // Markers from the published public-debt table header (Domestic / External / Total).
    markers: ["Domestic Debt", "External Debt", "Total"],
  },
  {
    id: "exchange-rates",
    path: "/exchange-rates/",
    markers: ["Daily KES Exchange Rates", "Exchange Rate"],
  },
];

/** Returns the markers that are absent from the page. An empty list means it is valid. */
export function missingMarkers(page, html) {
  return page.markers.filter((marker) => !html.includes(marker));
}

/** Download one page. Throws on any failure; never returns a partial body. */
export async function fetchPage(origin, page, fetchImpl = fetch) {
  const url = new URL(page.path, origin);
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { accept: "text/html", "user-agent": "Kenya-GovDash-ingest/1.0" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`${page.id}: request failed (${error instanceof Error ? error.message : error})`);
  }
  if (!response.ok) throw new Error(`${page.id}: HTTP ${response.status} from ${url}`);
  const html = await response.text();
  if (!html.trim()) throw new Error(`${page.id}: empty body from ${url}`);
  const missing = missingMarkers(page, html);
  if (missing.length) throw new Error(`${page.id}: page lacks expected markers: ${missing.join(", ")}`);
  return { url: url.toString(), html };
}

export function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Fetch every page, write the raw HTML, and update the manifest. Throws on the first failure. */
export async function snapshotAll({ origin, outDir, fetchImpl = fetch, now = () => new Date() }) {
  mkdirSync(outDir, { recursive: true });
  const manifestPath = join(outDir, "manifest.json");
  const entries = [];
  for (const page of PAGES) {
    const { url, html } = await fetchPage(origin, page, fetchImpl);
    const file = `${page.id}.html`;
    writeFileSync(join(outDir, file), html, "utf8");
    entries.push({ id: page.id, url, file, bytes: Buffer.byteLength(html, "utf8"), sha256: sha256(html) });
  }
  const manifest = { fetchedAt: now().toISOString(), origin, pages: entries };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}

async function main() {
  const origin = process.env.KYG_CBK_ORIGIN?.trim() || "https://www.centralbank.go.ke";
  const outDir = process.env.KYG_CBK_OUT?.trim() || DEFAULT_OUT;
  try {
    const manifest = await snapshotAll({ origin, outDir });
    for (const page of manifest.pages) console.log(`cbk: ${page.id} ${page.bytes} bytes sha256 ${page.sha256.slice(0, 12)}…`);
    console.log(`cbk: wrote ${manifest.pages.length} snapshot(s) to ${outDir}`);
  } catch (error) {
    console.error(`FAIL: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
