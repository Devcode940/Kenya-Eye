#!/usr/bin/env node
// Build a source-specific debt/fiscal register and explicit reconciliations.
//
// This is deliberately separate from fetch_public_debt.mjs. The latter remains
// the legacy August/year-end dataset; this generator reads only local verbatim
// extracts, retains each source's published unit and precision, and never picks
// a winning value or averages sources. Any malformed/missing table or failed
// arithmetic assertion aborts before either output file is written.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const SOURCES = join(HERE, "sources");
const OUT_JSON = join(REPO, "kenya-county-data", "data", "debt", "source-series.json");
const OUT_TS = join(REPO, "src", "data", "debt-source-series.ts");
// Use the actual refresh time by default. SOURCE_DATE_EPOCH (seconds since the
// Unix epoch) keeps checked-in artifacts reproducible in CI and manual reviews.
const generatedAtMs = process.env.SOURCE_DATE_EPOCH === undefined
  ? Date.now()
  : Number(process.env.SOURCE_DATE_EPOCH) * 1000;
if (!Number.isFinite(generatedAtMs)) throw new Error("SOURCE_DATE_EPOCH must be a finite Unix timestamp in seconds");
const GENERATED_AT = new Date(generatedAtMs).toISOString();
const GENERATED_DATE = GENERATED_AT.slice(0, 10);
const ROUNDING_TOLERANCE = 0.1; // KSh billion; documented comparison rule, not a correction.
const UNITS = new Set(["Ksh billions", "Ksh millions", "USD billions", "USD millions", "percent"]);
const KINDS = new Set([
  "stock",
  "creditor",
  "domestic-holder",
  "domestic-instrument",
  "fiscal-revenue",
  "fiscal-expenditure",
  "fiscal-financing",
  "share",
  "holder-share",
]);
const RECONCILIATION_STATUSES = new Set(["match", "material difference", "one source only", "not comparable"]);

const fail = (message) => {
  console.error(`FAIL: ${message}`);
  process.exit(1);
};
const mustMatch = (re, text, what) => {
  const match = text.match(re);
  if (!match) fail(`no match for ${what}`);
  return match;
};
const decode = (value) =>
  String(value ?? "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
const slug = (value) =>
  decode(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const round = (value, places = 6) => {
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
};
function number(raw, what, nullable = false) {
  let value = decode(raw).trim().replaceAll(",", "");
  if (value === "" || value === "-" || value === "—") {
    if (nullable) return null;
    fail(`missing number for ${what}`);
  }
  let negative = false;
  if (value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) fail(`bad number for ${what}: ${raw}`);
  return negative ? -parsed : parsed;
}
function assertClose(actual, expected, tolerance, what) {
  if (Math.abs(actual - expected) > tolerance + 1e-9) {
    fail(`${what}: ${actual} != ${expected} (tolerance ${tolerance})`);
  }
}
function loadExtract(name) {
  const path = join(SOURCES, name);
  if (!existsSync(path)) fail(`missing extract ${path}`);
  const text = readFileSync(path, "utf8");
  const headers = {};
  for (const line of text.split("\n")) {
    const match = line.match(/^# (\w+): (.*)$/);
    if (match) headers[match[1]] = match[2];
  }
  for (const key of ["source", "url", "reportDate"]) {
    if (!headers[key]) fail(`${name}: missing # ${key} header`);
  }
  if (!headers.url.startsWith("https://")) fail(`${name}: source URL must be https`);
  return { text, headers, name, extract: `ingestion/debt/sources/${name}` };
}

/** Return Markdown rows following a heading. PDF prose between the heading and
 * the first table is skipped; the first prose line after a table ends it. */
function tableAfter(text, markers) {
  const list = Array.isArray(markers) ? markers : [markers];
  const lines = text.split("\n");
  const start = lines.findIndex((line) => list.some((marker) => line.includes(marker)));
  if (start < 0) fail(`missing table marker: ${list.join(" or ")}`);
  const rows = [];
  let started = false;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("|")) {
      if (started) break;
      continue;
    }
    started = true;
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim());
    if (cells.every((cell) => /^-+$/.test(cell))) continue;
    rows.push(cells);
  }
  if (rows.length < 2) fail(`empty table after ${list.join(" or ")}`);
  return rows;
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function monthEnd(year, month) {
  return new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
}
function periodDate(label) {
  const clean = decode(label).replaceAll("*", "").trim();
  let match = clean.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/);
  if (match) {
    const day = Number(match[1]);
    const month = MONTHS[match[2].toLowerCase()];
    let year = Number(match[3]);
    if (year < 100) year += 2000;
    if (month === undefined || day < 1 || day > 31) fail(`bad period date ${label}`);
    return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  match = clean.match(/^([A-Za-z]{3})-(\d{2,4})$/);
  if (!match) fail(`bad month label ${label}`);
  const month = MONTHS[match[1].toLowerCase()];
  let year = Number(match[2]);
  if (year < 100) year += 2000;
  if (month === undefined) fail(`bad month label ${label}`);
  return monthEnd(year, month);
}
function fiscalMonthDate(fiscalYear, monthName) {
  const match = fiscalYear.match(/^FY\s+(\d{4})\/(?:\d{2}|\d{4})\*?$/);
  if (!match) fail(`bad fiscal year ${fiscalYear}`);
  const start = Number(match[1]);
  const month = MONTHS[monthName.slice(0, 3).toLowerCase()];
  if (month === undefined) fail(`bad fiscal month ${monthName}`);
  const calendarYear = month >= 6 ? start : start + 1; // Jul–Dec start year; Jan–Jun following year
  return monthEnd(calendarYear, month);
}

const treasurySeptember = loadExtract("treasury-debt-bulletin-2026-09.txt");
const treasuryAugust = loadExtract("treasury-debt-bulletin-2026-08.txt");
const cbkWeekly = loadExtract("cbk-weekly-bulletin-2026-12-24.txt");
const cbkMei = loadExtract("cbk-mei-2026-09.txt");
const pdmoTotal = loadExtract("pdmo-total-debt-2026-08.txt");
const pdmoDomestic = loadExtract("pdmo-domestic-debt-2026-08.txt");
const pdmoExternal = loadExtract("pdmo-external-debt-2026-08.txt");
const legacy = JSON.parse(readFileSync(join(REPO, "kenya-county-data", "data", "debt", "public-debt.json"), "utf8"));

const records = [];
const byId = new Map();
function addRecord(value) {
  const required = ["id", "series", "kind", "label", "unit", "basis", "source", "sourceUrl", "sourceReportDate", "lastUpdated", "extract"];
  for (const key of required) {
    if (value[key] === undefined || value[key] === null || value[key] === "") fail(`record ${value.id ?? "<no id>"} missing ${key}`);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(value.id) || byId.has(value.id)) fail(`invalid/duplicate record id ${value.id}`);
  if (!KINDS.has(value.kind)) fail(`${value.id}: bad kind ${value.kind}`);
  if (!UNITS.has(value.unit)) fail(`${value.id}: bad unit ${value.unit}`);
  if (value.amount !== null && value.amount !== undefined && (typeof value.amount !== "number" || !Number.isFinite(value.amount))) fail(`${value.id}: bad amount`);
  if (value.sharePct !== null && value.sharePct !== undefined && (typeof value.sharePct !== "number" || !Number.isFinite(value.sharePct))) fail(`${value.id}: bad sharePct`);
  if (value.asOf !== null && value.asOf !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(value.asOf)) fail(`${value.id}: bad asOf`);
  if (!/^\d{4}(?:-\d{2}){0,2}$/.test(value.sourceReportDate)) fail(`${value.id}: bad sourceReportDate`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.lastUpdated)) fail(`${value.id}: bad lastUpdated`);
  if (!value.sourceUrl.startsWith("https://")) fail(`${value.id}: sourceUrl must be https`);
  const record = {
    id: value.id,
    series: value.series,
    kind: value.kind,
    group: value.group ?? null,
    label: value.label,
    asOf: value.asOf ?? null,
    period: value.period ?? null,
    // amount/unit are the published values, including KSh millions where that
    // is the annex unit. Reconciliation conversion is separate and explicit.
    amount: value.amount ?? null,
    unit: value.unit,
    sharePct: value.sharePct ?? null,
    basis: value.basis,
    provisional: value.provisional === true,
    source: value.source,
    sourceUrl: value.sourceUrl,
    sourceReportDate: value.sourceReportDate,
    lastUpdated: value.lastUpdated,
    extract: value.extract,
  };
  records.push(record);
  byId.set(record.id, record);
  return record;
}
function sourceFields(extract, reportDate, lastUpdated) {
  return {
    source: extract.headers.source,
    sourceUrl: extract.headers.url,
    sourceReportDate: reportDate ?? extract.headers.reportDate,
    lastUpdated: lastUpdated ?? extract.headers.updated ?? extract.headers.reportDate,
    extract: extract.extract,
  };
}
function findRecord(predicate, description) {
  const record = records.find(predicate);
  if (!record) fail(`missing ${description}`);
  return record;
}
function kshBillions(record) {
  if (record.amount === null) return null;
  if (record.unit === "Ksh billions") return record.amount;
  if (record.unit === "Ksh millions") return record.amount / 1000;
  return null;
}

