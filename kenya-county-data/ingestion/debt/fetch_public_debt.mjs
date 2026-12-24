#!/usr/bin/env node
// ingestion/debt/fetch_public_debt.mjs — public debt and borrowing dataset.
//
// Reads the official National Treasury Public Debt Bulletin extract and the CBK year-end
// anchors, fails hard on any figure that does not match the published text, cross-checks
// every published subtotal against its components, and writes
// kenya-county-data/data/debt/public-debt.json + src/data/public-debt.ts.
//
// Provenance: nothing is estimated. Every record carries source, sourceUrl, sourceReportDate
// and lastUpdated; fields not present in the published source remain null.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const SOURCES = join(HERE, "sources");
const OUT_JSON = join(REPO, "kenya-county-data", "data", "debt", "public-debt.json");
const OUT_TS = join(REPO, "src", "data", "public-debt.ts");

const LAST_UPDATED = "2026-11-06";
const GENERATED_AT = "2026-11-06T00:00:00.000Z";
const UNIT = "Ksh billions";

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
  const n = Number(String(v).replaceAll(",", ""));
  if (!Number.isFinite(n)) fail(`bad number for ${what}: ${v}`);
  return n;
};
// Annex tables are published in Ksh millions; the dataset unit is Ksh billions.
const billions = (millions, what) => Math.round((mustNumber(millions, what) / 1000) * 100) / 100;
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function loadExtract(name) {
  const p = join(SOURCES, name);
  if (!existsSync(p)) fail(`missing extract ${p}`);
  const text = readFileSync(p, "utf8");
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

const bulletin = loadExtract("treasury-debt-bulletin-2026-08.txt");
const cbk = loadExtract("cbk-public-debt-year-end.txt");

const records = [];
const record = (r) => {
  if (!r.id || !r.kind || !r.asOf || typeof r.amountB !== "number" || !Number.isFinite(r.amountB)) {
    fail(`malformed record ${JSON.stringify(r)}`);
  }
  if (!r.source || !r.sourceUrl || !r.sourceReportDate || !r.lastUpdated) {
    fail(`record ${r.id} missing provenance`);
  }
  records.push(r);
};

// ---------------------------------------------------------------------------
// 1. Monthly stock — narrative paragraphs of the August 2026 bulletin.
// ---------------------------------------------------------------------------
const t = bulletin.text;
const stockSrc = bulletin.headers;
const asOfAug = "2026-08-31";
const asOfJul = "2026-07-31";

const augTotal = mustNumber(
  mustMatch(/total public debt stood at\s+Ksh ([\d,]+\.\d{2}) billion up from Ksh ([\d,]+\.\d{2}) billion at\s+end July 2026/, t, "total stock Aug/Jul")[1],
  "total stock Aug-2026",
);
const julTotal = mustNumber(
  mustMatch(/total public debt stood at\s+Ksh ([\d,]+\.\d{2}) billion up from Ksh ([\d,]+\.\d{2}) billion at\s+end July 2026/, t, "total stock Jul")[2],
  "total stock Jul-2026",
);
const augDomestic = mustNumber(
  mustMatch(/Domestic debt stock amounted to\s+Ksh ([\d,]+\.\d{2}) billion/, t, "domestic stock")[1],
  "domestic stock Aug-2026",
);
const augExternal = mustNumber(
  mustMatch(/External debt\s+stock was Ksh ([\d,]+\.\d{2}) billion/, t, "external stock")[1],
  "external stock Aug-2026",
);
const julDomestic = mustNumber(
  mustMatch(/from Ksh ([\d,]+\.\d{2}) billion as at the end of\s+July 2026 to Ksh [\d,]+\.\d{2} billion as at the end of August\s+2026/, t, "domestic stock Jul")[1],
  "domestic stock Jul-2026",
);
const julExternal = mustNumber(
  mustMatch(/from Ksh ([\d,]+\.\d{2}) billion at the end of July 2026 to Ksh\s+[\d,]+\.\d{2} billion at the end of August 2026/, t, "external stock Jul")[1],
  "external stock Jul-2026",
);
const shareMatch = mustMatch(/composition of total debt was ([\d.]+) percent domestic and\s+([\d.]+) percent external/, t, "debt composition shares");
const domShare = mustNumber(shareMatch[1], "domestic share");
const extShare = mustNumber(shareMatch[2], "external share");

// Cross-check: domestic + external = total (published rounding, 0.1 Ksh bn tolerance).
for (const [label, total, dom, ext] of [
  ["2026-08", augTotal, augDomestic, augExternal],
  ["2026-07", julTotal, julDomestic, julExternal],
]) {
  const diff = Math.abs(dom + ext - total);
  if (diff > 0.1) fail(`stock ${label}: domestic + external (${(dom + ext).toFixed(2)}) != total (${total.toFixed(2)})`);
}

const stockRows = [
  ["total", "Total public debt", augTotal, null, asOfAug, stockSrc.reportDate],
  ["domestic", "Domestic debt", augDomestic, domShare, asOfAug, stockSrc.reportDate],
  ["external", "External debt", augExternal, extShare, asOfAug, stockSrc.reportDate],
  ["total", "Total public debt", julTotal, null, asOfJul, stockSrc.reportDate],
  ["domestic", "Domestic debt", julDomestic, null, asOfJul, stockSrc.reportDate],
  ["external", "External debt", julExternal, null, asOfJul, stockSrc.reportDate],
];
for (const [variant, label, amountB, sharePct, asOf, reportDate] of stockRows) {
  record({
    id: `pd-stock-${asOf.slice(0, 7)}-${variant}`,
    kind: "stock",
    group: null,
    label,
    asOf,
    amountB,
    sharePct,
    source: stockSrc.source,
    sourceUrl: stockSrc.url,
    sourceReportDate: reportDate,
    lastUpdated: LAST_UPDATED,
  });
}

// ---------------------------------------------------------------------------
// 2. Annex I — domestic debt by holders (Ksh millions → billions).
// ---------------------------------------------------------------------------
function parseTable(text, annexTitle, stopLabel) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith(annexTitle));
  if (start < 0) fail(`missing ${annexTitle}`);
  const rows = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim().startsWith("|")) {
      if (rows.length) break;
      continue;
    }
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells[0] === "---" || cells.every((c) => /^-+$/.test(c))) continue;
    rows.push(cells);
    if (stopLabel && cells[0].toUpperCase().startsWith(stopLabel)) break;
  }
  if (rows.length < 3) fail(`empty table for ${annexTitle}`);
  return rows;
}

