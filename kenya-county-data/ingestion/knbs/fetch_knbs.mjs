// Ingest KNBS 2019 Census Volume I Table 2.4 -> data/demographics/demographics.json
// Usage: node kenya-county-data/ingestion/knbs/fetch_knbs.mjs
// Requires poppler-utils (pdftotext) for direct PDF table validation in CI.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";

const HERE = dirname(new URL(import.meta.url).pathname);
const OUT = join(HERE, "../../data/demographics/demographics.json");
const MASTER = join(HERE, "../../data/counties/county_master.json");
const TABLE_FILE = join(HERE, "../../data/demographics/knbs-table-2-4.json");

const KNBS_SOURCE_PAGE = "https://repository.knbs.or.ke/entities/publication/2521aa6d-1c77-4929-b238-f2d4db65ceab";
const KNBS_CENSUS_PDF = "https://repository.knbs.or.ke/server/api/core/bitstreams/4ec8e85f-c86c-45b0-bb62-6b926e6b5c45/content";
const KNBS_TABLE = "2019 Kenya Population and Housing Census, Volume I, Table 2.4";
const EXPECTED_COUNTIES = 47;

const master = JSON.parse(readFileSync(MASTER, "utf8"));
const existing = JSON.parse(readFileSync(OUT, "utf8"));
const reference = JSON.parse(readFileSync(TABLE_FILE, "utf8"));
const expected = reference.counties;

const normalize = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const report = { fetched: [], skipped: [], validated: 0, pdfTextValidated: 0, errors: [] };