// ---------------------------------------------------------------------------
// Legacy August stock rows: exact narrative values, not rounded annex rows.
// ---------------------------------------------------------------------------
let legacyStockCount = 0;
for (const old of legacy.records) {
  if (old.kind !== "stock" || !["2026-07-31", "2026-08-31"].includes(old.asOf) || !old.sourceUrl.includes("August%202026")) continue;
  const group = old.label === "Total public debt" ? "total" : old.label === "Domestic debt" ? "domestic" : "external";
  addRecord({
    id: old.id,
    series: "treasury-bulletin-2026-08",
    kind: "stock",
    group,
    label: old.label,
    asOf: old.asOf,
    amount: old.amountB,
    unit: "Ksh billions",
    sharePct: old.sharePct,
    basis: "Month-end stock; published August Treasury narrative (legacy exact stock row)",
    provisional: false,
    ...sourceFields(treasuryAugust, old.sourceReportDate, old.lastUpdated),
  });
  legacyStockCount += 1;
}
if (legacyStockCount !== 6) fail(`expected six legacy Treasury stock rows, got ${legacyStockCount}`);

// ---------------------------------------------------------------------------
// Treasury September bulletin: narrative stock, fiscal paragraphs and annexes.
// ---------------------------------------------------------------------------
const sept = treasurySeptember;
const septTotalMatch = mustMatch(
  /As at the end of September 2026, total public debt stood\s+at Ksh ([\d,]+\.\d{2}) billion up from Ksh ([\d,]+\.\d{2}) billion/,
  sept.text,
  "September total stock and August comparator",
);
const septTotal = number(septTotalMatch[1], "September total");
const septAugustTotal = number(septTotalMatch[2], "August total comparator");
const septDomestic = number(mustMatch(/Domestic debt stock\s+amounted to Ksh ([\d,]+\.\d{2}) billion/, sept.text, "September domestic stock")[1], "September domestic");
const septExternal = number(mustMatch(/External debt stock was Ksh ([\d,]+\.\d{2}) billion/, sept.text, "September external stock")[1], "September external");
const septShares = mustMatch(/composition of total debt was ([\d.]+) percent\s+domestic and ([\d.]+) percent external/, sept.text, "September composition shares");
const septAugustDomestic = number(mustMatch(/from Ksh ([\d,]+\.\d{2}) billion as at the end of\s+August 2026 to Ksh/, sept.text, "August domestic comparator")[1], "August domestic comparator");
const septAugustExternal = number(mustMatch(/from Ksh ([\d,]+\.\d{2}) billion at the end of August 2026 to Ksh\s+5,748\.16/, sept.text, "August external comparator")[1], "August external comparator");
const legacyAmount = (id) => byId.get(id)?.amount;
if (legacyAmount("pd-stock-2026-08-total") !== septAugustTotal || legacyAmount("pd-stock-2026-08-domestic") !== septAugustDomestic || legacyAmount("pd-stock-2026-08-external") !== septAugustExternal) {
  fail("September bulletin comparators do not exactly match the August bulletin stock rows");
}
assertClose(septDomestic + septExternal, septTotal, 0.02, "September narrative domestic + external = total");
for (const [variant, label, amount, share] of [
  ["total", "Total public debt", septTotal, null],
  ["domestic", "Domestic debt", septDomestic, number(septShares[1], "September domestic share")],
  ["external", "External debt", septExternal, number(septShares[2], "September external share")],
]) {
  addRecord({
    id: `treasury-sep-stock-${variant}`,
    series: "treasury-bulletin-2026-09",
    kind: "stock",
    group: variant,
    label,
    asOf: "2026-09-30",
    amount,
    unit: "Ksh billions",
    sharePct: share,
    basis: "Month-end stock; published September Treasury narrative",
    provisional: false,
    ...sourceFields(sept, "2026-09-30"),
  });
}

// Treasury fiscal paragraphs. These are flows/budgets, not stock observations;
// period and basis are explicit so they cannot be mistaken for month-end debt.
const fiscalParagraphs = [
  {
    key: "external-service-cumulative",
    label: "External debt service — cumulative FY2026/27",
    regex: /actual cumulative external debt service at the end of\s+September 2026 was Ksh ([\d.]+) billion against the financial\s+year budget of Ksh ([\d.]+) billion/,
    amount: 1,
    group: "external-debt-service",
    period: "FY 2026/27",
    asOf: "2026-09-30",
    basis: "Cumulative external debt service; Treasury September bulletin section 3.3",
  },
  {
    key: "external-service-budget",
    label: "External debt service — FY2026/27 budget",
    regex: /actual cumulative external debt service at the end of\s+September 2026 was Ksh ([\d.]+) billion against the financial\s+year budget of Ksh ([\d.]+) billion/,
    amount: 2,
    group: "external-debt-service",
    period: "FY 2026/27",
    asOf: null,
    basis: "Published annual budget; Treasury September bulletin section 3.3",
  },
  {
    key: "external-service-month",
    label: "External debt service — September 2026",
    regex: /External debt service for September 2026 was Ksh ([\d.]+)\s+billion, comprising principal repayments of Ksh ([\d.]+)\s+billion and interest payments of Ksh ([\d.]+) billion/,
    amount: 1,
    group: "external-debt-service",
    period: "2026-09",
    asOf: "2026-09-30",
    basis: "Monthly external debt service; Treasury September bulletin section 3.3",
  },
  {
    key: "external-service-principal",
    label: "External debt service principal — September 2026",
    regex: /External debt service for September 2026 was Ksh ([\d.]+)\s+billion, comprising principal repayments of Ksh ([\d.]+)\s+billion and interest payments of Ksh ([\d.]+) billion/,
    amount: 2,
    group: "external-debt-service",
    period: "2026-09",
    asOf: "2026-09-30",
    basis: "Monthly principal repayment; Treasury September bulletin section 3.3",
  },
  {
    key: "external-service-interest",
    label: "External debt service interest — September 2026",
    regex: /External debt service for September 2026 was Ksh ([\d.]+)\s+billion, comprising principal repayments of Ksh ([\d.]+)\s+billion and interest payments of Ksh ([\d.]+) billion/,
    amount: 3,
    group: "external-debt-service",
    period: "2026-09",
    asOf: "2026-09-30",
    basis: "Monthly interest payment; Treasury September bulletin section 3.3",
  },
  {
    key: "domestic-net-financing",
    label: "Net cumulative domestic financing — FY2026/27",
    regex: /net cumulative domestic financing at the end of\s+September 2026 was Ksh ([\d.]+) billion against an annual\s+target of Ksh ([\d.]+) billion/,
    amount: 1,
    group: "domestic-financing",
    period: "FY 2026/27",
    asOf: "2026-09-30",
    basis: "Net cumulative domestic financing; Treasury September bulletin section 4.3",
  },
  {
    key: "domestic-financing-target",
    label: "Domestic financing — FY2026/27 target",
    regex: /net cumulative domestic financing at the end of\s+September 2026 was Ksh ([\d.]+) billion against an annual\s+target of Ksh ([\d.]+) billion/,
    amount: 2,
    group: "domestic-financing",
    period: "FY 2026/27",
    asOf: null,
    basis: "Published annual financing target; Treasury September bulletin section 4.3",
  },
  {
    key: "domestic-interest-cumulative",
    label: "Cumulative domestic interest payments — FY2026/27",
    regex: /cumulative total domestic\s+interest payments amounted to Ksh ([\d.]+) billion against an\s+annual budget of Ksh ([\d.]+) billion/,
    amount: 1,
    group: "domestic-interest",
    period: "FY 2026/27",
    asOf: "2026-09-30",
    basis: "Cumulative domestic interest; Treasury September bulletin section 4.5",
  },
  {
    key: "domestic-interest-budget",
    label: "Domestic interest — FY2026/27 budget",
    regex: /cumulative total domestic\s+interest payments amounted to Ksh ([\d.]+) billion against an\s+annual budget of Ksh ([\d.]+) billion/,
    amount: 2,
    group: "domestic-interest",
    period: "FY 2026/27",
    asOf: null,
    basis: "Published annual domestic-interest budget; Treasury September bulletin section 4.5",
  },
  {
    key: "domestic-interest-month",
    label: "Domestic interest payments — September 2026",
    regex: /In\s+September 2026, the actual domestic interest payments\s+amounted to Ksh ([\d.]+) billion/,
    amount: 1,
    group: "domestic-interest",
    period: "2026-09",
    asOf: "2026-09-30",
    basis: "Monthly domestic interest; Treasury September bulletin section 4.5",
  },
];
for (const item of fiscalParagraphs) {
  const match = mustMatch(item.regex, sept.text, item.key);
  addRecord({
    id: `treasury-sep-fiscal-${item.key}`,
    series: "treasury-bulletin-2026-09-fiscal",
    kind: "fiscal-financing",
    group: item.group,
    label: item.label,
    asOf: item.asOf,
    period: item.period,
    amount: number(match[item.amount], item.key),
    unit: "Ksh billions",
    sharePct: null,
    basis: item.basis,
    provisional: false,
    ...sourceFields(sept, "2026-09-30"),
  });
}
// Preserve the published Annex IV date range rather than silently calling it
// September. It is intentionally not parsed as a September borrowing flow.
mustMatch(/ANNEX IV:[\s\S]*?1<sup>ST<\/sup> JULY 2026 TO 31<sup>ST<\/sup> AUGUST 2026/, sept.text, "Annex IV published date range");

