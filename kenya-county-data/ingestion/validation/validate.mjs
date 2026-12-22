// Validate all data/*.json files against structural rules + county code coverage.
// Usage: node kenya-county-data/ingestion/validation/validate.mjs   (exit 1 on errors)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const DATA = join(dirname(new URL(import.meta.url).pathname), "../../data");
const errors = [];
const warnings = [];

function load(rel) {
  return JSON.parse(readFileSync(join(DATA, rel), "utf8"));
}

const master = load("counties/county_master.json");
const codes = new Set(master.counties.map((c) => c.code));
const names = new Set(master.counties.map((c) => c.name));

if (master.counties.length !== 47) errors.push(`county_master has ${master.counties.length} counties, expected 47`);
for (const c of master.counties) {
  if (!(c.code >= 1 && c.code <= 47)) errors.push(`bad code ${c.code}`);
  if (!c.governor?.name) errors.push(`${c.name}: missing governor`);
  if (!c.senator?.name) warnings.push(`${c.name}: missing senator`);
  if (!c.womanRepresentative?.name) warnings.push(`${c.name}: missing woman rep`);
  if (typeof c.population2019 !== "number" || c.population2019 <= 0) errors.push(`${c.name}: bad population`);
}

const geo = load("counties/county_boundaries.geojson");
if (geo.type !== "FeatureCollection" || geo.features.length !== 47) errors.push("geojson must have 47 features");
for (const f of geo.features) {
  const [lon, lat] = f.geometry.coordinates;
  if (lon < 32 || lon > 42 || lat < -5 || lat > 5) errors.push(`centroid out of Kenya bounds: ${f.properties.name}`);
}

const domains = ["demographics/demographics.json", "elections/elections_2022.json", "finance/finance.json", "governance/governance.json", "health/health.json", "education/education.json", "agriculture/agriculture.json", "infrastructure/infrastructure.json", "projects/projects.json", "procurement/procurement.json", "environment/environment.json"];
for (const d of domains) {
  const j = load(d);
  const countyMap = j.counties ?? (d.startsWith("finance") ? null : null);
  if (d.startsWith("finance")) {
    for (const r of j.counties) {
      if (!names.has(r.countyName)) errors.push(`finance: unknown county ${r.countyName}`);
      if (r.overallAbsorption != null && (r.overallAbsorption < 0 || r.overallAbsorption > 100)) errors.push(`finance: absorption out of range ${r.countyName}`);
      if (!r.source) errors.push(`finance: missing source ${r.countyName}`);
    }
    continue;
  }
  const keys = Object.keys(countyMap);
  if (keys.length !== 47) errors.push(`${d}: ${keys.length} county entries, expected 47`);
  for (const k of keys) {
    if (!names.has(k)) errors.push(`${d}: unknown county ${k}`);
    if (countyMap[k].countyCode !== master.counties.find((c) => c.name === k)?.code) errors.push(`${d}: code mismatch ${k}`);
  }
}