async function fetchPdf(url) {
  const res = await fetch(url, { headers: { "user-agent": "kenya-eye-census-validation/1.0", accept: "application/pdf" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 100_000 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("KNBS census source did not return a valid PDF artifact");
  }
  return { bytes, contentType: res.headers.get("content-type") ?? "unknown" };
}

let pdfMeta = null;
const tmp = mkdtempSync(join(tmpdir(), "kenya-eye-knbs-"));
try {
  const { bytes, contentType } = await fetchPdf(KNBS_CENSUS_PDF);
  pdfMeta = { bytes: bytes.length, contentType, sha256: createHash("sha256").update(bytes).digest("hex") };
  report.fetched.push(KNBS_CENSUS_PDF);

  const pdfPath = join(tmp, "knbs-volume-i.pdf");
  writeFileSync(pdfPath, bytes);
  const extracted = spawnSync("pdftotext", ["-layout", pdfPath, "-"], { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (extracted.error?.code === "ENOENT") {
    const message = "pdftotext is required for direct Table 2.4 validation; install poppler-utils";
    if (process.env.CI) report.errors.push(message);
    else report.skipped.push(message);
  } else if (extracted.status !== 0) {
    report.errors.push(`pdftotext failed: ${extracted.stderr || extracted.status}`);
  } else {
    const text = extracted.stdout ?? "";
    const startMatch = /Table\s*2\.\s*4:/i.exec(text);
    const start = startMatch?.index ?? -1;
    const remainder = start >= 0 ? text.slice(start + startMatch[0].length) : "";
    const endMatch = /Table\s*2\.\s*5/i.exec(remainder);
    const end = endMatch ? start + startMatch[0].length + endMatch.index : -1;
    if (start < 0 || end < 0) {
      report.errors.push("Could not isolate KNBS Table 2.4 from the downloaded PDF");
    } else {
      const tableText = text.slice(start, end);
      for (const row of expected) {
        const nameParts = row.county.split(/[^A-Za-z0-9]+/).filter(Boolean);
        const namePattern = nameParts.map((part) => part.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\      const lines = tableText.split(/\r?\n/);
      for (const row of expected) {
        const line = lines.find((candidate) => normalize(candidate).includes(normalize(row.county)) && /\d/.test(candidate));
        if (!line) {
          report.errors.push(`PDF Table 2.4 row missing: ${row.county}`);
          continue;
        }
        const values = line.match(/[\d,]+(?:\.\d+)?/g) ?? [];
        if (values.length < 3) {
          report.errors.push(`PDF Table 2.4 values unreadable: ${row.county} — ${line}`);
          continue;
        }
        const population = Number(values[0].replace(/,/g, ""));
        const area = Number(values[1].replace(/,/g, ""));
        const density = Number(values[2].replace(/,/g, ""));")).join("[^A-Za-z0-9]+");
        const rowPattern = new RegExp(`${namePattern}[^\\\\d]*([\\\\d,]+)\\\\s+([\\\\d,]+(?:\\\\.\\\\d+)?)\\\\s+([\\\\d,]+)`, "i");
        const match = rowPattern.exec(tableText);
        if (!match) {
          report.errors.push(`PDF Table 2.4 row missing: ${row.county}`);
          continue;
        }
        const population = Number(match[1].replace(/,/g, ""));
        const area = Number(match[2].replace(/,/g, ""));
        const density = Number(match[3].replace(/,/g, ""));
        if (population !== row.population2019 || Math.round(area * 10) / 10 !== row.landAreaSqKm || density !== row.densityPerSqKm) {
          report.errors.push(`PDF Table 2.4 mismatch for ${row.county}: ${population}, ${area}, ${density}`);
        } else {
          report.pdfTextValidated++;
        }
      }
    }
  }
} catch (e) {
  report.errors.push(String(e));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (expected.length !== EXPECTED_COUNTIES) report.errors.push(`KNBS Table 2.4 manifest has ${expected.length} rows; expected ${EXPECTED_COUNTIES}`);
const referencePopulation = expected.reduce((sum, row) => sum + row.population2019, 0);
if (referencePopulation !== reference._meta.populationTotal) report.errors.push("KNBS reference manifest population total does not match its metadata");
if (master.counties.length !== EXPECTED_COUNTIES) report.errors.push(`county master count ${master.counties.length} != ${EXPECTED_COUNTIES}`);
const populationTotal = master.counties.reduce((sum, county) => sum + Number(county.population2019 ?? 0), 0);
if (populationTotal !== reference._meta.populationTotal) report.errors.push(`county master population total ${populationTotal} != KNBS Table 2.4 total ${reference._meta.populationTotal}`);
const codes = new Set(master.counties.map((county) => county.code));
if (codes.size !== EXPECTED_COUNTIES) report.errors.push("county master contains duplicate county codes");

for (const row of expected) {
  const c = master.counties.find((county) => normalize(county.name) === normalize(row.county));
  const d = existing.counties[row.county] ?? existing.counties[Object.keys(existing.counties).find((name) => normalize(name) === normalize(row.county))];
  if (!c) {
    report.errors.push(`county master row missing: ${row.county}`);
    continue;
  }
  if (!d) {
    report.errors.push(`demographics row missing: ${row.county}`);
    continue;
  }
  const matches = c.population2019 === row.population2019 && c.landAreaSqKm === row.landAreaSqKm && c.densityPerSqKm === row.densityPerSqKm &&
    d.population2019 === row.population2019 && d.landAreaSqKm === row.landAreaSqKm && d.densityPerSqKm === row.densityPerSqKm;
  if (matches) report.validated++;
  else report.errors.push(`data mismatch against KNBS Table 2.4 manifest: ${row.county}`);
}
if (report.validated !== EXPECTED_COUNTIES) report.errors.push(`validated ${report.validated} county rows; expected ${EXPECTED_COUNTIES}`);
if (process.env.CI && report.pdfTextValidated !== EXPECTED_COUNTIES) report.errors.push(`PDF text validated ${report.pdfTextValidated} rows; expected ${EXPECTED_COUNTIES}`);

existing._meta.source = "Kenya National Bureau of Statistics (KNBS)";
existing._meta.url = KNBS_CENSUS_PDF;
existing._meta.sourcePageUrl = KNBS_SOURCE_PAGE;
existing._meta.reportDate = "2019-11";
existing._meta.table = KNBS_TABLE;
existing._meta.ingestion = {
  ranAt: new Date().toISOString(),
  source: KNBS_CENSUS_PDF,
  sourcePageUrl: KNBS_SOURCE_PAGE,
  table: KNBS_TABLE,
  pdfMeta,
  report,
  apiNote: "Table 2.4 is versioned in knbs-table-2-4.json and checked against county_master.json, demographics.json and the downloaded PDF text (pdftotext).",
  nextStep: "Download Census Vol II/III tables for households and urban/rural splits before populating those currently-null fields.",
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(existing, null, 2));
console.log("knbs ingest:", JSON.stringify(report));
if (report.errors.length) process.exitCode = 1;