// Annex I: holders, September column (the PDF has Aug/Sep/Change columns).
const holderRows = tableAfter(sept.text, "Annex I:");
const holderHeader = holderRows[0];
const holderSepIndex = holderHeader.findIndex((cell) => cell.includes("Sep-26"));
if (holderSepIndex < 0) fail("Treasury Annex I has no September column");
const holderTotalRow = holderRows.find((row) => row[0] === "TOTALS");
if (!holderTotalRow) fail("September Annex I missing TOTALS");
let holderSum = 0;
for (const row of holderRows.slice(1)) {
  const label = decode(row[0]);
  if (label === "TOTALS") continue;
  const raw = row[holderSepIndex];
  const value = number(raw, `September holder ${label}`);
  holderSum += value;
  addRecord({
    id: `treasury-sep-holder-${slug(label)}`,
    series: "treasury-bulletin-2026-09-annex-i",
    kind: "domestic-holder",
    group: "holder",
    label,
    asOf: "2026-09-30",
    amount: value,
    unit: "Ksh millions",
    sharePct: null,
    basis: "Annex I; published Ksh millions retained (not rounded or converted in the source record)",
    provisional: false,
    ...sourceFields(sept, "2026-09-30"),
  });
}
const holderTotalRaw = number(holderTotalRow[holderSepIndex], "September holder total");
addRecord({
  id: "treasury-sep-holder-total",
  series: "treasury-bulletin-2026-09-annex-i",
  kind: "domestic-holder",
  group: "total",
  label: "TOTALS",
  asOf: "2026-09-30",
  amount: holderTotalRaw,
  unit: "Ksh millions",
  sharePct: null,
  basis: "Annex I published TOTALS row; excluded from component sums",
  provisional: false,
  ...sourceFields(sept, "2026-09-30"),
});
assertClose(holderSum, holderTotalRaw, 0.05, "September Annex I holder components = TOTALS");
assertClose(holderTotalRaw / 1000, septDomestic, 0.01, "September Annex I total = narrative domestic stock");

// Chart 2 supplies published category shares only; it is not used to invent
// named-creditor or holder shares.
const chart2Rows = tableAfter(sept.text, "Chart 2: External Debt Categories");
const chart2 = Object.fromEntries(chart2Rows.slice(1).map((row) => [decode(row[0]), number(row[1], `September chart 2 ${row[0]}`)]));
for (const row of chart2Rows.slice(1)) {
  const label = decode(row[0]);
  const share = number(row[1], `September chart 2 ${label}`);
  addRecord({
    id: `treasury-sep-chart2-${slug(label)}`,
    series: "treasury-bulletin-2026-09-chart-2",
    kind: "share",
    group: "external-debt-category-share",
    label: `${label} — share of total external debt`,
    asOf: "2026-09-30",
    amount: null,
    unit: "percent",
    sharePct: share,
    basis: "Treasury Chart 2; published percent of total external debt at end September 2026",
    provisional: false,
    ...sourceFields(sept, "2026-09-30"),
  });
}

// Annex II: external creditors, September column. The PDF extraction calls the
// heading 'Annex 11'; accept the Roman-numeral spelling as well.
const creditorRows = tableAfter(sept.text, ["Annex 11:", "Annex II:"]);
const creditorHeader = creditorRows[0];
const creditorSepIndex = creditorHeader.findIndex((cell) => cell.includes("September"));
if (creditorSepIndex < 0) fail("Treasury Annex II has no September column");
const sectionSubtotals = {};
const sectionComponents = { bilateral: [], multilateral: [], commercial: [], guaranteed: [] };
let centralGovernmentRaw = null;
let grandTotalRaw = null;
let section = null;
const subtotalLabels = {
  bilateral: "Bilateral creditors (subtotal)",
  multilateral: "Multilateral creditors (subtotal)",
  commercial: "Commercial creditors (subtotal)",
  guaranteed: "Guaranteed debt (subtotal)",
};
const subtotalShares = { bilateral: "Bilateral", multilateral: "Multilateral", guaranteed: "Guaranteed" };
for (const row of creditorRows.slice(1)) {
  const label = decode(row[0]);
  if (["BILATERAL", "MULTILATERAL", "COMMERCIAL", "GUARANTEED"].includes(label)) {
    section = label.toLowerCase();
    continue;
  }
  if (!section || !label || label === "CREDITOR") continue;
  const raw = row[creditorSepIndex];
  if (label === "Sub Total") {
    const value = number(raw, `September ${section} subtotal`);
    sectionSubtotals[section] = value;
    addRecord({
      id: `treasury-sep-credit-${section}-subtotal`,
      series: "treasury-bulletin-2026-09-annex-ii",
      kind: "creditor",
      group: section,
      label: subtotalLabels[section],
      asOf: "2026-09-30",
      amount: value,
      unit: "Ksh millions",
      sharePct: subtotalShares[section] ? chart2[subtotalShares[section]] ?? null : null,
      basis: "Annex II published subtotal; Ksh millions retained",
      provisional: false,
      ...sourceFields(sept, "2026-09-30"),
    });
    continue;
  }
  if (label === "Total Central Government") {
    centralGovernmentRaw = number(raw, "September central government total");
    addRecord({
      id: "treasury-sep-credit-central-government",
      series: "treasury-bulletin-2026-09-annex-ii",
      kind: "creditor",
      group: "central-government",
      label: "Central government external debt (excludes guarantees)",
      asOf: "2026-09-30",
      amount: centralGovernmentRaw,
      unit: "Ksh millions",
      sharePct: null,
      basis: "Annex II published central-government subtotal",
      provisional: false,
      ...sourceFields(sept, "2026-09-30"),
    });
    continue;
  }
  if (label.includes("GUARANTEED TOTAL DEBT")) {
    grandTotalRaw = number(raw, "September grand total");
    addRecord({
      id: "treasury-sep-credit-total-external",
      series: "treasury-bulletin-2026-09-annex-ii",
      kind: "creditor",
      group: "total",
      label: "Total external debt (central government + guarantees)",
      asOf: "2026-09-30",
      amount: grandTotalRaw,
      unit: "Ksh millions",
      sharePct: null,
      basis: "Annex II published grand total; guarantees included, not added twice",
      provisional: false,
      ...sourceFields(sept, "2026-09-30"),
    });
    continue;
  }
  const nullable = raw === "-";
  const value = number(raw, `September creditor ${section}/${label}`, nullable);
  if (!nullable) sectionComponents[section].push(value);
  addRecord({
    id: `treasury-sep-credit-${section}-${slug(label)}`,
    series: "treasury-bulletin-2026-09-annex-ii",
    kind: "creditor",
    group: section,
    label,
    asOf: "2026-09-30",
    amount: value,
    unit: "Ksh millions",
    sharePct: null,
    basis: nullable ? "Annex II row published as '-' ; amount remains null" : "Annex II named creditor; published Ksh millions retained",
    provisional: false,
    ...sourceFields(sept, "2026-09-30"),
  });
}
for (const name of ["bilateral", "multilateral", "commercial", "guaranteed"]) {
  if (!(name in sectionSubtotals)) fail(`September Annex II missing ${name} subtotal`);
}
if (centralGovernmentRaw === null || grandTotalRaw === null) fail("September Annex II missing central/grand total");
// Do not treat a dash as zero while checking sections containing an unpublished
// named row. The published subtotals and grand-total identities are still checked.
for (const name of ["multilateral", "commercial"]) {
  assertClose(sectionComponents[name].reduce((sum, value) => sum + value, 0), sectionSubtotals[name], 0.05, `September Annex II ${name} components = subtotal`);
}
assertClose(
  Object.values(sectionSubtotals).reduce((sum, value) => sum + value, 0),
  grandTotalRaw,
  0.05,
  "September Annex II subtotals = grand total",
);
assertClose(
  sectionSubtotals.bilateral + sectionSubtotals.multilateral + sectionSubtotals.commercial,
  centralGovernmentRaw,
  0.05,
  "September Annex II central-government components = subtotal",
);
assertClose(sectionSubtotals.guaranteed + centralGovernmentRaw, grandTotalRaw, 0.05, "September Annex II guarantees + central = grand total");
assertClose(grandTotalRaw / 1000, septExternal, 0.01, "September Annex II grand total = narrative external stock");