// Budget absorption dataset (CoB BIRR): structure, ranges, source attribution,
// and published-vs-computed absorption consistency.
const abs = load("absorption/absorption.json");
if (!Array.isArray(abs.records) || abs.records.length < 1) {
  errors.push("absorption: records array missing or empty");
} else {
  const absIds = new Set();
  const LEVELS = new Set(["national", "county"]);
  const PERIODS = new Set(["quarter", "half-year", "annual"]);
  for (const r of abs.records) {
    const tag = `absorption:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("absorption: record without string id");
    else if (absIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else absIds.add(r.id);
    if (!LEVELS.has(r.level)) errors.push(`${tag}: bad level ${r.level}`);
    if (r.level === "national" && r.entity != null) errors.push(`${tag}: national record must not name an entity`);
    if (r.level === "county" && r.entity != null && !names.has(r.entity)) errors.push(`${tag}: unknown county ${r.entity}`);
    if (!/^\d{4}\/\d{2}$/.test(r.fiscalYear ?? "")) errors.push(`${tag}: bad fiscalYear ${r.fiscalYear}`);
    if (!PERIODS.has(r.reportingPeriod)) errors.push(`${tag}: bad reportingPeriod ${r.reportingPeriod}`);
    if (!(typeof r.approvedBudget === "number" && r.approvedBudget > 0)) errors.push(`${tag}: approvedBudget must be > 0`);
    if (!(typeof r.actualExpenditure === "number" && r.actualExpenditure >= 0)) errors.push(`${tag}: actualExpenditure must be >= 0`);
    if (!(typeof r.overallAbsorption === "number" && r.overallAbsorption >= 0 && r.overallAbsorption <= 100)) {
      errors.push(`${tag}: overallAbsorption out of range`);
    } else if (r.approvedBudget > 0) {
      const computed = (r.actualExpenditure / r.approvedBudget) * 100;
      if (Math.abs(computed - r.overallAbsorption) > 0.6) {
        errors.push(`${tag}: overall ${r.overallAbsorption}% != computed ${computed.toFixed(2)}%`);
      }
    }
    for (const k of ["recurrentAbsorption", "developmentAbsorption"]) {
      const v = r[k];
      if (v != null && !(typeof v === "number" && v >= 0 && v <= 100)) errors.push(`${tag}: ${k} out of range`);
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate ${r.sourceReportDate}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!abs._meta?.lastUpdated) warnings.push("absorption: _meta.lastUpdated missing");
  if (!Array.isArray(abs._meta?.sources) || abs._meta.sources.length < 1) errors.push("absorption: _meta.sources missing");
}

// Tender anomalies dataset: structure, enums, per-record source attribution,
// county-entity resolution, and reporting-date/last-updated formats.
const ta = load("tender-anomalies/tender-anomalies.json");
const TA_TYPES = new Set(["conflict_of_interest", "restricted_procurement_abuse", "contract_variation", "missing_documentation", "shell_related_companies", "advance_payment_incomplete_work", "tender_splitting", "failure_to_declare_interest", "other"]);
const TA_STATUS = new Set(["under_investigation", "charged", "resolved", "flagged_in_audit"]);
if (!Array.isArray(ta.records) || ta.records.length < 1) {
  errors.push("tender-anomalies: records array missing or empty");
} else {
  const taIds = new Set();
  for (const r of ta.records) {
    const tag = `tender-anomalies:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("tender-anomalies: record without string id");
    else if (taIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else taIds.add(r.id);
    if (!r.entity || typeof r.entity !== "string") errors.push(`${tag}: missing entity`);
    else {
      const m = r.entity.match(/^(?:County Government of (.+)|(.+) County)$/);
      const name = m && (m[1] ?? m[2]);
      if (name && !names.has(name)) errors.push(`${tag}: unknown county entity ${r.entity}`);
    }
    if (!TA_TYPES.has(r.anomalyType)) errors.push(`${tag}: bad anomalyType ${r.anomalyType}`);
    if (!TA_STATUS.has(r.status)) errors.push(`${tag}: bad status ${r.status}`);
    if (r.amountKes != null && !(typeof r.amountKes === "number" && r.amountKes > 0)) errors.push(`${tag}: amountKes must be null or > 0`);
    if (r.tenderReference != null && typeof r.tenderReference !== "string") errors.push(`${tag}: bad tenderReference`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.reportingDate ?? "")) errors.push(`${tag}: bad reportingDate ${r.reportingDate}`);
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!ta._meta?.lastUpdated) errors.push("tender-anomalies: _meta.lastUpdated missing");
  if (!Array.isArray(ta._meta?.sources) || ta._meta.sources.length < 1) errors.push("tender-anomalies: _meta.sources missing");
}

// Sourced CECM dataset: structure, county resolution, per-record source
// attribution, and date formats. appointment_date may be null (the cited
// extract does not state one) but must be a full date when present.
const cecm = load("cecm/cecm.json");
if (!Array.isArray(cecm.records) || cecm.records.length < 1) {
  errors.push("cecm: records array missing or empty");
} else {
  const cecmIds = new Set();
  const cecmPairs = new Set();
  for (const r of cecm.records) {
    const tag = `cecm:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("cecm: record without string id");
    else if (cecmIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else cecmIds.add(r.id);
    if (!r.county || !names.has(r.county)) errors.push(`${tag}: unknown county ${r.county}`);
    if (!r.name || typeof r.name !== "string") errors.push(`${tag}: missing name`);
    if (!r.portfolio || typeof r.portfolio !== "string") errors.push(`${tag}: missing portfolio`);
    const pair = `${r.county}|${r.name}|${r.portfolio}`;
    if (cecmPairs.has(pair)) errors.push(`${tag}: duplicate county/name/portfolio`);
    else cecmPairs.add(pair);
    if (r.appointmentDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(r.appointmentDate)) {
      errors.push(`${tag}: bad appointmentDate ${r.appointmentDate}`);
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!cecm._meta?.lastUpdated) errors.push("cecm: _meta.lastUpdated missing");
  if (!Array.isArray(cecm._meta?.sources) || cecm._meta.sources.length < 1) errors.push("cecm: _meta.sources missing");
  if (cecm._meta?.recordCount !== cecm.records.length) errors.push("cecm: _meta.recordCount mismatch");
  if (!(cecm._meta?.countiesCovered >= 1 && cecm._meta.countiesCovered <= 47)) errors.push("cecm: bad _meta.countiesCovered");
}

// every JSON file under data/ must parse
(function walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".json") || p.endsWith(".geojson")) {
      try { JSON.parse(readFileSync(p, "utf8")); } catch (err) { errors.push(`unparseable ${p}: ${err}`); }
    }
  }
})(DATA);

console.log("validation:", errors.length ? `FAILED (${errors.length})` : "OK", warnings.length ? `warnings: ${warnings.length}` : "");
for (const e of errors) console.log("ERROR:", e);
for (const w of warnings.slice(0, 10)) console.log("warn:", w);
process.exit(errors.length ? 1 : 0);
