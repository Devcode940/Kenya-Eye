#!/usr/bin/env node
// Build-time ingest: Parliament of Kenya Senate directory -> src/data/senate-roster.ts.
// Current officeholders come from the official Parliament directory and individual profiles.
// Usage: node scripts/fetch-senate.mjs [--input FILE] [--captured-at YYYY-MM-DD].
// Without --input, fetches all paginated directory rows. --input supports offline regeneration.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIRECTORY_URL = "https://www.parliament.go.ke/the-senate/senators";
const OUT_PATH = join(ROOT, "src/data/senate-roster.ts");
const SNAPSHOT_PATH = join(ROOT, "kenya-county-data/data/governance/parliament-senate-roster.json");
const EFFECTIVE_DATES = {
  baringo: "2025-12-02",
  bungoma: "2022-12-30",
  elgeyomarakwet: "2023-01-19",
};

function fail(message) {
  console.error("[fetch-senate] ERROR: " + message);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { input: null, capturedAt: new Date().toISOString().slice(0, 10) };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--input") args.input = argv[++i];
    else if (argv[i] === "--captured-at") args.capturedAt = argv[++i];
    else fail("unknown argument: " + argv[i]);
  }
  return args;
}

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&#x2F;/gi, "/");
}

function stripHtml(value) {
  return decodeHtml(value.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function cleanName(value) {
  return value
    .replace(/^Sen\.\s*/i, "")
    .replace(/^\(Dr\.\)\s*/i, "")
    .replace(/^Prof\.\s*/i, "")
    .replace(/,\s*(?:EGH|CBS|MP|SC)(?:\s*,\s*(?:EGH|CBS|MP|SC))*\s*$/i, "")
    .trim();
}

function parsePage(html) {
  const table = html.match(/<table[^>]*>[\s\S]*?<\/table>/i)?.[0];
  if (!table) return [];
  const rows = [];
  for (const match of table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...match[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((item) => item[1]);
    if (cells.length < 6) continue;
    const sourceName = stripHtml(cells[0]);
    const countyText = stripHtml(cells[2]);
    const party = stripHtml(cells[3]);
    const status = stripHtml(cells[4]);
    const href = cells[5].match(/href=["']([^"']+)["']/i)?.[1];
    if (!sourceName || !party || !href || !["Elected", "Nominated"].includes(status)) continue;
    rows.push({
      sourceName,
      name: cleanName(sourceName),
      county: status === "Nominated" ? null : countyText,
      party,
      status,
      profileUrl: new URL(href, DIRECTORY_URL).toString(),
    });
  }
  return rows;
}

async function fetchDirectory() {
  const all = [];
  for (let page = 0; page < 20; page += 1) {
    const url = DIRECTORY_URL + "?page=" + page;
    let response;
    try {
      response = await fetch(url, {
        headers: { accept: "text/html", "user-agent": "KenyaEye-data-ingest/1.0" },
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      fail("network error fetching " + url + ": " + (error?.message ?? error));
    }
    if (!response.ok) fail("HTTP " + response.status + " fetching " + url);
    const rows = parsePage(await response.text());
    if (rows.length === 0) break;
    all.push(...rows);
  }
  return all;
}

function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function normalizeCounty(value) {
  const key = normalize(value).replace(/county$/, "");
  return key === "nairobicity" ? "nairobi" : key;
}

function slug(value) {
  return normalizeCounty(value).slice(0, 70);
}

function validate(rows) {
  const elected = rows.filter((row) => row.status === "Elected");
  const nominated = rows.filter((row) => row.status === "Nominated");
  const counties = elected.map((row) => normalizeCounty(row.county));
  if (rows.length !== 67 || elected.length !== 47 || nominated.length !== 20 || new Set(counties).size !== 47) {
    fail("expected 67 records (47 elected counties + 20 nominated), got " + rows.length + " (" + elected.length + "/" + nominated.length + ")");
  }
  if (rows.some((row) => !row.sourceUrl || !row.sourceUrl.startsWith("https://www.parliament.go.ke/"))) {
    fail("every roster row must link to an official Parliament profile");
  }
  if (new Set(rows.map((row) => row.id)).size !== 67) fail("roster IDs are not unique");
}

function renderModule(rows, meta) {
  return [
    "// Generated from the Parliament of Kenya official Senate members directory.",
    "// Every row links to an individual Parliament member profile; no mirror is used as the current roster.",
    "",
    "export interface SenateRosterRow {",
    '  id: string; name: string; party: string; county: string | null; seat: "Elected" | "Nominated";',
    '  sourceTier: "primary"; evidenceMode: "direct"; retrievalMethod: string; documentVersion: string;',
    "  retrievedAt: string; effectiveDate: string | null; sourceUrl: string;",
    "}",
    "",
    "export interface SenateRosterMeta {",
    "  source: string; dataset: string; url: string; capturedAt: string; rosterCount: number;",
    "  electedSeatCount: number; nominatedSeatCount: number; directProfileCount: number; unverifiedCount: number;",
    "}",
    "",
    "export const SENATE_ROSTER_META: SenateRosterMeta = " + JSON.stringify(meta, null, 2) + ";",
    "",
    "export const SENATE_ROSTER: SenateRosterRow[] = " + JSON.stringify(rows, null, 2) + ";",
    "",
  ].join("\n");
}

const args = parseArgs(process.argv.slice(2));
let sourceRows;
if (args.input) {
  const input = JSON.parse(readFileSync(resolve(args.input), "utf8"));
  sourceRows = input.records ?? input;
  args.capturedAt = input._meta?.capturedAt ?? args.capturedAt;
} else {
  sourceRows = await fetchDirectory();
}

const previous = existsSync(SNAPSHOT_PATH) ? JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")).records ?? [] : [];
const oldByCounty = new Map(previous.filter((row) => row.seat === "Elected").map((row) => [normalizeCounty(row.county), row.id]));
const oldByName = new Map(previous.map((row) => [normalize(row.name), row.id]));

const rows = sourceRows.map((row) => {
  const status = row.status ?? row.seat;
  const name = cleanName(row.sourceName ?? row.name);
  const county = status === "Nominated" ? null : row.county;
  const sourceUrl = row.profileUrl ?? row.sourceUrl;
  const id = row.id ?? (status === "Elected"
    ? oldByCounty.get(normalizeCounty(county)) ?? "parliament-senator-" + slug(county)
    : oldByName.get(normalize(name)) ?? "parliament-nominated-" + slug(name));
  const effectiveDate = county ? EFFECTIVE_DATES[normalizeCounty(county)] ?? row.effectiveDate ?? null : null;
  return {
    id,
    name,
    party: row.party,
    county,
    seat: status,
    sourceTier: "primary",
    evidenceMode: "direct",
    retrievalMethod: "official Parliament of Kenya Senate directory member profile",
    documentVersion: "Members of The Senate directory captured " + args.capturedAt + (effectiveDate ? "; effective date separately supported by election/Gazette/Hansard evidence" : ""),
    retrievedAt: args.capturedAt,
    effectiveDate,
    sourceUrl,
  };
});

validate(rows);
const meta = {
  source: "Parliament of Kenya official Senate members directory (direct member profiles)",
  dataset: "13th Parliament current Senate roster",
  url: DIRECTORY_URL,
  capturedAt: args.capturedAt,
  rosterCount: rows.length,
  electedSeatCount: rows.filter((row) => row.seat === "Elected").length,
  nominatedSeatCount: rows.filter((row) => row.seat === "Nominated").length,
  directProfileCount: rows.filter((row) => Boolean(row.sourceUrl)).length,
  unverifiedCount: rows.filter((row) => !row.sourceUrl).length,
};
const snapshot = { _meta: meta, records: rows };
mkdirSync(dirname(SNAPSHOT_PATH), { recursive: true });
writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + "\n");
writeFileSync(OUT_PATH, renderModule(rows, meta));
console.log("[fetch-senate] wrote " + rows.length + " direct Parliament records to " + OUT_PATH);