// Annex III: domestic instruments, September column. Chart 4 is explicitly an
// end-August chart in this PDF, so no September shares are inferred here.
const instrumentRows = tableAfter(sept.text, "Annex III:");
const instrumentHeader = instrumentRows[0];
const instrumentSepIndex = instrumentHeader.findIndex((cell) => cell.includes("Sep-26"));
if (instrumentSepIndex < 0) fail("Treasury Annex III has no September column");
const instrumentTotalRow = instrumentRows.find((row) => row[0] === "TOTALS");
if (!instrumentTotalRow) fail("September Annex III missing TOTALS");
let instrumentSum = 0;
for (const row of instrumentRows.slice(1)) {
  const label = decode(row[0]);
  if (label === "TOTALS") continue;
  const value = number(row[instrumentSepIndex], `September instrument ${label}`);
  instrumentSum += value;
  addRecord({
    id: `treasury-sep-instrument-${slug(label)}`,
    series: "treasury-bulletin-2026-09-annex-iii",
    kind: "domestic-instrument",
    group: "instrument",
    label,
    asOf: "2026-09-30",
    amount: value,
    unit: "Ksh millions",
    // Chart 4 in this PDF is labelled end-August; do not attach it to September.
    sharePct: null,
    basis: "Annex III; published Ksh millions retained (not rounded or converted in the source record)",
    provisional: false,
    ...sourceFields(sept, "2026-09-30"),
  });
}
const instrumentTotalRaw = number(instrumentTotalRow[instrumentSepIndex], "September instrument total");
addRecord({
  id: "treasury-sep-instrument-total",
  series: "treasury-bulletin-2026-09-annex-iii",
  kind: "domestic-instrument",
  group: "total",
  label: "TOTALS",
  asOf: "2026-09-30",
  amount: instrumentTotalRaw,
  unit: "Ksh millions",
  sharePct: null,
  basis: "Annex III published TOTALS row; excluded from component sums",
  provisional: false,
  ...sourceFields(sept, "2026-09-30"),
});
assertClose(instrumentSum, instrumentTotalRaw, 0.05, "September Annex III instrument components = TOTALS");
assertClose(instrumentTotalRaw, holderTotalRaw, 0.05, "September Annex I and Annex III totals agree");

// ---------------------------------------------------------------------------
// PDMO structured pages. Financial-year rows deliberately have asOf = null;
// monthly rows use the published month-end date.
// ---------------------------------------------------------------------------
const fyRows = tableAfter(pdmoTotal.text, "Public debt stock trend").slice(1);
if (fyRows.length !== 6) fail(`expected six PDMO financial-year rows, got ${fyRows.length}`);
for (const row of fyRows) {
  const period = decode(row[0]);
  if (!/^FY \d{4}\/\d{2}$/.test(period)) fail(`bad PDMO financial-year row ${period}`);
  addRecord({
    id: `pdmo-fy-${slug(period)}-total`,
    series: "pdmo-total-debt-financial-year",
    kind: "stock",
    group: "financial-year",
    label: "Total public debt",
    asOf: null,
    period,
    amount: number(row[1], `PDMO ${period}`),
    unit: "Ksh billions",
    sharePct: null,
    basis: "PDMO financial-year stock; no daily asOf asserted",
    provisional: false,
    ...sourceFields(pdmoTotal),
  });
}

const pdmoDomesticRows = tableAfter(pdmoDomestic.text, "Domestic debt trend").slice(1);
if (pdmoDomesticRows.length !== 14) fail(`expected 14 PDMO domestic monthly rows, got ${pdmoDomesticRows.length}`);
for (const row of pdmoDomesticRows) {
  const label = decode(row[0]);
  const asOf = periodDate(label);
  addRecord({
    id: `pdmo-domestic-${slug(label)}`,
    series: "pdmo-domestic-debt-monthly",
    kind: "stock",
    group: "domestic",
    label: "Domestic debt",
    asOf,
    amount: number(row[1], `PDMO domestic ${label}`),
    unit: "Ksh billions",
    sharePct: null,
    basis: "PDMO monthly domestic debt trend; published KES Bn at month end",
    provisional: false,
    ...sourceFields(pdmoDomestic),
  });
}
const pdmoInstrumentRows = tableAfter(pdmoDomestic.text, "Instrument composition").slice(1);
for (const row of pdmoInstrumentRows) {
  const label = decode(row[0]);
  addRecord({
    id: `pdmo-domestic-instrument-${slug(label)}`,
    series: "pdmo-domestic-debt-instruments",
    kind: "domestic-instrument",
    group: "instrument",
    label,
    asOf: "2026-08-31",
    amount: number(row[1], `PDMO instrument ${label}`),
    unit: "Ksh billions",
    sharePct: null,
    basis: "PDMO August 2026 instrument composition; published KES Bn",
    provisional: false,
    ...sourceFields(pdmoDomestic),
  });
}
const pdmoExternalRows = tableAfter(pdmoExternal.text, "External debt trend (KES)").slice(1);
if (pdmoExternalRows.length !== 14) fail(`expected 14 PDMO external monthly rows, got ${pdmoExternalRows.length}`);
for (const row of pdmoExternalRows) {
  const label = decode(row[0]);
  addRecord({
    id: `pdmo-external-${slug(label)}`,
    series: "pdmo-external-debt-monthly",
    kind: "stock",
    group: "external",
    label: "External debt",
    asOf: periodDate(label),
    amount: number(row[1], `PDMO external ${label}`),
    unit: "Ksh billions",
    sharePct: null,
    basis: "PDMO monthly external debt trend; published KES Bn at month end",
    provisional: false,
    ...sourceFields(pdmoExternal),
  });
}
const pdmoCategoryRows = tableAfter(pdmoExternal.text, "Category composition").slice(1);
for (const row of pdmoCategoryRows) {
  const label = decode(row[0]);
  addRecord({
    id: `pdmo-external-category-${slug(label)}`,
    series: "pdmo-external-debt-categories",
    kind: "creditor",
    group: slug(label),
    label,
    asOf: "2026-08-31",
    amount: number(row[1], `PDMO external category ${label}`),
    unit: "Ksh billions",
    sharePct: null,
    basis: "PDMO August 2026 creditor category; overlapping rows are retained and never summed",
    provisional: false,
    ...sourceFields(pdmoExternal),
  });
}
// The latest PDMO monthly values are exact matches to the August Treasury
// narrative. This is an ingest assertion, not a source-preference rule.
assertClose(
  findRecord((r) => r.id === "pdmo-domestic-aug-26", "PDMO August domestic row").amount,
  septAugustDomestic,
  0,
  "PDMO August domestic = Treasury August domestic",
);
assertClose(
  findRecord((r) => r.id === "pdmo-external-aug-26", "PDMO August external row").amount,
  septAugustExternal,
  0,
  "PDMO August external = Treasury August external",
);