const holderRows = parseTable(t, "**Annex I:", "TOTALS");
// First row is the header, last is TOTALS.
const holderData = holderRows.slice(1, -1);
const holderTotal = mustNumber(holderRows[holderRows.length - 1][2].replace(/,/g, ""), "Annex I total");
let holderSum = 0;
for (const [label, jul, aug] of holderData) {
  const amountB = billions(aug, `holder ${label}`);
  holderSum += mustNumber(aug, `holder ${label}`);
  record({
    id: `pd-holder-2026-08-${slug(label)}`,
    kind: "domestic-holder",
    group: null,
    label,
    asOf: asOfAug,
    amountB,
    sharePct: null,
    source: stockSrc.source,
    sourceUrl: stockSrc.url,
    sourceReportDate: stockSrc.reportDate,
    lastUpdated: LAST_UPDATED,
  });
}
if (Math.abs(holderSum - holderTotal) > 100) {
  fail(`Annex I holder sum ${holderSum} != TOTALS ${holderTotal} (Ksh m)`);
}
if (Math.abs(holderTotal / 1000 - augDomestic) > 0.1) {
  fail(`Annex I total ${holderTotal / 1000} bn != narrative domestic ${augDomestic} bn`);
}

// ---------------------------------------------------------------------------
// 3. Annex II — external creditors by source (Ksh millions → billions).
// ---------------------------------------------------------------------------
const creditorRows = parseTable(t, "**Annex II:", "GUARANTEED TOTAL DEBT");
const creditorData = creditorRows.slice(1); // drop header
let section = null;
const sectionSubtotals = {};
const namedCreditors = [];
let grandTotalM = null;
let centralGovM = null;
for (const row of creditorData) {
  const label = row[0];
  const augRaw = row[2];
  if (/^(BILATERAL|MULTILATERAL|COMMERCIAL|GUARANTEED)$/.test(label)) {
    section = label.toLowerCase();
    continue;
  }
  if (!augRaw) continue;
  if (label === "Sub Total") {
    sectionSubtotals[section] = mustNumber(augRaw, `subtotal ${section}`);
    continue;
  }
  if (label === "Total Central Government") {
    centralGovM = mustNumber(augRaw, "central government total");
    continue;
  }
  if (label.includes("GUARANTEED TOTAL DEBT")) {
    grandTotalM = mustNumber(augRaw, "grand total");
    continue;
  }
  namedCreditors.push({ section, label, augM: mustNumber(augRaw, `creditor ${label}`), julM: mustNumber(row[1], `creditor ${label} Jul`) });
}
if (!grandTotalM || !centralGovM) fail("Annex II: missing grand/central totals");
for (const s of ["bilateral", "multilateral", "commercial", "guaranteed"]) {
  if (!(s in sectionSubtotals)) fail(`Annex II: missing subtotal ${s}`);
}
const sumSections = sectionSubtotals.bilateral + sectionSubtotals.multilateral + sectionSubtotals.commercial + sectionSubtotals.guaranteed;
if (Math.abs(sumSections - grandTotalM) > 100) fail(`Annex II subtotals ${sumSections} != grand total ${grandTotalM} (Ksh m)`);
const sumCentral = sectionSubtotals.bilateral + sectionSubtotals.multilateral + sectionSubtotals.commercial;
if (Math.abs(sumCentral - centralGovM) > 100) fail(`Annex II central ${sumCentral} != published ${centralGovM} (Ksh m)`);
if (Math.abs(grandTotalM / 1000 - augExternal) > 0.1) fail(`Annex II total ${grandTotalM / 1000} bn != narrative external ${augExternal} bn`);

