#!/usr/bin/env node
// Build-time ingest: Controller of Budget BIRR extracts → budget absorption dataset.
//
// Reads the committed verbatim source extracts in kenya-county-data/ingestion/treasury/cob-birr-sources/
// (official CoB National + County Governments Budget Implementation Review Report figure
// sentences) plus the verified per-county CoB CG-BIRR rows already published in
// kenya-county-data/data/finance/finance.json, normalises them into ONE structured
// dataset, and writes BOTH storage layers the app already uses:
//
//   kenya-county-data/data/absorption/absorption.json   canonical storage (seeded to SQLite/PG)
//   src/data/absorption.ts                              typed module imported directly by the UI
//
// Every figure is machine-extracted from the committed source text by the regexes below;
// a pattern that does not match THROWS — nothing is invented, defaulted or silently skipped.
// Absorption rates are cross-checked against actual/approved (<= 0.6pp of the published
// rounding) before anything is written.
//
// Usage: node ingestion/treasury/fetch_cob_absorption.mjs   (npm run data:absorption)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const SOURCES_DIR = join(HERE, "cob-birr-sources");
const FINANCE_JSON = join(REPO, "kenya-county-data", "data", "finance", "finance.json");
const OUT_JSON = join(REPO, "kenya-county-data", "data", "absorption", "absorption.json");
const OUT_TS = join(REPO, "src", "data", "absorption.ts");

/** Date every record was last normalised (ingest run). */
const LAST_UPDATED = "2027-01-01";

/* ---------------- helpers ---------------- */

function toMillions(raw, unit) {
  const n = Number(String(raw).replace(/,/g, ""));
  if (!Number.isFinite(n)) throw new Error(`not a number: ${JSON.stringify(raw)}`);
  const factor = unit === "trillion" ? 1_000_000 : unit === "billion" ? 1_000 : unit === "million" ? 1 : null;
  if (factor == null) throw new Error(`unknown unit: ${unit}`);
  return Math.round(n * factor * 100) / 100; // exact at 2dp of a Ksh million; kills float noise
}

function kesToMillions(raw) {
  const n = Number(String(raw).replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0) throw new Error(`not a non-negative Ksh amount: ${JSON.stringify(raw)}`);
  return Math.round((n / 1_000_000) * 100) / 100;
}

function mustMatch(text, re, label) {
  const m = text.match(re);
  if (!m) throw new Error(`source pattern did not match [${label}]: ${re}`);
  return m;
}