// ---------------------------------------------------------------------------
// CBK Weekly Bulletin 24 December 2026, Tables 7–10.
// ---------------------------------------------------------------------------
const weekly7Rows = tableAfter(cbkWeekly.text, "Table 7: Government Domestic Debt");
const weekly7Header = weekly7Rows[0];
const weekly7Dates = weekly7Header.slice(1).map((label, index) => ({
  label: decode(label),
  index: index + 1,
  asOf: periodDate(label),
}));
if (weekly7Dates.length !== 8) fail(`expected eight CBK Table 7 dates, got ${weekly7Dates.length}`);
const weekly7Values = new Map();
function weekly7Key(rawLabel) {
  const label = decode(rawLabel).replace(/\s*\*$/, "").replace(/^\d+\.\s*/, "");
  if (label.startsWith("Treasury Bills")) return "tbills";
  if (label.startsWith("Treasury Bonds")) return "tbonds";
  if (label.startsWith("Total Securities")) return "securities";
  if (label.startsWith("Overdraft at Central Bank")) return "overdraft";
  if (label.startsWith("Other Domestic debt")) return "other-domestic";
  if (label.startsWith("of which IMF")) return "imf-funds";
  if (label.startsWith("Gross Domestic Debt")) return "gross-domestic";
  return null;
}
let previousAmountKey = null;
for (const row of weekly7Rows.slice(1)) {
  const rawLabel = decode(row[0]);
  const key = weekly7Key(rawLabel);
  if (!key) {
    // Table 7 also publishes the two securities-only percentage subrows. They
    // are not Table 8's gross-domestic percentages, so retain them separately.
    if (rawLabel.includes("(As % of total securities)") && previousAmountKey) {
      const shareLabel = previousAmountKey === "tbills" ? "Treasury Bills" : "Treasury Bonds";
      for (const date of weekly7Dates) {
        addRecord({
          id: `cbk-weekly-t7-${date.asOf}-${previousAmountKey}-securities-share`,
          series: "cbk-weekly-2026-12-24-table-7",
          kind: "share",
          group: `${previousAmountKey}-securities-share`,
          label: `${shareLabel} — percent of total securities`,
          asOf: date.asOf,
          amount: null,
          unit: "percent",
          sharePct: number(row[date.index], `CBK Table 7 ${previousAmountKey} share ${date.label}`),
          basis: "CBK Weekly Bulletin Table 7; published percent of total securities, distinct from Table 8 percent of gross domestic debt",
          provisional: false,
          ...sourceFields(cbkWeekly),
        });
      }
    }
    continue;
  }
  previousAmountKey = key;
  const label = rawLabel.replace(/\s*\*$/, "").replace(/^\d+\.\s*/, "");
  for (const date of weekly7Dates) {
    const value = number(row[date.index], `CBK Table 7 ${key} ${date.label}`);
    weekly7Values.set(`${date.asOf}|${key}`, value);
    addRecord({
      id: `cbk-weekly-t7-${date.asOf}-${key}`,
      series: "cbk-weekly-2026-12-24-table-7",
      kind: key === "gross-domestic" ? "stock" : "domestic-instrument",
      group: key === "gross-domestic" ? "domestic" : key === "securities" ? "securities" : "instrument",
      label,
      asOf: date.asOf,
      amount: value,
      unit: "Ksh billions",
      sharePct: null,
      basis: "CBK Weekly Bulletin Table 7; published KSh billion at the stated date",
      provisional: false,
      ...sourceFields(cbkWeekly),
    });
  }
}
for (const date of weekly7Dates) {
  const shares = ["tbills", "tbonds"].map((key) => findRecord(
    (r) => r.id === `cbk-weekly-t7-${date.asOf}-${key}-securities-share`,
    `CBK Table 7 ${key} securities share on ${date.label}`,
  ).sharePct);
  assertClose(shares[0] + shares[1], 100, 0.02, `CBK Table 7 securities shares on ${date.label}`);
}
for (const date of weekly7Dates) {
  const value = (key) => weekly7Values.get(`${date.asOf}|${key}`);
  for (const key of ["tbills", "tbonds", "securities", "overdraft", "other-domestic", "imf-funds", "gross-domestic"]) {
    if (value(key) === undefined) fail(`CBK Table 7 missing ${key} on ${date.label}`);
  }
  assertClose(value("tbills") + value("tbonds"), value("securities"), 0.02, `CBK Table 7 securities on ${date.label}`);
  assertClose(value("securities") + value("overdraft") + value("other-domestic"), value("gross-domestic"), 0.02, `CBK Table 7 gross domestic on ${date.label}`);
}

// Table 8 is a separate percentage basis (gross domestic debt), not a copy of
// Table 7's securities-only percentages.
const weekly8Rows = tableAfter(cbkWeekly.text, "Table 8: Composition of Government Domestic Debt");
const weekly8Header = weekly8Rows[0];
const weekly8Dates = weekly8Header.slice(1).map((label, index) => ({ label: decode(label), index: index + 1, asOf: periodDate(label) }));
const weekly8Values = new Map();
for (const row of weekly8Rows.slice(1)) {
  const label = decode(row[0]);
  for (const date of weekly8Dates) {
    const value = number(row[date.index], `CBK Table 8 ${label} ${date.label}`);
    weekly8Values.set(`${date.asOf}|${label}`, value);
    addRecord({
      id: `cbk-weekly-t8-${date.asOf}-${slug(label)}`,
      series: "cbk-weekly-2026-12-24-table-8",
      kind: "share",
      group: "domestic-instrument-composition",
      label,
      asOf: date.asOf,
      amount: null,
      unit: "percent",
      sharePct: value,
      basis: "CBK Weekly Bulletin Table 8; published percent of gross domestic debt",
      provisional: false,
      ...sourceFields(cbkWeekly),
    });
  }
}
for (const date of weekly8Dates) {
  const main = [
    "Treasury bills (Excluding Repos)",
    "Treasury bonds",
    "Overdraft at Central Bank",
    "Other domestic debt",
  ];
  const sum = main.reduce((total, label) => total + weekly8Values.get(`${date.asOf}|${label}`), 0);
  assertClose(sum, 100, 0.11, `CBK Table 8 instrument shares on ${date.label}`);
}

// Table 9 has different dates and nested/O-W rows. Retain every published row,
// but do not sum the nested financial-corporation rows as independent sectors.
const weekly9Rows = tableAfter(cbkWeekly.text, "Table 9: Government Securities by Sector");
const weekly9Header = weekly9Rows[0];
const weekly9Dates = weekly9Header.slice(1).map((label, index) => ({ label: decode(label), index: index + 1, asOf: periodDate(label) }));
for (const row of weekly9Rows.slice(1)) {
  const label = decode(row[0]);
  for (const date of weekly9Dates) {
    const value = number(row[date.index], `CBK Table 9 ${label} ${date.label}`);
    addRecord({
      id: `cbk-weekly-t9-${date.asOf}-${slug(label)}`,
      series: "cbk-weekly-2026-12-24-table-9",
      kind: "holder-share",
      group: "sector",
      label,
      asOf: date.asOf,
      amount: null,
      unit: "percent",
      sharePct: value,
      basis: "CBK Weekly Bulletin Table 9; published sector share at this table's own date; nested rows not summed",
      provisional: false,
      ...sourceFields(cbkWeekly),
    });
  }
}
for (const date of weekly9Dates) {
  const total = findRecord((r) => r.series === "cbk-weekly-2026-12-24-table-9" && r.asOf === date.asOf && r.label === "Total", `CBK Table 9 total on ${date.label}`);
  assertClose(total.sharePct, 100, 0, `CBK Table 9 published total on ${date.label}`);
}

// Table 10 is the cross-source stock anchor. The September column carries the
// publication's provisional marker; all four rows retain their own units.
const weekly10Rows = tableAfter(cbkWeekly.text, "Table 10: Public Debt");
const weekly10Header = weekly10Rows[0];
const weekly10Dates = weekly10Header.slice(1).map((label, index) => ({
  label: decode(label),
  index: index + 1,
  asOf: periodDate(label),
  provisional: decode(label).includes("*"),
}));
if (weekly10Dates.length !== 8) fail(`expected eight CBK Table 10 dates, got ${weekly10Dates.length}`);
const weekly10Values = new Map();
for (const row of weekly10Rows.slice(1)) {
  const rawLabel = decode(row[0]);
  let group;
  let label;
  let unit;
  if (rawLabel.startsWith("Domestic debt")) {
    group = "domestic";
    label = "Domestic debt";
    unit = "Ksh billions";
  } else if (rawLabel.includes("External debt") && rawLabel.includes("USD")) {
    group = "external-usd";
    label = "External debt (USD)";
    unit = "USD billions";
  } else if (rawLabel.includes("External debt")) {
    group = "external";
    label = "External debt";
    unit = "Ksh billions";
  } else if (rawLabel.startsWith("Public Debt")) {
    group = "total";
    label = "Total public debt";
    unit = "Ksh billions";
  } else {
    fail(`unrecognized CBK Table 10 row ${rawLabel}`);
  }
  for (const date of weekly10Dates) {
    const raw = row[date.index];
    const value = number(raw, `CBK Table 10 ${group} ${date.label}`, true);
    weekly10Values.set(`${date.asOf}|${group}`, value);
    addRecord({
      id: `cbk-weekly-t10-${slug(date.label)}-${group}`,
      series: "cbk-weekly-2026-12-24-table-10",
      kind: "stock",
      group,
      label,
      asOf: date.asOf,
      amount: value,
      unit,
      sharePct: null,
      basis: "CBK Weekly Bulletin Table 10; published stock in the row's stated unit",
      provisional: date.provisional,
      ...sourceFields(cbkWeekly),
    });
  }
}
for (const date of weekly10Dates) {
  const domestic = weekly10Values.get(`${date.asOf}|domestic`);
  const external = weekly10Values.get(`${date.asOf}|external`);
  const total = weekly10Values.get(`${date.asOf}|total`);
  if (domestic !== null && external !== null && total !== null) {
    assertClose(domestic + external, total, 0.02, `CBK Table 10 domestic + external on ${date.label}`);
  }
}