// Category shares published in Chart 2 (percent of total external debt).
const chart2 = {};
const chart2Lines = t.split("\n");
const chart2Start = chart2Lines.findIndex((l) => l.includes("Chart 2. External Debt Categories"));
if (chart2Start < 0) fail("missing Chart 2");
for (let i = chart2Start + 1; i < chart2Lines.length; i++) {
  const m = chart2Lines[i].match(/^\|\s*([^|]+?)\s*\|\s*([\d.]+)\s*\|/);
  if (m) chart2[m[1].trim()] = mustNumber(m[2], `chart2 ${m[1]}`);
  if (Object.keys(chart2).length >= 6) break;
}
const chart2Share = (label) => {
  const share = chart2[label];
  if (share === undefined) fail(`missing chart2 share ${label}`);
  return share;
};

const subtotalLabels = {
  bilateral: ["Bilateral creditors (subtotal)", "Bilateral Creditors"],
  multilateral: ["Multilateral creditors (subtotal)", "Multilateral Creditors"],
  commercial: ["Commercial creditors (subtotal)", null],
  guaranteed: ["Guaranteed debt (subtotal)", "Guaranteed Creditors"],
};
for (const [group, [label, chartLabel]] of Object.entries(subtotalLabels)) {
  record({
    id: `pd-cred-2026-08-${slug(label)}`,
    kind: "creditor",
    group,
    label,
    asOf: asOfAug,
    amountB: billions(sectionSubtotals[group], `subtotal ${group}`),
    sharePct: chartLabel ? chart2Share(chartLabel) : null,
    source: stockSrc.source,
    sourceUrl: stockSrc.url,
    sourceReportDate: stockSrc.reportDate,
    lastUpdated: LAST_UPDATED,
  });
}
record({
  id: "pd-cred-2026-08-central-government",
  kind: "creditor",
  group: "central-government",
  label: "Central government external debt (excludes guarantees)",
  asOf: asOfAug,
  amountB: billions(centralGovM, "central government"),
  sharePct: null,
  source: stockSrc.source,
  sourceUrl: stockSrc.url,
  sourceReportDate: stockSrc.reportDate,
  lastUpdated: LAST_UPDATED,
});
record({
  id: "pd-cred-2026-08-total-external",
  kind: "creditor",
  group: "total",
  label: "Total external debt (central government + guarantees)",
  asOf: asOfAug,
  amountB: billions(grandTotalM, "grand total"),
  sharePct: null,
  source: stockSrc.source,
  sourceUrl: stockSrc.url,
  sourceReportDate: stockSrc.reportDate,
  lastUpdated: LAST_UPDATED,
});
const chart2Named = {
  "Commercial Bank": "Commercial Bank",
  "International Sovereign Bond": "Eurobond",
  "Suppliers Credit": "Suppliers Credit",
};
for (const { section: sec, label, augM } of namedCreditors) {
  const chartLabel = chart2Named[label] ?? null;
  record({
    id: `pd-cred-2026-08-${slug(sec)}-${slug(label)}`,
    kind: "creditor",
    group: sec,
    label: sec === "guaranteed" && label !== "JAPAN" && !label.includes("Kenya") ? label : label,
    asOf: asOfAug,
    amountB: billions(augM, `creditor ${label}`),
    sharePct: chartLabel ? chart2Share(chartLabel) : null,
    source: stockSrc.source,
    sourceUrl: stockSrc.url,
    sourceReportDate: stockSrc.reportDate,
    lastUpdated: LAST_UPDATED,
  });
}