function pctFrom(m, i, label) {
  const v = Number(m[i]);
  if (!Number.isFinite(v) || v < 0 || v > 100) throw new Error(`rate out of range [${label}]: ${m[i]}`);
  return v;
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/** Reads an extract file: `# key: value` header lines + verbatim body. */
function loadExtract(file) {
  const raw = readFileSync(join(SOURCES_DIR, file), "utf8");
  const headers = {};
  const bodyLines = [];
  for (const line of raw.split("\n")) {
    const h = line.match(/^# ([a-zA-Z]+): (.*)$/);
    if (h) headers[h[1]] = h[2].trim();
    else if (line.trim().length > 0) bodyLines.push(line);
  }
  for (const key of ["source", "url", "reportDate"]) {
    if (!headers[key]) throw new Error(`${file}: missing header # ${key}`);
  }
  return { headers, body: bodyLines.join("\n") };
}

/**
 * Per-record extraction specs. `extract(body)` returns the record's figures straight
 * from the committed verbatim text; `optional` lists rates the publication does not
 * state for that record (kept null — never estimated).
 */
const SPECS = [
  {
    file: "ng-birr-q1-fy2022-23.txt",
    id: "ng-q1-fy2022-23",
    level: "national",
    entity: null,
    fiscalYear: "2022/23",
    reportingPeriod: "quarter",
    extract: (b) => {
      const approved = toMillions(mustMatch(b, /comprising Kshs\.([\d.]+) trillion for the National Government/i, "ng-q1 approved")[1], "trillion");
      const a = mustMatch(b, /total expenditure by the National Government amounted to Kshs\.([\d,]+(?:\.\d+)?) billion, representing ([\d.]+) per cent of the gross estimates/i, "ng-q1 actual");
      return {
        approvedBudget: approved,
        actualExpenditure: toMillions(a[1], "billion"),
        quotedOverall: pctFrom(a, 2, "ng-q1 overall"),
        developmentAbsorption: pctFrom(mustMatch(b, /development and recurrent expenditure of Kshs\.[\d.]+ billion \(absorption rate of ([\d.]+) per cent\)/i, "ng-q1 dev"), 1, "ng-q1 dev"),
        recurrentAbsorption: pctFrom(mustMatch(b, /and Kshs\.[\d.]+ \(([\d.]+) per cent\), respectively/i, "ng-q1 rec"), 1, "ng-q1 rec"),
      };
    },
  },
  {
    file: "ng-birr-h1-fy2022-23.txt",
    id: "ng-h1-fy2022-23",
    level: "national",
    entity: null,
    fiscalYear: "2022/23",
    reportingPeriod: "half-year",
    extract: (b) => {
      const approved = toMillions(mustMatch(b, /comprising Kshs\.([\d.]+) trillion for the National Government/i, "ng-h1 approved")[1], "trillion");
      const a = mustMatch(b, /total expenditure by the National Government amounted to Kshs\.([\d,]+) billion, representing ([\d.]+) per cent of the gross estimates/i, "ng-h1 actual");
      return {
        approvedBudget: approved,
        actualExpenditure: toMillions(a[1], "billion"),
        quotedOverall: pctFrom(a, 2, "ng-h1 overall"),
        developmentAbsorption: pctFrom(mustMatch(b, /development and recurrent expenditures of Kshs\.[\d.]+ billion \(absorption rate of ([\d.]+) per cent\)/i, "ng-h1 dev"), 1, "ng-h1 dev"),
        recurrentAbsorption: pctFrom(mustMatch(b, /and Kshs\.[\d.]+ trillion \(([\d.]+) per cent\), respectively/i, "ng-h1 rec"), 1, "ng-h1 rec"),
      };
    },
  },
  {
    file: "ng-birr-fy2023-24.txt",
    id: "ng-fy2023-24-annual",
    level: "national",
    entity: null,
    fiscalYear: "2023/24",
    reportingPeriod: "annual",
    extract: (b) => {
      const approved = toMillions(mustMatch(b, /revised gross estimates of Kshs\.([\d.]+) trillion/i, "ng-fy2324 approved")[1], "trillion");
      const a = mustMatch(b, /spent Kshs\.([\d.]+) trillion, representing ([\d.]+) per cent of the National Government's revised gross estimates/i, "ng-fy2324 actual");
      return {
        approvedBudget: approved,
        actualExpenditure: toMillions(a[1], "trillion"),
        quotedOverall: pctFrom(a, 2, "ng-fy2324 overall"),
        developmentAbsorption: pctFrom(mustMatch(b, /Ministerial development expenditure was Kshs\.[\d.]+ billion \(absorption rate of ([\d.]+) per cent\)/i, "ng-fy2324 dev"), 1, "ng-fy2324 dev"),
        recurrentAbsorption: pctFrom(mustMatch(b, /Recurrent ministerial expenditure was Kshs\.[\d.]+ trillion \(an absorption rate of ([\d.]+) per cent\)/i, "ng-fy2324 rec"), 1, "ng-fy2324 rec"),
      };
    },
  },
  {
    file: "ng-birr-fy2023-24.txt",
    id: "ng-fy2022-23-annual",
    level: "national",
    entity: null,
    fiscalYear: "2022/23",
    reportingPeriod: "annual",
    extract: (b) => {
      const approved = toMillions(mustMatch(b, /significant increase from the Kshs\.([\d.]+) trillion budgeted for FY 2022\/23/i, "ng-fy2223 approved")[1], "trillion");
      const a = mustMatch(b, /compared to Kshs\.([\d.]+) trillion \(([\d.]+) per cent\) recorded in FY 2022\/23/i, "ng-fy2223 actual");
      return {
        approvedBudget: approved,
        actualExpenditure: toMillions(a[1], "trillion"),
        quotedOverall: pctFrom(a, 2, "ng-fy2223 overall"),
        developmentAbsorption: pctFrom(mustMatch(b, /compared to Kshs\.[\d.]+ billion \(([\d.]+) per cent\) in the prior year/i, "ng-fy2223 dev"), 1, "ng-fy2223 dev"),
        recurrentAbsorption: pctFrom(mustMatch(b, /compared to Kshs\.[\d.]+ trillion \(([\d.]+) per cent\) incurred in FY 2022\/23/i, "ng-fy2223 rec"), 1, "ng-fy2223 rec"),
      };
    },
  },
  {
    file: "ng-birr-fy2024-25.txt",
    id: "ng-fy2024-25-annual",
    level: "national",
    entity: null,
    fiscalYear: "2024/25",
    reportingPeriod: "annual",
    optional: ["developmentAbsorption"],
    extract: (b) => ({
      approvedBudget: toMillions(mustMatch(b, /settling at KSh ?([\d.]+) trillion in Supplementary Budget III/i, "ng-fy2425 approved")[1], "trillion"),
      actualExpenditure: toMillions(mustMatch(b, /total expenditure for FY 2024\/25 amounted to KSh ?([\d.]+) trillion/i, "ng-fy2425 actual")[1], "trillion"),
      quotedOverall: null, // not stated in the accessible extract — computed from approved/actual
      developmentAbsorption: null,
      recurrentAbsorption: pctFrom(mustMatch(b, /equivalent to ([\d]+)% of the revised estimates/i, "ng-fy2425 rec"), 1, "ng-fy2425 rec"),
    }),
  },
  {
    file: "treasury-bps-county-fy2024-25.txt",
    id: "county-fy2024-25-annual",
    level: "county",
    entity: null,
    fiscalYear: "2024/25",
    reportingPeriod: "annual",
    extract: (b) => {
      const total = mustMatch(b, /Total Expenditures\\s*\\|\\s*([\\d,]+)\\s*\\|\\s*([\\d,]+)\\s*\\|\\s*([\\d.]+)/i, "county-fy2425 total");
      const development = mustMatch(b, /Total Development Expenditures\\s*\\|\\s*([\\d,]+)\\s*\\|\\s*([\\d,]+)\\s*\\|\\s*([\\d.]+)/i, "county-fy2425 development");
      const recurrent = mustMatch(b, /Total Recurrent Expenditures\\s*\\|\\s*([\\d,]+)\\s*\\|\\s*([\\d,]+)\\s*\\|\\s*([\\d.]+)/i, "county-fy2425 recurrent");
      const approvedBudget = kesToMillions(total[1]);
      const actualExpenditure = kesToMillions(total[2]);
      const split = kesToMillions(development[2]) + kesToMillions(recurrent[2]);
      if (Math.abs(split - actualExpenditure) > 0.05) throw new Error(`county-fy2425 component split ${split} != total ${actualExpenditure}`);
      return {
        approvedBudget,
        actualExpenditure,
        quotedOverall: pctFrom(total, 3, "county-fy2425 overall"),
        developmentAbsorption: pctFrom(development, 3, "county-fy2425 development"),
        recurrentAbsorption: pctFrom(recurrent, 3, "county-fy2425 recurrent"),
      };
    },
  },
  {
    file: "cg-birr-h1-fy2024-25.txt",
    id: "county-h1-fy2024-25",
    level: "county",
    entity: null,
    fiscalYear: "2024/25",
    reportingPeriod: "half-year",
    extract: (b) => {
      const approved = toMillions(mustMatch(b, /budgets approved by the County Assemblies amounted to Kshs\.([\d,.]+) billion/i, "cg-h1 approved")[1], "billion");
      const a = mustMatch(b, /in the first half of FY 2024\/25 was Kshs\.([\d,.]+) billion, representing an overall absorption rate of ([\d.]+) per cent/i, "cg-h1 actual");
      const devApproved = toMillions(mustMatch(b, /comprising Kshs\.([\d,.]+) billion \(36 per cent\)/i, "cg-h1 dev approved")[1], "billion");
      const recApproved = toMillions(mustMatch(b, /and Kshs\.([\d,.]+) billion \(64 per cent\) to recurrent/i, "cg-h1 rec approved")[1], "billion");
      // The report's own rounded components can drift a few million from its stated
      // total (211.53 + 376.86 = 588.39 vs "588.38 billion") — allow published
      // rounding only, anything larger means a pattern captured the wrong figure.
      if (Math.abs(devApproved + recApproved - approved) > Math.max(10, approved * 0.0005)) {
        throw new Error(`cg-h1 split ${devApproved}+${recApproved} != approved ${approved}`);
      }
      return {
        approvedBudget: approved,
        actualExpenditure: toMillions(a[1], "billion"),
        quotedOverall: pctFrom(a, 2, "cg-h1 overall"),
        developmentAbsorption: pctFrom(mustMatch(b, /absorption rate of ([\d.]+) per cent of their aggregate annual development budget/i, "cg-h1 dev"), 1, "cg-h1 dev"),
        recurrentAbsorption: pctFrom(mustMatch(b, /Recurrent expenditure was Kshs\.[\d,.]+ billion, representing ([\d.]+) per cent of the annual recurrent budget/i, "cg-h1 rec"), 1, "cg-h1 rec"),
      };
    },
  },

];

/** Per-fiscal-year source pointers for the per-county rows taken from finance.json. */
const COUNTY_SOURCE_META = {
  "2023/24": {
    sourceUrl: "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2023-24/",
    sourceReportDate: "2024-09-12", // cob.go.ke download-page Create Date (12 September 2024)
  },
  "2022/23": {
    sourceUrl: "https://libraryir.parliament.go.ke/items/e32e1bc2-b0b4-4af1-9d21-b27ab6fc5e34",
    sourceReportDate: "2024-04-23", // Parliamentary Library record: file deposited 23 April 2024
  },
  "2021/22": {
    sourceUrl: "https://cob.go.ke/wp-content/uploads/2022/09/Counties-Sep-2022-web.pdf",
    sourceReportDate: "2022-09", // official cob.go.ke upload path (September 2022)
  },
};

/* ---------------- build records ---------------- */

const records = [];
const extractCache = new Map();

for (const spec of SPECS) {
  if (!extractCache.has(spec.file)) extractCache.set(spec.file, loadExtract(spec.file));
  const { headers, body } = extractCache.get(spec.file);
  const fig = spec.extract(body);

  if (!(fig.approvedBudget > 0)) throw new Error(`${spec.id}: approved budget must be > 0`);
  if (!(fig.actualExpenditure >= 0)) throw new Error(`${spec.id}: actual expenditure must be >= 0`);
  const computed = Math.round((fig.actualExpenditure / fig.approvedBudget) * 1000) / 10;
  let overall = computed;
  if (fig.quotedOverall != null) {
    if (Math.abs(computed - fig.quotedOverall) > 0.6) {
      throw new Error(`${spec.id}: published overall ${fig.quotedOverall}% != computed ${computed}%`);
    }
    overall = fig.quotedOverall;
  }
  for (const key of ["developmentAbsorption", "recurrentAbsorption"]) {
    const v = fig[key];
    if (v == null) {
      if (!(spec.optional ?? []).includes(key)) throw new Error(`${spec.id}: missing required rate ${key}`);
    } else if (v < 0 || v > 100) {
      throw new Error(`${spec.id}: ${key} out of range: ${v}`);
    }
  }

  records.push({
    id: spec.id,
    level: spec.level,
    entity: spec.entity,
    fiscalYear: spec.fiscalYear,
    reportingPeriod: spec.reportingPeriod,
    approvedBudget: fig.approvedBudget,
    actualExpenditure: fig.actualExpenditure,
    overallAbsorption: overall,
    recurrentAbsorption: fig.recurrentAbsorption ?? null,
    developmentAbsorption: fig.developmentAbsorption ?? null,
    source: headers.source,
    sourceUrl: headers.url,
    sourceReportDate: headers.reportDate,
    lastUpdated: LAST_UPDATED,
  });
}

// Per-county annual rows: verified CoB CG-BIRR extracts already published in finance.json.
const finance = JSON.parse(readFileSync(FINANCE_JSON, "utf8"));
for (const r of finance.counties) {
  const meta = COUNTY_SOURCE_META[r.fiscalYear];
  if (!meta) throw new Error(`finance.json county row ${r.countyName} FY ${r.fiscalYear}: no source metadata registered`);
  if (!(r.approvedBudget > 0) || r.actualExpenditure == null) {
    throw new Error(`finance.json county row ${r.countyName} FY ${r.fiscalYear}: missing amounts`);
  }
  if (r.overallAbsorption == null) {
    throw new Error(`finance.json county row ${r.countyName} FY ${r.fiscalYear}: missing overall absorption`);
  }
  const computed = Math.round((r.actualExpenditure / r.approvedBudget) * 1000) / 10;
  if (Math.abs(computed - r.overallAbsorption) > 0.6) {
    throw new Error(`finance.json county row ${r.countyName} FY ${r.fiscalYear}: overall ${r.overallAbsorption}% != computed ${computed}%`);
  }
  if (!r.source) {
    throw new Error(`finance.json county row ${r.countyName} FY ${r.fiscalYear}: missing source`);
  }
  if (!/^CoB Annual CG-BIRR FY \d{4}\/\d{2}$/.test(r.source)) {
    // Kwale FY 2023/24 is sourced from the county's own C-BROP (registered in
    // finance.ts), not from a CoB CG-BIRR publication — it is not part of this
    // CoB-only dataset. Any other unexpected source still fails hard.
    if (r.countyName === "Kwale" && r.fiscalYear === "2023/24" && r.source.includes("C-BROP")) continue;
    throw new Error(`finance.json county row ${r.countyName} FY ${r.fiscalYear}: unexpected source ${JSON.stringify(r.source)}`);
  }
  records.push({
    id: `county-${slugify(r.countyName)}-fy${r.fiscalYear.replace("/", "-")}`,
    level: "county",
    entity: r.countyName,
    fiscalYear: r.fiscalYear,
    reportingPeriod: "annual",
    approvedBudget: r.approvedBudget,
    actualExpenditure: r.actualExpenditure,
    overallAbsorption: r.overallAbsorption,
    recurrentAbsorption: r.recurrentAbsorption ?? null,
    developmentAbsorption: r.developmentAbsorption ?? null,
    source: r.source,
    sourceUrl: meta.sourceUrl,
    sourceReportDate: meta.sourceReportDate,
    lastUpdated: LAST_UPDATED,
  });
}

// Global invariants before anything is written.
const ids = new Set();
const LEVELS = new Set(["national", "county"]);
const PERIODS = new Set(["quarter", "half-year", "annual"]);
for (const r of records) {
  if (ids.has(r.id)) throw new Error(`duplicate id: ${r.id}`);
  ids.add(r.id);
  if (!LEVELS.has(r.level)) throw new Error(`${r.id}: bad level ${r.level}`);
  if (!PERIODS.has(r.reportingPeriod)) throw new Error(`${r.id}: bad reportingPeriod ${r.reportingPeriod}`);
  if (!/^\d{4}\/\d{2}$/.test(r.fiscalYear)) throw new Error(`${r.id}: bad fiscalYear ${r.fiscalYear}`);
  if (r.level === "national" && r.entity != null) throw new Error(`${r.id}: national record must not name an entity`);
  if (r.level === "county" && r.entity != null && !finance.counties.some((c) => c.countyName === r.entity)) {
    throw new Error(`${r.id}: unknown county entity ${r.entity}`);
  }
  if (!/^https:\/\//.test(r.sourceUrl)) throw new Error(`${r.id}: sourceUrl must be https`);
  if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate)) throw new Error(`${r.id}: bad sourceReportDate ${r.sourceReportDate}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated)) throw new Error(`${r.id}: bad lastUpdated ${r.lastUpdated}`);
  if (!r.source) throw new Error(`${r.id}: missing source`);
}

// Deterministic order: fiscal year desc, national before county, aggregates before named entities, then id.
records.sort((a, b) => {
  if (a.fiscalYear !== b.fiscalYear) return a.fiscalYear < b.fiscalYear ? 1 : -1;
  if (a.level !== b.level) return a.level === "national" ? -1 : 1;
  if ((a.entity ?? "") !== (b.entity ?? "")) return (a.entity ?? "") < (b.entity ?? "") ? -1 : 1;
  return a.id < b.id ? -1 : 1;
});

/* ---------------- outputs ---------------- */

const SOURCES = [
  { title: "National Government BIRR First Quarter FY 2022/23 (November 2022)", url: "https://nairobiassembly.go.ke/ncca/wp-content/uploads/paperlaid/2023/THE-REPORT-OF-THE-CONTROLLER-OF-BUDGET-ON-NATIONAL-GOVERNMENT-BUDGET-IMPLEMENTATION-REVIEW-FOR-THE-FIRST-THREE-MONTHS-OF-FY-20222023..pdf", published: "2022-11" },
  { title: "National Government BIRR First Half FY 2022/23 (February 2023)", url: "https://www.cabri-sbo.org/uploads/bia/Kenya_2022_Execution_External_InYearReport_OfficeOfTheControllerOfBudget_EACCOMESAIGAD_English_2ff60a.pdf", published: "2023-02" },
  { title: "National Government BIRR FY 2023/24 (August 2024) — includes FY 2022/23 comparatives", url: "https://africacheck.org/sites/default/files/media/documents/2024-12/Kenya%20-Controller%20of%20Budget%20-National%20Government-%202023-24%20annual%20report.pdf", published: "2024-08" },
  { title: "National Government BIRR FY 2024/25 (released September 2025)", url: "https://cob.go.ke/reports/national-government-budget-implementation-review-reports/", published: "2025-09" },
  { title: "County Governments BIRR First Half FY 2024/25 (February 2025)", url: "https://kiambu.go.ke/wp-content/uploads/2025/03/CBIRR-2024-25-24.02.2025-DR-25225-b-17-1.pdf", published: "2025-02" },
  { title: "National Treasury 2026 Budget Policy Statement, Table 4.1 — FY 2024/25 county aggregate (source data: CoB)", url: "https://parliament.go.ke/sites/default/files/2026-02/The%202026%20Budget%20Policy%20Statement_0.pdf#page=79", published: "2026-02" },
  { title: "County Governments BIRR FY 2024/25 (August 2025) — official CoB download page", url: "https://cob.go.ke/download/county-governments-budget-implementation-review-report-fy-2024-25/", published: "2025-08" },
  { title: "County Governments BIRR FY 2023/24 (September 2024) — per-county extracts", url: "https://cob.go.ke/download/county-governments-budget-implementation-review-report-for-the-financial-year-2023-24/", published: "2024-09-12" },
  { title: "County Governments BIRR FY 2022/23 — per-county extracts (Parliamentary Library record)", url: "https://libraryir.parliament.go.ke/items/e32e1bc2-b0b4-4af1-9d21-b27ab6fc5e34", published: "2024-04-23" },
  { title: "County Governments BIRR FY 2021/22 — per-county extracts", url: "https://cob.go.ke/wp-content/uploads/2022/09/Counties-Sep-2022-web.pdf", published: "2022-09" },
];

const meta = {
  domain: "absorption",
  title: "National and county budget absorption — CoB data and official Treasury publications",
  generatedAt: `${LAST_UPDATED}T00:00:00.000Z`,
  lastUpdated: LAST_UPDATED,
  unit: "Ksh millions",
  rateUnit: "percent",
  generatedBy: "kenya-county-data/ingestion/treasury/fetch_cob_absorption.mjs",
  command: "npm run data:absorption",
  source: "Controller of Budget (Kenya) BIRR data, including official National Treasury publication relays",
  sourceReportDateNote:
    "Official record date of the cited source: report cover month (YYYY-MM), official upload date, or parliamentary repository deposit date (YYYY-MM-DD).",
  recordCount: records.length,
  sources: SOURCES,
  notes:
    "Ingested at build time from committed extracts and sourced per-county rows in data/finance/finance.json. The FY2024/25 all-county annual aggregate is included from National Treasury 2026 Budget Policy Statement Table 4.1, which attributes the figures to the Controller of Budget; the original CoB annual county report PDF is not bundled. No per-county FY2024/25 annual rates are inferred from the aggregate. No client-side fetches against government domains. Periods or figures not verified from the relevant report version are absent or null — never estimated.",
};

const dataset = { _meta: meta, records };

mkdirSync(dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify(dataset, null, 2) + "\n");

const ts = `// AUTO-GENERATED by kenya-county-data/ingestion/treasury/fetch_cob_absorption.mjs — do not edit by hand.
// Source: Office of the Controller of Budget (Kenya) — National & County Governments
// Budget Implementation Review Reports (BIRR). Regenerate: npm run data:absorption

export type AbsorptionLevel = "national" | "county";
export type ReportingPeriod = "quarter" | "half-year" | "annual";

export interface BudgetAbsorptionRecord {
  /** Stable slug: "ng-<period>-fy<year>" or "county-<slug>-fy<year>". */
  id: string;
  level: AbsorptionLevel;
  /** County name for per-county rows; null for national / all-counties aggregates. */
  entity: string | null;
  fiscalYear: string;
  reportingPeriod: ReportingPeriod;
  /** Approved budget in Kshs millions. */
  approvedBudget: number;
  /** Actual expenditure in Kshs millions. */
  actualExpenditure: number;
  /** Published (or, where unstated, computed) overall absorption, 0–100. */
  overallAbsorption: number;
  /** Published recurrent absorption, 0–100; null when the source does not state it. */
  recurrentAbsorption: number | null;
  /** Published development absorption, 0–100; null when the source does not state it. */
  developmentAbsorption: number | null;
  source: string;
  sourceUrl: string;
  /** Official record date of the source: cover month, upload date, or repository deposit date. */
  sourceReportDate: string;
  /** Date this record was last normalised into the dataset. */
  lastUpdated: string;
}

export interface BudgetAbsorptionSource {
  title: string;
  url: string;
  published: string;
}

export interface BudgetAbsorptionMeta {
  domain: string;
  title: string;
  generatedAt: string;
  lastUpdated: string;
  unit: string;
  rateUnit: string;
  generatedBy: string;
  command: string;
  source: string;
  sourceReportDateNote: string;
  recordCount: number;
  sources: BudgetAbsorptionSource[];
  notes: string;
}

export const BUDGET_ABSORPTION_META: BudgetAbsorptionMeta = ${JSON.stringify(meta, null, 2)};

export const BUDGET_ABSORPTION: BudgetAbsorptionRecord[] = ${JSON.stringify(records, null, 2)};

/** Distinct fiscal years in the dataset, newest first. */
export const ABSORPTION_FISCAL_YEARS: string[] = ${JSON.stringify([...new Set(records.map((r) => r.fiscalYear))].sort().reverse(), null, 2)};
`;
writeFileSync(OUT_TS, ts);

console.log(`wrote kenya-county-data/data/absorption/absorption.json (${records.length} records)`);
console.log(`wrote src/data/absorption.ts`);
const byLevel = records.reduce((acc, r) => ((acc[r.level] = (acc[r.level] ?? 0) + 1), acc), {});
console.log("levels:", JSON.stringify(byLevel));