// ---------------------------------------------------------------------------
// CBK Monthly Economic Indicators September 2026, Tables 6.1–6.3 and 7.1–7.2.
// ---------------------------------------------------------------------------
function parseFiscalTable({ marker, series, kind, metrics, validate }) {
  const rows = tableAfter(cbkMei.text, marker);
  let fiscalYear = null;
  let dataRows = 0;
  for (const row of rows.slice(1)) {
    const first = decode(row[0]).trim();
    if (/^FY\s/.test(first)) {
      fiscalYear = first;
      continue;
    }
    if (!fiscalYear || MONTHS[first.slice(0, 3).toLowerCase()] === undefined) continue;
    dataRows += 1;
    const asOf = fiscalMonthDate(fiscalYear, first);
    const cleanFY = fiscalYear.replaceAll("*", "").trim();
    const provisional = fiscalYear.includes("*");
    const values = {};
    for (const metric of metrics) {
      const raw = row[metric.index];
      const value = number(raw, `${series} ${cleanFY} ${first} ${metric.key}`, true);
      values[metric.key] = value;
      addRecord({
        id: `cbk-mei-${series.replaceAll(".", "")}-${slug(cleanFY)}-${first.toLowerCase()}-${metric.key}`,
        series,
        kind,
        group: metric.key,
        label: metric.label,
        asOf,
        period: cleanFY,
        amount: value,
        unit: "Ksh billions",
        sharePct: null,
        basis: metric.key === "grants" && value === null
          ? "Cumulative from July; published KSh billion; source dash retained as null; fiscal-year provisional/estimated marker retained"
          : "Cumulative from July; published KSh billion; fiscal-year provisional/estimated marker retained",
        provisional,
        ...sourceFields(cbkMei, "2026-09", "2026-09-30"),
      });
    }
    validate(values, cleanFY, first);
  }
  if (dataRows !== 4) fail(`${series}: expected four published monthly rows in the selected extract, got ${dataRows}`);
}

const revenueMetrics = [
  { key: "import-duty", label: "Import duty", index: 1 },
  { key: "excise-duty", label: "Excise duty", index: 2 },
  { key: "income-tax", label: "Income tax", index: 3 },
  { key: "vat", label: "VAT", index: 4 },
  { key: "other-revenue", label: "Other revenue", index: 5 },
  { key: "total-revenue", label: "Total revenue", index: 6 },
  // A dash is an unpublished/null grant, not zero. The null is retained in the
  // output; validation only checks the published total when a grant is present.
  { key: "grants", label: "Grants", index: 7 },
  { key: "total-revenue-including-grants", label: "Total revenue including grants", index: 8 },
];
parseFiscalTable({
  marker: "Table 6.1: Composition of Government Revenue",
  series: "cbk-mei-2026-09-table-6.1",
  kind: "fiscal-revenue",
  metrics: revenueMetrics,
  validate: (v, fy, month) => {
    const components = [v["import-duty"], v["excise-duty"], v["income-tax"], v.vat, v["other-revenue"]];
    if (components.every((value) => value !== null) && v["total-revenue"] !== null) {
      assertClose(components.reduce((sum, value) => sum + value, 0), v["total-revenue"], 0.11, `MEI revenue components ${fy} ${month}`);
    }
    if (v.grants !== null && v["total-revenue"] !== null && v["total-revenue-including-grants"] !== null) {
      assertClose(v["total-revenue"] + v.grants, v["total-revenue-including-grants"], 0.11, `MEI revenue including grants ${fy} ${month}`);
    } else if (v.grants === null && v["total-revenue"] !== null && v["total-revenue-including-grants"] !== null) {
      // Do not write zero into grants; only verify the published equality.
      assertClose(v["total-revenue"], v["total-revenue-including-grants"], 0.11, `MEI null-grant total ${fy} ${month}`);
    }
  },
});

const expenditureMetrics = [
  { key: "domestic-interest", label: "Domestic interest", index: 1 },
  { key: "foreign-interest", label: "Foreign interest", index: 2 },
  { key: "wages-salaries", label: "Wages & salaries", index: 3 },
  { key: "pensions", label: "Pensions", index: 4 },
  { key: "other-recurrent", label: "Other recurrent expenditure", index: 5 },
  { key: "total-recurrent", label: "Total recurrent expenditure", index: 6 },
  { key: "development", label: "Development expenditure", index: 7 },
  { key: "county-transfer", label: "County transfer", index: 8 },
  { key: "total-expenditure", label: "Total expenditure", index: 9 },
];
parseFiscalTable({
  marker: "Table 6.2: Composition of Government Expenditure",
  series: "cbk-mei-2026-09-table-6.2",
  kind: "fiscal-expenditure",
  metrics: expenditureMetrics,
  validate: (v, fy, month) => {
    const recurrent = [v["domestic-interest"], v["foreign-interest"], v["wages-salaries"], v.pensions, v["other-recurrent"]];
    if (recurrent.every((value) => value !== null) && v["total-recurrent"] !== null) {
      assertClose(recurrent.reduce((sum, value) => sum + value, 0), v["total-recurrent"], 0.11, `MEI recurrent components ${fy} ${month}`);
    }
    if ([v["total-recurrent"], v.development, v["county-transfer"], v["total-expenditure"]].every((value) => value !== null)) {
      assertClose(v["total-recurrent"] + v.development + v["county-transfer"], v["total-expenditure"], 0.11, `MEI total expenditure ${fy} ${month}`);
    }
  },
});

const financingMetrics = [
  { key: "domestic", label: "Domestic financing", index: 1 },
  { key: "foreign", label: "Foreign financing", index: 2 },
  { key: "total", label: "Total deficit financing", index: 3 },
];
parseFiscalTable({
  marker: "Table 6.3: Government Deficit Financing",
  series: "cbk-mei-2026-09-table-6.3",
  kind: "fiscal-financing",
  metrics: financingMetrics,
  validate: (v, fy, month) => {
    if (v.domestic !== null && v.foreign !== null && v.total !== null) {
      assertClose(v.domestic + v.foreign, v.total, 0.11, `MEI deficit financing ${fy} ${month}`);
    }
  },
});

function parseMeiDebtTable({ marker, table, series }) {
  const rows = tableAfter(cbkMei.text, marker);
  const header = rows[0];
  const sepIndex = header.findIndex((cell) => decode(cell).trim() === "Sep-26");
  if (sepIndex < 0) fail(`${series}: missing Sep-26 column`);
  const values = new Map();
  let section = table === "7.2" ? "INSTRUMENTS" : null;
  for (const row of rows.slice(1)) {
    if (row.length !== header.length) fail(`${series}: malformed row ${decode(row[0])} (${row.length} cells, expected ${header.length})`);
    const rawLabel = decode(row[0]).trim();
    if (row.slice(1).every((cell) => cell.trim() === "")) {
      section = rawLabel;
      continue;
    }
    const value = number(row[sepIndex], `${series} ${rawLabel}`, true);
    values.set(`${section ?? ""}|${rawLabel}`, value);
    const common = {
      series,
      asOf: "2026-09-30",
      unit: "Ksh billions",
      provisional: false,
      ...sourceFields(cbkMei, "2026-09", "2026-09-30"),
    };
    if (rawLabel === "(As a % of total debt)") {
      const isExternal = section === "EXTERNAL DEBT";
      addRecord({
        ...common,
        id: `cbk-mei-t${table.replace(".", "")}-sep-share-${isExternal ? "external" : "domestic"}`,
        kind: "share",
        group: isExternal ? "external-share" : "domestic-share",
        label: `${isExternal ? "External" : "Domestic"} share of total debt`,
        amount: null,
        unit: "percent",
        sharePct: value,
        basis: "MEI published percentage of total debt; not an amount",
      });
      continue;
    }
    if (table === "7.1") {
      if (rawLabel === "Sub-Total") {
        addRecord({
          ...common,
          id: "cbk-mei-t71-sep-external-subtotal",
          kind: "stock",
          group: "external",
          label: "External debt subtotal",
          amount: value,
          sharePct: null,
          basis: "MEI Table 7.1 external debt subtotal; published KSh billion",
        });
      } else if (rawLabel === "Gross Domestic Debt") {
        addRecord({
          ...common,
          id: "cbk-mei-t71-sep-gross-domestic",
          kind: "stock",
          group: "domestic",
          label: "Gross domestic debt",
          amount: value,
          sharePct: null,
          basis: "MEI Table 7.1 gross domestic debt; published KSh billion",
        });
      } else if (rawLabel === "Grand Total") {
        addRecord({
          ...common,
          id: "cbk-mei-t71-sep-total",
          kind: "stock",
          group: "total",
          label: "Total public debt",
          amount: value,
          sharePct: null,
          basis: "MEI Table 7.1 grand total; published KSh billion",
        });
      } else if (rawLabel === "Total Securities") {
        addRecord({
          ...common,
          id: "cbk-mei-t71-sep-total-securities",
          kind: "domestic-instrument",
          group: "securities",
          label: rawLabel,
          amount: value,
          sharePct: null,
          basis: "MEI Table 7.1 total securities; published KSh billion",
        });
      } else if (section === "EXTERNAL DEBT" && ["Bilateral", "Multilateral", "Commercial Banks", "Export Credit"].includes(rawLabel)) {
        addRecord({
          ...common,
          id: `cbk-mei-t71-sep-external-${slug(rawLabel)}`,
          kind: "creditor",
          group: slug(rawLabel),
          label: rawLabel,
          amount: value,
          sharePct: null,
          basis: "MEI Table 7.1 external creditor category; published KSh billion",
        });
      } else if (section === "DOMESTIC DEBT1") {
        // These rows use CBK's reclassified holder/sector presentation. Some
        // rows are nested or overlapping; retain them but never sum them into a
        // second domestic total.
        addRecord({
          ...common,
          id: `cbk-mei-t71-sep-holder-${slug(rawLabel)}`,
          kind: "domestic-holder",
          group: "mei-7.1-classification",
          label: rawLabel,
          amount: value,
          sharePct: null,
          basis: "MEI Table 7.1 published classification row; nested/overlapping rows are not summed",
        });
      } else {
        fail(`unrecognized MEI Table 7.1 row ${rawLabel} in ${section}`);
      }
    } else {
      const isTotal = rawLabel.startsWith("Total Domestic Debt");
      addRecord({
        ...common,
        id: `cbk-mei-t72-sep-${slug(rawLabel)}`,
        kind: isTotal ? "stock" : "domestic-instrument",
        group: isTotal ? "domestic" : "instrument",
        label: isTotal ? "Total domestic debt" : rawLabel,
        amount: value,
        sharePct: null,
        basis: rawLabel.startsWith("Treasury Bills")
          ? "MEI Table 7.2 Treasury bills; published KSh billion; source notes that this stock includes Repo Treasury bills"
          : "MEI Table 7.2 domestic instrument; published KSh billion",
      });
    }
  }
  return values;
}