// ---------------------------------------------------------------------------
// 4. Annex III — domestic debt by instrument (Ksh millions → billions).
// ---------------------------------------------------------------------------
const instrumentRows = parseTable(t, "**Annex III:", "TOTALS");
const instrumentData = instrumentRows.slice(1, -1);
const instrumentTotalM = mustNumber(instrumentRows[instrumentRows.length - 1][2].replace(/,/g, ""), "Annex III total");
let instrumentSumM = 0;
const chart4 = {};
const chart4Start = chart2Lines.findIndex((l) => l.includes("Chart 4. Stock of Domestic Debt"));
if (chart4Start < 0) fail("missing Chart 4");
for (let i = chart4Start + 1; i < chart2Lines.length; i++) {
  const m = chart2Lines[i].match(/^\|\s*([^|]+?)\s*\|\s*([\d.]+)\s*\|/);
  if (m) chart4[m[1].trim()] = mustNumber(m[2], `chart4 ${m[1]}`);
  if (Object.keys(chart4).length >= 4) break;
}
const chart4Label = { "Treasury bills": "T-Bills", "Treasury bonds": "T-Bonds", Others: "Others", "IMF SDR Allocation": "IMF SDR" };
for (const [label, jul, aug] of instrumentData) {
  instrumentSumM += mustNumber(aug, `instrument ${label}`);
  const chartKey = chart4Label[label];
  if (!chartKey || chart4[chartKey] === undefined) fail(`missing chart4 share for ${label}`);
  record({
    id: `pd-inst-2026-08-${slug(label)}`,
    kind: "domestic-instrument",
    group: null,
    label,
    asOf: asOfAug,
    amountB: billions(aug, `instrument ${label}`),
    sharePct: chart4[chartKey],
    source: stockSrc.source,
    sourceUrl: stockSrc.url,
    sourceReportDate: stockSrc.reportDate,
    lastUpdated: LAST_UPDATED,
  });
}
if (Math.abs(instrumentSumM - instrumentTotalM) > 100) fail(`Annex III sum ${instrumentSumM} != TOTALS ${instrumentTotalM} (Ksh m)`);
if (Math.abs(instrumentTotalM - holderTotal) > 100) fail(`Annex III total ${instrumentTotalM} != Annex I total ${holderTotal} (Ksh m)`);

// ---------------------------------------------------------------------------
// 5. CBK year-end anchors (Ksh millions → billions).
// ---------------------------------------------------------------------------
const cbkLines = cbk.text.split("\n");
let cbkRows = 0;
for (const line of cbkLines) {
  const m = line.match(/^\|\s*(\d{4})\s*\|\s*([A-Za-z]+)\s*\|\s*([\d,]+\.\d{2})\s*\|\s*([\d,]+\.\d{2})\s*\|\s*([\d,]+\.\d{2})\s*\|/);
  if (!m) continue;
  const [, year, monthRaw, domRaw, extRaw, totalRaw] = m;
  const month = monthRaw.toLowerCase().slice(0, 3);
  const monthNum = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" }[month];
  if (!monthNum) fail(`CBK row: bad month ${monthRaw}`);
  const asOf = `${year}-${monthNum}-${month === "dec" ? "31" : monthNum === "02" ? "28" : "30"}`;
  const dom = mustNumber(domRaw, `cbk ${year} dom`);
  const ext = mustNumber(extRaw, `cbk ${year} ext`);
  const total = mustNumber(totalRaw, `cbk ${year} total`);
  if (Math.abs(dom + ext - total) > 1) fail(`CBK ${year}: dom+ext ${dom + ext} != ${total}`);
  const variants = [
    ["total", "Total public debt", total, null],
    ["domestic", "Domestic debt", dom, null],
    ["external", "External debt", ext, null],
  ];
  for (const [variant, label, amountM, sharePct] of variants) {
    record({
      id: `pd-stock-${year}-${monthNum}-${variant}`,
      kind: "stock",
      group: "cbk-year-end",
      label,
      asOf,
      amountB: billions(amountM, `cbk ${year} ${variant}`),
      sharePct,
      source: cbk.headers.source,
      sourceUrl: cbk.headers.url,
      sourceReportDate: asOf,
      lastUpdated: LAST_UPDATED,
    });
  }
  cbkRows += 1;
}
if (cbkRows !== 3) fail(`expected 3 CBK year-end rows, parsed ${cbkRows}`);

