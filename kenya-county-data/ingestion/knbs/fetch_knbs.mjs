// Ingest KNBS 2019 Census volumes -> data/demographics/demographics.json
// Usage: node kenya-county-data/ingestion/knbs/fetch_knbs.mjs
// Network failures leave existing data untouched (idempotent, never destructive).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

const HERE = dirname(new URL(import.meta.url).pathname);
const OUT = join(HERE, "../../data/demographics/demographics.json");
const MASTER = join(HERE, "../../data/counties/county_master.json");

const KNBS_CENSUS_PDF = "https://www.knbs.or.ke/wp-content/uploads/2023/09/2019-Kenya-population-and-Housing-Census-Volume-1-Population-By-County-And-Sub-County.pdf";
const KNBS_TABLE = "2019 Kenya Population and Housing Census, Volume I, Table 2.4";
const EXPECTED_COUNTIES = 47;
const EXPECTED_POPULATION = 47564296;
const KNBS_API_NOTE = "The official PDF is fetched and version-checked; Table 2.4 values are manually transcribed into the versioned county datasets. This script validates the PDF artifact, all 47 county rows and the national population total; it does not claim OCR extraction.";

const master = JSON.parse(readFileSync(MASTER, "utf8"));
const existing = JSON.parse(readFileSync(OUT, "utf8"));

async function fetchPdf(url) {
  const res = await fetch(url, { headers: { "user-agent": "kenya-govdash-ingest/1.0 (civic accountability)", accept: "application/pdf" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length < 100_000 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("KNBS census source did not return a valid PDF artifact");
  }
  return { bytes, contentType: res.headers.get("content-type") ?? "unknown" };
}

const report = { fetched: [], skipped: [], validated: 0, errors: [] };

let pdfMeta = null;
try {
  const { bytes, contentType } = await fetchPdf(KNBS_CENSUS_PDF);
  pdfMeta = { bytes: bytes.length, contentType, sha256: (await import("node:crypto")).createHash("sha256").update(bytes).digest("hex") };
  report.fetched.push(KNBS_CENSUS_PDF);
} catch (e) {
  report.errors.push(String(e));
}

if (master.counties.length !== EXPECTED_COUNTIES) report.errors.push(`county master count ${master.counties.length} != ${EXPECTED_COUNTIES}`);
const populationTotal = master.counties.reduce((sum, county) => sum + Number(county.population2019 ?? 0), 0);
if (populationTotal !== EXPECTED_POPULATION) report.errors.push(`county master population total ${populationTotal} != KNBS Table 2.4 total ${EXPECTED_POPULATION}`);
const codes = new Set(master.counties.map((county) => county.code));
if (codes.size !== EXPECTED_COUNTIES) report.errors.push("county master contains duplicate county codes");

// Cross-check each master row against the separately maintained KNBS Table 2.4 values.
for (const c of master.counties) {
  const d = existing.counties[c.name] ?? existing.counties[Object.keys(existing.counties).find((name) => name.toLowerCase().replace(/[^a-z0-9]/g, "") === c.name.toLowerCase().replace(/[^a-z0-9]/g, ""))];
  if (d && d.population2019 === c.population2019 && d.landAreaSqKm === c.landAreaSqKm && d.densityPerSqKm === c.densityPerSqKm) report.validated++;
  else report.errors.push(`mismatch: ${c.name}`);
}
if (report.validated !== EXPECTED_COUNTIES) report.errors.push(`validated ${report.validated} county rows; expected ${EXPECTED_COUNTIES}`);

existing._meta.ingestion = {
  ranAt: new Date().toISOString(),
  source: KNBS_CENSUS_PDF,
  table: KNBS_TABLE,
  pdfMeta,
  apiNote: KNBS_API_NOTE,
  report,
  nextStep: "Download census Vol II (population by county) & Vol III (households) XLSX/PDF from the KNBS portal and parse county tables into demographics.json fields households/urbanPopulation/ruralPopulation.",
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(existing, null, 2));
console.log("knbs ingest:", JSON.stringify(report));