const mei71 = parseMeiDebtTable({
  marker: "Table 7.1: Stock of Kenya’s Public and Publicly Guaranteed Debt",
  table: "7.1",
  series: "cbk-mei-2026-09-table-7.1",
});
const mei72 = parseMeiDebtTable({
  marker: "Table 7.2: Composition of Government Gross Domestic Debt by Instrument",
  table: "7.2",
  series: "cbk-mei-2026-09-table-7.2",
});
const meiExternalComponents = ["Bilateral", "Multilateral", "Commercial Banks", "Export Credit"].map((label) => mei71.get(`EXTERNAL DEBT|${label}`));
if (meiExternalComponents.some((value) => value === undefined || value === null)) fail("MEI Table 7.1 external components missing");
assertClose(meiExternalComponents.reduce((sum, value) => sum + value, 0), mei71.get("EXTERNAL DEBT|Sub-Total"), 0.11, "MEI Table 7.1 external components = subtotal");
assertClose(mei71.get("EXTERNAL DEBT|Sub-Total") + mei71.get("DOMESTIC DEBT1|Gross Domestic Debt"), mei71.get("DOMESTIC DEBT1|Grand Total"), 0.02, "MEI Table 7.1 external + domestic = grand total");
const mei72InstrumentLabels = [
  "Treasury Bills1",
  "Treasury Bonds",
  "Overdraft at Central Bank",
  "Advances from Commercial Banks",
  "IMF funds on-lent to Government",
  "Other Domestic Debt2 ( TRCs and uncleared effects)",
];
const mei72Components = mei72InstrumentLabels.map((label) => mei72.get(`INSTRUMENTS|${label}`));
if (mei72Components.some((value) => value === undefined || value === null)) fail("MEI Table 7.2 instrument components missing");
assertClose(mei72Components.reduce((sum, value) => sum + value, 0), mei72.get("INSTRUMENTS|Total Domestic Debt3"), 0.11, "MEI Table 7.2 instruments = total domestic debt");
assertClose(mei71.get("DOMESTIC DEBT1|Gross Domestic Debt"), mei72.get("INSTRUMENTS|Total Domestic Debt3"), 0.01, "MEI Tables 7.1 and 7.2 gross domestic totals");

// ---------------------------------------------------------------------------
// Explicit source-pair reconciliations. Difference is always right minus left,
// converted only for comparison; the original amount/unit remain on each side.
// ---------------------------------------------------------------------------
function sideFor(record) {
  if (!record) return null;
  return {
    observationId: record.id,
    source: record.source,
    sourceUrl: record.sourceUrl,
    sourceReportDate: record.sourceReportDate,
    lastUpdated: record.lastUpdated,
    asOf: record.asOf,
    amount: record.amount,
    unit: record.unit,
    provisional: record.provisional,
    basis: record.basis,
  };
}
const reconciliations = [];
const reconciliationIds = new Set();
function reconcile({ id, topic, asOf = null, leftId = null, rightId = null, basisNote }) {
  if (reconciliationIds.has(id)) fail(`duplicate reconciliation id ${id}`);
  reconciliationIds.add(id);
  if (!basisNote) fail(`reconciliation ${id} missing basisNote`);
  const left = leftId ? byId.get(leftId) : null;
  const right = rightId ? byId.get(rightId) : null;
  if (leftId && !left) fail(`reconciliation ${id}: missing left observation ${leftId}`);
  if (rightId && !right) fail(`reconciliation ${id}: missing right observation ${rightId}`);
  if (!left && !right) fail(`reconciliation ${id}: both sides are missing`);
  let status;
  let difference = null;
  if (!left || !right) {
    status = "one source only";
  } else {
    const leftB = kshBillions(left);
    const rightB = kshBillions(right);
    if (leftB === null || rightB === null) {
      status = "not comparable";
    } else {
      difference = round(rightB - leftB);
      status = Math.abs(difference) <= ROUNDING_TOLERANCE + 1e-9 ? "match" : "material difference";
    }
  }
  if (!RECONCILIATION_STATUSES.has(status)) fail(`reconciliation ${id}: bad status ${status}`);
  reconciliations.push({
    id,
    topic,
    asOf,
    status,
    basisNote,
    materialityThresholdKshBillions: ROUNDING_TOLERANCE,
    differenceKshBillions: difference,
    absoluteDifferenceKshBillions: difference === null ? null : Math.abs(difference),
    left: sideFor(left),
    right: sideFor(right),
    lastUpdated: GENERATED_DATE,
  });
}
function weekly10(date, group) {
  return findRecord(
    (r) => r.series === "cbk-weekly-2026-12-24-table-10" && r.asOf === date && r.group === group,
    `CBK Table 10 ${date} ${group}`,
  ).id;
}
function treasurySeptemberStock(group) {
  return `treasury-sep-stock-${group}`;
}
function mei71Record(id) {
  return findRecord((r) => r.id === id, `MEI Table 7.1 ${id}`).id;
}
function mei72Label(prefix) {
  return findRecord((r) => r.series === "cbk-mei-2026-09-table-7.2" && r.label.toLowerCase().startsWith(prefix.toLowerCase()), `MEI Table 7.2 ${prefix}`).id;
}
function treasurySeptemberInstrument(label) {
  return findRecord(
    (r) => r.series === "treasury-bulletin-2026-09-annex-iii" && r.label === label,
    `Treasury September instrument ${label}`,
  ).id;
}