// ---------------------------------------------------------------------------
// 6. Meta + writes.
// ---------------------------------------------------------------------------
const meta = {
  domain: "debt",
  title: "Public debt and borrowing — National Treasury, PDMO and Central Bank of Kenya",
  generatedAt: GENERATED_AT,
  lastUpdated: LAST_UPDATED,
  unit: UNIT,
  rateUnit: "percent",
  generatedBy: "kenya-county-data/ingestion/debt/fetch_public_debt.mjs",
  command: "npm run data:public-debt",
  source: stockSrc.source,
  sourceUrl: stockSrc.url,
  reportDate: stockSrc.reportDate,
  sources: [
    {
      publisher: "National Treasury (Public Debt Management Office), Kenya",
      title: "Public Debt Bulletin, August 2026",
      url: stockSrc.url,
      reportDate: stockSrc.reportDate,
      retrieval: "ingestion/debt/sources/treasury-debt-bulletin-2026-08.txt (verbatim extract)",
    },
    {
      publisher: "Central Bank of Kenya",
      title: "Public Debt page — year-end stock anchors",
      url: cbk.headers.url,
      reportDate: "2021-12-31",
      retrieval: "ingestion/debt/sources/cbk-public-debt-year-end.txt (verbatim extract, search index of the published page)",
    },
  ],
  notes: [
    "All amounts in Ksh billions. Annex tables published in Ksh millions are converted at ingest (1 billion = 1,000 millions) and asserted against the published narrative stock.",
    "Cross-checks enforced: domestic + external = total per stock date; Annex II creditor subtotals sum to the published external total; Annex I holder and Annex III instrument totals equal the published domestic stock.",
    "Stock series covers the published bulletin dates (July and August 2026) plus CBK year-end anchors (December 2011, 2015, 2021); fiscal-year OAG/National Treasury stock totals remain in src/data/finance.ts NATIONAL_FINANCE. Dates without a published bulletin are absent (N/A), never estimated.",
    "sharePct is populated only where the bulletin publishes the share (Charts 2 and 4, and the end-August composition); per-creditor and per-holder shares are not published and stay null.",
    "Guaranteed exposure is recorded as published (Annex II GUARANTEED section and Chart 2 share); contingent liabilities beyond published guarantees are absent (N/A).",
  ],
};

mkdirSync(dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const kinds = [...new Set(records.map((r) => r.kind))];
const asOfDates = [...new Set(records.map((r) => r.asOf))].sort().reverse();
const ts = `// kenya-county-data/data/debt/public-debt.json — public debt and borrowing.
//
// GENERATED FILE — DO NOT EDIT BY HAND.
// Regenerate with: npm run data:public-debt
// Source: ${stockSrc.source}
// Report date: ${stockSrc.reportDate}
// Last updated: ${LAST_UPDATED}
//
// Every record carries source, sourceUrl, sourceReportDate and lastUpdated. Fields not
// published by the source (e.g. per-creditor shares) are null, never estimated.

import type { PublicDebtKind, PublicDebtRecord } from "../lib/types";

export interface PublicDebtMeta {
  readonly domain: string;
  readonly title: string;
  readonly generatedAt: string;
  readonly lastUpdated: string;
  readonly unit: string;
  readonly rateUnit: string;
  readonly generatedBy: string;
  readonly command: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly reportDate: string;
  readonly sources: ReadonlyArray<{
    readonly publisher: string;
    readonly title: string;
    readonly url: string;
    readonly reportDate: string;
    readonly retrieval: string;
  }>;
  readonly notes: readonly string[];
}

export const PUBLIC_DEBT_META: PublicDebtMeta = ${JSON.stringify(meta, null, 2)};

export const PUBLIC_DEBT_RECORDS: PublicDebtRecord[] = ${JSON.stringify(records, null, 2)};

/** Distinct record kinds in the dataset, sorted. */
export const PUBLIC_DEBT_KINDS: PublicDebtKind[] = [${kinds.map((k) => JSON.stringify(k)).join(", ")}];

/** Distinct stock dates in the dataset, newest first. */
export const PUBLIC_DEBT_AS_OF_DATES: string[] = [${asOfDates.map((d) => JSON.stringify(d)).join(", ")}];
`;
writeFileSync(OUT_TS, ts);

console.log(`wrote kenya-county-data/data/debt/public-debt.json (${records.length} records)`);
console.log(`wrote src/data/public-debt.ts`);
const byKind = records.reduce((acc, r) => ((acc[r.kind] = (acc[r.kind] ?? 0) + 1), acc), {});
console.log("kinds:", JSON.stringify(byKind));
