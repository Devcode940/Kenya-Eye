#!/usr/bin/env node
// ingestion/pending-bills/fetch_pending_bills.mjs — pending bills dataset.
//
// Assembles per-county published pending bills from the repo's finance dataset, the
// national and county aggregates from the Controller of Budget report extracts, the
// Q1 FY2024/25 stock, and the Auditor-General outstanding-bills statement. Fails hard on
// any figure that does not match the published text, cross-checks every published total
// against its components, and writes kenya-county-data/data/pending-bills/pending-bills.json
// + src/data/pending-bills.ts.
//
// Provenance: nothing is estimated. Records are as published and must not be summed
// across sources (CoB pending bills and OAG outstanding bills are different measures);
// every record carries source and sourceUrl; sourceReportDate is null when not recorded, and lastUpdated is a dataset timestamp.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const SOURCES = join(HERE, "sources");
const OAG_SOURCES = join(HERE, "..", "audit", "sources");
const FINANCE_JSON = join(REPO, "kenya-county-data", "data", "finance", "finance.json");
const FINANCE_TS = join(REPO, "src", "data", "finance.ts");
const OUT_JSON = join(REPO, "kenya-county-data", "data", "pending-bills", "pending-bills.json");
const OUT_TS = join(REPO, "src", "data", "pending-bills.ts");

const LAST_UPDATED = "2026-12-31";
const GENERATED_AT = "2026-11-06T00:00:00.000Z";
const COB_REPORTS_URL = "https://cob.go.ke/reports/";

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};
const mustMatch = (re, text, what) => {
  const m = text.match(re);
  if (!m) fail(`no match for ${what}`);
  return m;
};
const mustNumber = (v, what) => {
  const n = Number(String(v).replaceAll(",", "").trim());
  if (!Number.isFinite(n)) fail(`bad number for ${what}: ${v}`);
  return n;
};
const billionsToMillions = (v, what) => Math.round(mustNumber(v, what) * 1000);
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const fySlug = (fy) => fy.replace("/", "-");
const asOfForFy = (fy) => {
  const m = /^(\d{4})\/(\d{2})$/.exec(fy ?? "");
  if (!m) fail(`bad fiscalYear ${fy}`);
  return `${Number(m[1]) + 1}-06-30`;
};

function loadExtract(path, name) {
  if (!existsSync(path)) fail(`missing extract ${path}`);
  const text = readFileSync(path, "utf8");
  const headers = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^# (\w+): (.*)$/);
    if (m) headers[m[1]] = m[2];
  }
  for (const key of ["source", "url", "reportDate"]) {
    if (!headers[key]) fail(`${name}: missing '# ${key}:' header`);
  }
  return { text, headers };
}

const finance = JSON.parse(readFileSync(FINANCE_JSON, "utf8"));
if (!Array.isArray(finance.counties)) fail("finance.json missing counties array");
const financeTs = readFileSync(FINANCE_TS, "utf8");

const nationalExtract = loadExtract(join(SOURCES, "cob-national-pending-2023-24.txt"), "cob-national");
const countyExtract = loadExtract(join(SOURCES, "cob-county-pending-2023-24.txt"), "cob-county");
const q1Extract = loadExtract(join(SOURCES, "cob-pending-2024-q1.txt"), "cob-q1");
const oagExtract = loadExtract(join(OAG_SOURCES, "oag-national-popular-2023-24.txt"), "oag-outstanding");