// Same month-end topic, different official publications. The signed difference
// is CBK/PDMO/MEI minus Treasury, never an averaged or preferred value.
for (const [group, label] of [["domestic", "domestic debt"], ["external", "external debt"], ["total", "total public debt"]]) {
  reconcile({
    id: `recon-treasury-cbk-2026-08-${group}`,
    topic: `August 2026 ${label} — Treasury vs CBK`,
    asOf: "2026-08-31",
    leftId: `pd-stock-2026-08-${group}`,
    rightId: weekly10("2026-08-31", group),
    basisNote: "Same August month-end topic; Treasury August narrative versus CBK Weekly Bulletin Table 10. Difference is CBK minus Treasury; both published values are retained.",
  });
  reconcile({
    id: `recon-treasury-cbk-2026-09-${group}`,
    topic: `September 2026 ${label} — Treasury vs CBK`,
    asOf: "2026-09-30",
    leftId: treasurySeptemberStock(group),
    rightId: weekly10("2026-09-30", group),
    basisNote: "Same September month-end topic; Treasury September narrative versus CBK Weekly Bulletin Table 10. CBK's September column is provisional; neither side is preferred or averaged.",
  });
  reconcile({
    id: `recon-treasury-mei-2026-09-${group}`,
    topic: `September 2026 ${label} — Treasury vs CBK MEI`,
    asOf: "2026-09-30",
    leftId: treasurySeptemberStock(group),
    rightId: mei71Record(group === "total" ? "cbk-mei-t71-sep-total" : group === "domestic" ? "cbk-mei-t71-sep-gross-domestic" : "cbk-mei-t71-sep-external-subtotal"),
    basisNote: "Same September month-end topic; Treasury narrative versus CBK MEI Table 7.1. MEI is published to one decimal; differences beyond the stated rounding rule remain visible.",
  });
}
for (const [group, treasuryLabel, meiPrefix, note] of [
  ["tbills", "T-Bills", "Treasury Bills1", "MEI Table 7.2 notes that Treasury bills include Repo Treasury bills; the Treasury annex label is retained separately, so this is not a silent equivalence."],
  ["tbonds", "T-Bonds", "Treasury Bonds", "Treasury Annex III versus CBK MEI Table 7.2; published precision and instrument notes are retained."],
  ["imf", "IMF SDR Allocation", "IMF funds on-lent", "Treasury Annex III IMF SDR allocation versus MEI IMF funds on-lent; labels and bases remain distinct."],
]) {
  reconcile({
    id: `recon-treasury-mei-2026-09-instrument-${group}`,
    topic: `September 2026 ${treasuryLabel} — Treasury vs CBK MEI`,
    asOf: "2026-09-30",
    leftId: treasurySeptemberInstrument(treasuryLabel),
    rightId: mei72Label(meiPrefix),
    basisNote: note,
  });
}
reconcile({
  id: "recon-treasury-mei-2026-09-domestic-total",
  topic: "September 2026 domestic debt total — Treasury vs CBK MEI Table 7.2",
  asOf: "2026-09-30",
  leftId: "treasury-sep-stock-domestic",
  rightId: mei72Label("Total Domestic Debt"),
  basisNote: "Treasury narrative domestic stock versus MEI Table 7.2 total domestic debt; MEI notes that its total includes IMF funds on-lent.",
});
for (const [group, label] of [["domestic", "domestic debt"], ["external", "external debt"]]) {
  reconcile({
    id: `recon-treasury-pdmo-2026-08-${group}`,
    topic: `August 2026 ${label} — Treasury vs PDMO`,
    asOf: "2026-08-31",
    leftId: `pd-stock-2026-08-${group}`,
    rightId: group === "domestic" ? "pdmo-domestic-aug-26" : "pdmo-external-aug-26",
    basisNote: "Same August month-end topic; Treasury August narrative versus PDMO's official monthly trend page. Both values are retained.",
  });
}
// Explicit one-source-only records make later dates and financial-year rows
// visible without inventing a counterpart or treating them as discrepancies.
const cbkDec18 = findRecord(
  (r) => r.id === "cbk-weekly-t7-2026-12-18-gross-domestic",
  "CBK 18 December gross domestic debt",
).id;
reconcile({
  id: "recon-cbk-weekly-2026-12-18-domestic-only",
  topic: "Gross domestic debt — CBK 18 December 2026 only",
  asOf: "2026-12-18",
  rightId: cbkDec18,
  basisNote: "No same-date Treasury bulletin extract is registered for this CBK weekly observation; it remains one-source-only.",
});
const pdmoFy = findRecord(
  (r) => r.series === "pdmo-total-debt-financial-year" && r.period === "FY 2025/26",
  "PDMO FY2025/26 total",
).id;
reconcile({
  id: "recon-pdmo-fy-2025-26-total-only",
  topic: "Total public debt — PDMO FY2025/26 only",
  rightId: pdmoFy,
  basisNote: "PDMO publishes a financial-year stock without a daily asOf; it is not paired with a month-end bulletin or assigned an estimated date.",
});

// ---------------------------------------------------------------------------
// Metadata and fail-hard output. Nothing is written until every parser and
// reconciliation assertion above has succeeded.
// ---------------------------------------------------------------------------
const sourceExtracts = [treasuryAugust, treasurySeptember, cbkWeekly, cbkMei, pdmoTotal, pdmoDomestic, pdmoExternal];
const meta = {
  domain: "debt",
  title: "Source-specific public debt and fiscal series — Treasury, PDMO and CBK",
  generatedAt: GENERATED_AT,
  lastUpdated: GENERATED_DATE,
  generatedBy: "kenya-county-data/ingestion/debt/fetch_debt_source_series.mjs",
  command: "npm run data:debt-source-series",
  recordCount: records.length,
  reconciliationCount: reconciliations.length,
  sources: sourceExtracts.map((extract) => ({
    publisher: extract.headers.publisher,
    title: extract.headers.source,
    url: extract.headers.url,
    reportDate: extract.headers.reportDate,
    updated: extract.headers.updated ?? null,
    extract: extract.extract,
  })),
  notes: [
    "Each observation keeps its published amount and unit. Treasury annex values remain Ksh millions; narrative, CBK, MEI and PDMO values remain Ksh billions or USD billions as published.",
    "Reconciliation differenceKshBillions is right minus left after explicit unit conversion. It is a comparison field, not a replacement value; no source is averaged or preferred.",
    `A difference with absolute value <= ${ROUNDING_TOLERANCE} KSh billion is labelled match as a published-rounding rule; larger differences are labelled material difference. The threshold is a comparison rule, not a correction.`,
    "A dash in a source is amount = null. In particular, the July FY2026/27 MEI grants value is null, not zero. Provisional flags come from the source's own fiscal-year or Table 10 markers.",
    "CBK Weekly Table 7's securities-only percentage subrows and Treasury Chart 2 category shares are retained as separate observations; Table 8's gross-domestic percentages are a different basis. CBK Weekly Table 9 uses different dates and nested/O-W rows; those rows are retained but never summed as independent sectors. MEI Table 7.1 classification rows are likewise not summed into another total.",
    "Treasury September Annex IV is headed 1 July–31 August 2026; it is not treated as a September flow. PDMO's domestic page has inconsistent holder date labels (headline Aug-26 versus holder section Jul-26), so no holder-date inference is made.",
    "The legacy public-debt.json dataset is unchanged. This register supplements it and does not silently inherit the old crosschecks status vocabulary.",
  ],
  reconciliationPolicy: {
    differenceDirection: "right minus left",
    comparisonUnit: "Ksh billions",
    roundingToleranceKshBillions: ROUNDING_TOLERANCE,
    statuses: [...RECONCILIATION_STATUSES],
    nullPolicy: "null means not published or not comparable; never estimate or interpolate",
  },
};
const payload = { _meta: meta, records, reconciliations };
// Validate the actual serialized payload as a final guard against accidental
// undefined fields or duplicate IDs before writing either artifact.
const serialized = JSON.stringify(payload);
const reparsed = JSON.parse(serialized);
if (reparsed.records.length !== records.length || reparsed.reconciliations.length !== reconciliations.length) fail("serialized output count mismatch");
if (new Set(reparsed.records.map((r) => r.id)).size !== records.length) fail("serialized output has duplicate record IDs");
if (new Set(reparsed.reconciliations.map((r) => r.id)).size !== reconciliations.length) fail("serialized output has duplicate reconciliation IDs");
for (const reconciliation of reparsed.reconciliations) {
  for (const side of [reconciliation.left, reconciliation.right]) {
    if (side && !reparsed.records.some((record) => record.id === side.observationId)) fail(`reconciliation ${reconciliation.id} references missing side`);
  }
}
mkdirSync(dirname(OUT_JSON), { recursive: true });
mkdirSync(dirname(OUT_TS), { recursive: true });
writeFileSync(OUT_JSON, `${JSON.stringify(payload, null, 2)}\n`);
const ts = `// ${OUT_JSON.replace(REPO + "/", "")} — source-specific debt/fiscal register.\n// GENERATED FILE — DO NOT EDIT BY HAND.\n// Regenerate with: npm run data:debt-source-series\n\nimport type { DebtReconciliationRecord, DebtSourceRecord } from "../lib/types";\n\nexport const DEBT_SOURCE_META = ${JSON.stringify(meta, null, 2)} as const;\n\nexport const DEBT_SOURCE_RECORDS: DebtSourceRecord[] = ${JSON.stringify(records, null, 2)};\n\nexport const DEBT_RECONCILIATIONS: DebtReconciliationRecord[] = ${JSON.stringify(reconciliations, null, 2)};\n`;
writeFileSync(OUT_TS, ts);
console.log(`debt source series: ${records.length} observations, ${reconciliations.length} reconciliations`);
const statusCounts = reconciliations.reduce((counts, r) => {
  counts[r.status] = (counts[r.status] ?? 0) + 1;
  return counts;
}, {});
console.log(`reconciliation statuses: ${JSON.stringify(statusCounts)}`);
console.log(`wrote ${OUT_JSON} and ${OUT_TS}`);