const records = [];
const seenIds = new Set();
const record = (r) => {
  if (seenIds.has(r.id)) fail(`duplicate id ${r.id}`);
  seenIds.add(r.id);
  if (!["national", "county"].includes(r.level)) fail(`${r.id}: bad level ${r.level}`);
  if (!(r.amountM > 0)) fail(`${r.id}: amount must be positive`);
  for (const [k, v] of Object.entries(r)) {
    if (k.endsWith("M") && k !== "amountM" && v != null && !(v > 0)) fail(`${r.id}: bad component ${k}=${v}`);
  }
  if (!/^\d{4}\/\d{2}$/.test(r.fiscalYear)) fail(`${r.id}: bad fiscalYear ${r.fiscalYear}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.asOf)) fail(`${r.id}: bad asOf ${r.asOf}`);
  if (!r.source || !r.sourceUrl || !r.lastUpdated) fail(`${r.id}: missing provenance`);
  if (r.sourceReportDate != null && !/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate)) fail(`${r.id}: invalid source report date`);
  if (r.sourceReportDate == null && r.sourceDateStatus !== "not-recorded") fail(`${r.id}: missing source date status`);
  records.push(r);
};

const base = (id, level, entity, fiscalYear, asOf, amountM, source, sourceUrl, sourceReportDate, extra = {}) => ({
  id,
  level,
  entity,
  fiscalYear,
  asOf,
  amountM,
  stateCorporationsM: null,
  mdasM: null,
  executiveM: null,
  assemblyM: null,
  donorFundedM: null,
  source,
  sourceUrl,
  sourceReportDate,
  sourceDateStatus: sourceReportDate ? "verified" : "not-recorded",
  lastUpdated: LAST_UPDATED,
  ...extra,
});

// ---------------------------------------------------------------------------
// 1. Per-county published pending bills — repo finance dataset.
// ---------------------------------------------------------------------------
let countyRows = 0;
for (const row of finance.counties) {
  if (row.pendingBills == null || !row.countyName || !row.fiscalYear) continue;
  record(
    base(
      `pb-county-${slug(row.countyName)}-fy${fySlug(row.fiscalYear)}`,
      "county",
      row.countyName,
      row.fiscalYear,
      asOfForFy(row.fiscalYear),
      row.pendingBills,
      row.source,
      COB_REPORTS_URL,
      null,
    ),
  );
  countyRows += 1;
}
if (countyRows < 30) fail(`expected at least30 county pending-bills rows, got ${countyRows}`);

// ---------------------------------------------------------------------------
// 2. County trade payables aggregate (FY 2024/25) — held in src/data/finance.ts.
// ---------------------------------------------------------------------------
const payMatch = mustMatch(
  /totalTradePayables: ([\d_]+),[^\n]*\n\s*nairobiShare: ([\d_]+),[^\n]*\n\s*source: "([^"]+)"/,
  financeTs,
  "COUNTY_PENDING_TOTALS",
);
const paySource = payMatch[3];
record(
  base(
    "pb-county-total-trade-payables-fy2024-25",
    "county",
    null,
    "2024/25",
    "2025-06-30",
    mustNumber(payMatch[1].replaceAll("_", ""), "total trade payables"),
    paySource,
    COB_REPORTS_URL,
    null,
  ),
);
record(
  base(
    "pb-county-nairobi-trade-payables-fy2024-25",
    "county",
    "Nairobi City",
    "2024/25",
    "2025-06-30",
    mustNumber(payMatch[2].replaceAll("_", ""), "nairobi trade payables"),
    paySource,
    COB_REPORTS_URL,
    null,
  ),
);

// ---------------------------------------------------------------------------
// 3. National pending bills — Controller of Budget via Capital FM (FY 2023/24, FY 2022/23).
// ---------------------------------------------------------------------------
const n24 = mustMatch(
  /pending bills dropped by Sh([\d.]+) billion to Sh([\d.]+) billion in the full year ending June 30, 2024/,
  nationalExtract.text,
  "national FY2023/24 total",
);
const n23Total = mustMatch(/stood at Sh([\d.]+) billion as of June 30, 2023/, nationalExtract.text, "national FY2022/23 total");
const n24Split = mustMatch(
  /owe suppliers Sh([\d.]+) billion, followed by ministries, departments, and agencies \(Sh([\d.]+) billion\)/,
  nationalExtract.text,
  "national FY2023/24 split",
);
const n23Split = mustMatch(
  /corporations were owed Sh([\d.]+) billion by suppliers and contractors, whereas MDAs owed Sh([\d.]+) billion/,
  nationalExtract.text,
  "national FY2022/23 split",
);
const drop = mustNumber(n24[1], "published drop");
const nat24Total = billionsToMillions(n24[2], "national FY2023/24 total");
const nat24SC = billionsToMillions(n24Split[1], "national FY2023/24 state corporations");
const nat24MDA = billionsToMillions(n24Split[2], "national FY2023/24 MDAs");
const nat23Total = billionsToMillions(n23Total[1], "national FY2022/23 total");
const nat23SC = billionsToMillions(n23Split[1], "national FY2022/23 state corporations");
const nat23MDA = billionsToMillions(n23Split[2], "national FY2022/23 MDAs");
// Cross-checks: components sum to the published total (0.1 Ksh bn rounding); the
// published year-on-year drop matches the difference between the published totals.
if (Math.abs(nat24SC + nat24MDA - nat24Total) > 100) fail("national FY2023/24 components do not sum to total");
if (Math.abs(nat23SC + nat23MDA - nat23Total) > 100) fail("national FY2022/23 components do not sum to total");
if (Math.abs((nat23Total - nat24Total) / 1000 - drop) > 0.1) fail(`published drop ${drop} != totals difference`);
record(
  base(
    "pb-national-fy2023-24",
    "national",
    null,
    "2023/24",
    "2024-06-30",
    nat24Total,
    nationalExtract.headers.source,
    nationalExtract.headers.url,
    nationalExtract.headers.reportDate,
    { stateCorporationsM: nat24SC, mdasM: nat24MDA },
  ),
);
record(
  base(
    "pb-national-fy2022-23",
    "national",
    null,
    "2022/23",
    "2023-06-30",
    nat23Total,
    nationalExtract.headers.source,
    nationalExtract.headers.url,
    nationalExtract.headers.reportDate,
    { stateCorporationsM: nat23SC, mdasM: nat23MDA },
  ),
);

// ---------------------------------------------------------------------------
// 4. County pending bills — Controller of Budget via Metropol Digital.
// ---------------------------------------------------------------------------
const c23 = mustMatch(
  /pending bills raising from KSh\. ([\d.]+) billion in 2022\/23 financial year to over Ksh\.([\d.]+) billion for the financial year 2023\/24/,
  countyExtract.text,
  "county totals",
);
const c24Split = mustMatch(
  /county executives arm lead with bills worth Ksh\.([\d.]+) billion not paid while the county assemblies owe Ksh\.([\d.]+) billion/,
  countyExtract.text,
  "county FY2023/24 split",
);
const county23Total = billionsToMillions(c23[1], "county FY2022/23 total");
const county24Total = billionsToMillions(c23[2], "county FY2023/24 total");
const county24Exec = billionsToMillions(c24Split[1], "county executives");
const county24Asm = billionsToMillions(c24Split[2], "county assemblies");
// The published total (181.9) and its published components (179.9 + 2.11) differ by
// source rounding — recorded as published, never reconciled; tolerance 0.2 Ksh bn.
if (Math.abs(county24Exec + county24Asm - county24Total) > 200) fail("county components do not match published total");
record(
  base(
    "pb-county-aggregate-fy2023-24",
    "county",
    null,
    "2023/24",
    "2024-06-30",
    county24Total,
    countyExtract.headers.source,
    countyExtract.headers.url,
    countyExtract.headers.reportDate,
    { executiveM: county24Exec, assemblyM: county24Asm },
  ),
);
record(
  base(
    "pb-county-aggregate-fy2022-23",
    "county",
    null,
    "2022/23",
    "2023-06-30",
    county23Total,
    countyExtract.headers.source,
    countyExtract.headers.url,
    countyExtract.headers.reportDate,
  ),
);

// ---------------------------------------------------------------------------
// 5. Stock at 30 September 2024 (Q1 FY 2024/25) — Controller of Budget via Bajeti Hub.
// ---------------------------------------------------------------------------
const q1 = mustMatch(
  /stock of pending bills at the National and County governments as of 30th September 2024 amounted to Kshs\.([\d.]+) billion and Kshs\.([\d.]+) billion/,
  q1Extract.text,
  "Q1 FY2024/25 stock",
);
record(
  base(
    "pb-national-q1-fy2024-25",
    "national",
    null,
    "2024/25",
    "2024-09-30",
    billionsToMillions(q1[1], "national Q1 stock"),
    q1Extract.headers.source,
    q1Extract.headers.url,
    q1Extract.headers.reportDate,
  ),
);
record(
  base(
    "pb-county-aggregate-q1-fy2024-25",
    "county",
    null,
    "2024/25",
    "2024-09-30",
    billionsToMillions(q1[2], "county Q1 stock"),
    q1Extract.headers.source,
    q1Extract.headers.url,
    q1Extract.headers.reportDate,
  ),
);

// ---------------------------------------------------------------------------
// 6. Auditor-General outstanding bills (different measure from CoB pending bills) —
//    OAG Popular Report FY 2023/24 via The Star.
// ---------------------------------------------------------------------------
const oag = mustMatch(
  /outstanding bills amounting to Sh([\d.]+) billion made up of Sh([\d.]+) billion and Sh([\d.]+) billion for MDAs and donor-funded projects/,
  oagExtract.text,
  "OAG outstanding bills",
);
const oagTotal = billionsToMillions(oag[1], "OAG outstanding total");
const oagMDA = billionsToMillions(oag[2], "OAG outstanding MDAs");
const oagDonor = billionsToMillions(oag[3], "OAG outstanding donor-funded");
if (Math.abs(oagMDA + oagDonor - oagTotal) > 100) fail("OAG outstanding components do not sum to total");
record(
  base(
    "pb-national-oag-outstanding-fy2023-24",
    "national",
    null,
    "2023/24",
    "2024-06-30",
    oagTotal,
    oagExtract.headers.source,
    oagExtract.headers.url,
    oagExtract.headers.reportDate,
    { mdasM: oagMDA, donorFundedM: oagDonor },
  ),
);
const modDef = mustMatch(
  /Ministry of Defence had the highest outstanding payments of Sh([\d.]+) billion/,
  oagExtract.text,
  "Ministry of Defence outstanding",
);
record(
  base(
    "pb-national-mod-defence-fy2023-24",
    "national",
    "Ministry of Defence",
    "2023/24",
    "2024-06-30",
    billionsToMillions(modDef[1], "Ministry of Defence"),
    oagExtract.headers.source,
    oagExtract.headers.url,
    oagExtract.headers.reportDate,
  ),
);
const kenha = mustMatch(
  /Kenya National Highways Authority had the highest outstanding payments of Sh([\d.]+) billion/,
  oagExtract.text,
  "KeNHA outstanding",
);
const kenhaAmount = billionsToMillions(kenha[1], "KeNHA");
record(
  base(
    "pb-national-kenha-fy2023-24",
    "national",
    "Kenya National Highways Authority",
    "2023/24",
    "2024-06-30",
    kenhaAmount,
    oagExtract.headers.source,
    oagExtract.headers.url,
    oagExtract.headers.reportDate,
    { donorFundedM: kenhaAmount },
  ),
);

// ---------------------------------------------------------------------------
// 7. Meta + writes.
// ---------------------------------------------------------------------------
const meta = {
  domain: "pending-bills",
  title: "Pending bills and outstanding payables — Controller of Budget and Auditor-General",
  generatedAt: GENERATED_AT,
  lastUpdated: LAST_UPDATED,
  unit: "Ksh millions",
  generatedBy: "kenya-county-data/ingestion/pending-bills/fetch_pending_bills.mjs",
  command: "npm run data:pending-bills",
  source: nationalExtract.headers.source,
  sourceUrl: nationalExtract.headers.url,
  reportDate: nationalExtract.headers.reportDate,
  sources: [
    {
      publisher: "Controller of Budget (Kenya), as reported by Capital FM",
      title: "National pending bills FY 2023/24 and FY 2022/23",
      url: nationalExtract.headers.url,
      reportDate: nationalExtract.headers.reportDate,
      retrieval: "ingestion/pending-bills/sources/cob-national-pending-2023-24.txt (verbatim extract)",
    },
    {
      publisher: "Controller of Budget (Kenya), as reported by Metropol Digital",
      title: "County pending bills FY 2023/24 and FY 2022/23",
      url: countyExtract.headers.url,
      reportDate: countyExtract.headers.reportDate,
      retrieval: "ingestion/pending-bills/sources/cob-county-pending-2023-24.txt (verbatim extract)",
    },
    {
      publisher: "Controller of Budget (Kenya), as reported by Bajeti Hub",
      title: "Pending bills stock at 30 September 2024 (Q1 FY 2024/25)",
      url: q1Extract.headers.url,
      reportDate: q1Extract.headers.reportDate,
      retrieval: "ingestion/pending-bills/sources/cob-pending-2024-q1.txt (verbatim extract)",
    },
    {
      publisher: "Office of the Auditor-General (Kenya), as reported by The Star",
      title: "Outstanding bills FY 2023/24 (OAG Popular Report)",
      url: oagExtract.headers.url,
      reportDate: oagExtract.headers.reportDate,
      retrieval: "ingestion/audit/sources/oag-national-popular-2023-24.txt (verbatim extract)",
    },
    {
      publisher: "Controller of Budget (Kenya) / repo finance dataset",
      title: "Per-county pending bills (src/data/finance.ts) and county trade payables FY 2024/25",
      url: COB_REPORTS_URL,
      reportDate: null,
      retrieval: "kenya-county-data/data/finance/finance.json; exact per-row source report date not recorded",
    },
  ],
  notes: [
    "Records are as published and must not be summed across sources: CoB pending bills and OAG outstanding bills are different measures of arrears; county trade payables (CG-BIRR) are a different stock again. Filter by source before comparing.",
    "Cross-checks enforced where the source publishes both a total and its components: components must sum to the published total within the source's own rounding (0.1 Ksh bn;0.2 Ksh bn for the county FY2023/24 pair, which the source rounds differently).",
    "Per-county rows have sourceReportDate null because exact report dates are not recorded per row. lastUpdated is a dataset update timestamp; asOf is the fiscal-year stock date.",
    "Counties and years without a published figure in the held sources are absent (N/A), never estimated.",
  ],
};

mkdirSync(dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const levels = [...new Set(records.map((r) => r.level))];
const fiscalYears = [...new Set(records.map((r) => r.fiscalYear))].sort().reverse();
const ts = `// kenya-county-data/data/pending-bills/pending-bills.json — pending bills and outstanding payables.
//
// GENERATED FILE — DO NOT EDIT BY HAND.
// Regenerate with: npm run data:pending-bills
// Sources: ${nationalExtract.headers.source}; ${countyExtract.headers.source}
// Last updated: ${LAST_UPDATED}
//
// Records are as published; do not sum across sources (CoB pending bills, OAG
// outstanding bills and CG-BIRR trade payables are different measures). Fields not
// published by the source are null, never estimated. Every record carries source and sourceUrl. sourceReportDate is null when the original report date is not known; lastUpdated is the dataset update timestamp.

import type { PendingBillRecord } from "../lib/types";

export interface PendingBillsMeta {
  readonly domain: string;
  readonly title: string;
  readonly generatedAt: string;
  readonly lastUpdated: string;
  readonly unit: string;
  readonly generatedBy: string;
  readonly command: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly reportDate: string | null;
  readonly sources: ReadonlyArray<{
    readonly publisher: string;
    readonly title: string;
    readonly url: string;
    readonly reportDate: string | null;
    readonly retrieval: string;
  }>;
  readonly notes: readonly string[];
}

export const PENDING_BILLS_META: PendingBillsMeta = ${JSON.stringify(meta, null, 2)};

export const PENDING_BILLS_RECORDS: PendingBillRecord[] = ${JSON.stringify(records, null, 2)};

/** Distinct governance levels in the dataset, sorted. */
export const PENDING_BILLS_LEVELS: readonly ("national" | "county")[] = [${levels.map((l) => JSON.stringify(l)).join(", ")}];

/** Distinct fiscal years in the dataset, newest first. */
export const PENDING_BILLS_FISCAL_YEARS: string[] = [${fiscalYears.map((f) => JSON.stringify(f)).join(", ")}];
`;
writeFileSync(OUT_TS, ts);

console.log(`wrote kenya-county-data/data/pending-bills/pending-bills.json (${records.length} records)`);
console.log(`wrote src/data/pending-bills.ts`);
const byLevel = records.reduce((acc, r) => ((acc[r.level] = (acc[r.level] ?? 0) + 1), acc), {});
console.log("levels:", JSON.stringify(byLevel));
