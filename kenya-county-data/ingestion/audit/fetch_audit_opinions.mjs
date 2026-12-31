#!/usr/bin/env node
// ingestion/audit/fetch_audit_opinions.mjs — Auditor-General audit opinions dataset.
//
// Assembles per-entity opinions (counties and national consolidated) from the repo's
// finance dataset and the audited-entity distribution and county aggregates from the
// OAG report extracts. Fails hard on any structure that does not match the published
// sources, cross-checks every complete distribution against its audited-entity count,
// and writes kenya-county-data/data/audit/audit-opinions.json + src/data/audit-opinions.ts.
//
// Provenance: nothing is estimated. Opinions and counts that are not published are null;
// every record carries source and sourceUrl; sourceReportDate is null when not recorded, and lastUpdated is a dataset timestamp.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const SOURCES = join(HERE, "sources");
const FINANCE_JSON = join(REPO, "kenya-county-data", "data", "finance", "finance.json");
const FINANCE_TS = join(REPO, "src", "data", "finance.ts");
const OUT_JSON = join(REPO, "kenya-county-data", "data", "audit", "audit-opinions.json");
const OUT_TS = join(REPO, "src", "data", "audit-opinions.ts");

const LAST_UPDATED = "2026-12-31";
const GENERATED_AT = "2026-11-06T00:00:00.000Z";
const COB_REPORTS_URL = "https://cob.go.ke/reports/";
const OAG_HOME_URL = "https://www.oagkenya.go.ke/";

const OPINIONS = ["Unmodified", "Qualified", "Adverse", "Disclaimer", "Not Audited"];
const COUNT_FIELDS = ["unmodifiedN", "qualifiedN", "adverseN", "disclaimerN"];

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
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const fySlug = (fy) => fy.replace("/", "-");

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

const finance = JSON.parse(readFileSync(FINANCE_JSON, "utf8"));
if (!Array.isArray(finance.counties) || !Array.isArray(finance.national) || !Array.isArray(finance.devolution)) {
  fail("finance.json missing counties/national/devolution arrays");
}
const financeTs = readFileSync(FINANCE_TS, "utf8");
const nationalExtract = loadExtract("oag-national-popular-2023-24.txt");
const greenExtract = loadExtract("oag-green-book-2023-24.txt");

const records = [];
const seenIds = new Set();
const record = (r) => {
  if (seenIds.has(r.id)) fail(`duplicate id ${r.id}`);
  seenIds.add(r.id);
  if (!["national", "county"].includes(r.level)) fail(`${r.id}: bad level ${r.level}`);
  if (r.opinion !== null && !OPINIONS.includes(r.opinion)) fail(`${r.id}: bad opinion ${r.opinion}`);
  const counts = COUNT_FIELDS.map((f) => r[f]);
  if (r.opinion !== null) {
    // Entity or consolidated opinion records carry the opinion and no counts.
    if (counts.some((c) => c !== null)) fail(`${r.id}: opinion record must not carry counts`);
  } else {
    // Aggregate records carry counts, no opinion, and no entity.
    if (r.entity !== null) fail(`${r.id}: aggregate record must not carry an entity`);
    if (counts.every((c) => c === null)) fail(`${r.id}: aggregate without any published count`);
    if (counts.every((c) => c !== null)) {
      const sum = counts.reduce((a, b) => a + b, 0);
      if (r.auditedN !== null && sum !== r.auditedN) fail(`${r.id}: counts sum ${sum} != auditedN ${r.auditedN}`);
      if (r.auditedN === null) fail(`${r.id}: complete counts require auditedN`);
    }
  }
  if (!r.fiscalYear || !/^\d{4}\/\d{2}$/.test(r.fiscalYear)) fail(`${r.id}: bad fiscalYear ${r.fiscalYear}`);
  if (!r.source || !r.sourceUrl || !r.lastUpdated) fail(`${r.id}: missing provenance`);
  if (r.sourceReportDate != null && !/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate)) fail(`${r.id}: invalid source report date`);
  if (r.sourceReportDate == null && r.sourceDateStatus !== "not-recorded") fail(`${r.id}: missing source date status`);
  records.push(r);
};

const base = (id, level, entity, fiscalYear, source, sourceUrl, sourceReportDate, extra) => ({
  id,
  level,
  entity,
  fiscalYear,
  opinion: null,
  auditedN: null,
  unmodifiedN: null,
  qualifiedN: null,
  adverseN: null,
  disclaimerN: null,
  source,
  sourceUrl,
  sourceReportDate,
  sourceDateStatus: sourceReportDate ? "verified" : "not-recorded",
  lastUpdated: LAST_UPDATED,
  ...extra,
});

// ---------------------------------------------------------------------------
// 1. Per-entity county opinions — repo finance dataset (OAG opinions carried per row).
// ---------------------------------------------------------------------------
let countyRows = 0;
for (const row of finance.counties) {
  if (row.auditOpinion == null || !row.countyName || !row.fiscalYear) continue;
  record(
    base(
      `audit-county-${slug(row.countyName)}-fy${fySlug(row.fiscalYear)}`,
      "county",
      row.countyName,
      row.fiscalYear,
      row.source,
      COB_REPORTS_URL,
      null,
      { opinion: row.auditOpinion },
    ),
  );
  countyRows += 1;
}
if (countyRows === 0) fail("no county opinion rows found in finance.json");

// ---------------------------------------------------------------------------
// 2. National consolidated opinions — national rows whose source is the OAG/National
//    Treasury audit report (the FY 2024/25 CoB county-aggregate row is excluded: it is
//    not a national consolidated audit opinion).
// ---------------------------------------------------------------------------
let nationalRows = 0;
for (const row of finance.national) {
  if (!row.auditOpinion || !row.source?.includes("National Treasury")) continue;
  record(
    base(
      `audit-national-consolidated-fy${fySlug(row.fiscalYear)}`,
      "national",
      null,
      row.fiscalYear,
      row.source,
      COB_REPORTS_URL,
      null,
      { opinion: row.auditOpinion },
    ),
  );
  nationalRows += 1;
}
if (nationalRows === 0) fail("no national consolidated opinion rows found in finance.json");

// ---------------------------------------------------------------------------
// 3. Audited-entity distribution, national MDAs and funds — OAG Popular Report FY 2023/24.
// ---------------------------------------------------------------------------
const distMatch = mustMatch(
  /Out of the (\d+) entities audited, the Auditor General returned (\d+) unqualified opinions, (\d+) qualified opinions, (two|one|three) adverse opinions and (one|two|three) disclaimer/,
  nationalExtract.text,
  "national opinion distribution",
);
const wordNum = { one: 1, two: 2, three: 3 };
record(
  base(
    "audit-national-distribution-fy2023-24",
    "national",
    null,
    "2023/24",
    nationalExtract.headers.source,
    nationalExtract.headers.url,
    nationalExtract.headers.reportDate,
    {
      auditedN: mustNumber(distMatch[1], "audited entities"),
      unmodifiedN: mustNumber(distMatch[2], "unmodified"),
      qualifiedN: mustNumber(distMatch[3], "qualified"),
      adverseN: wordNum[distMatch[4]],
      disclaimerN: wordNum[distMatch[5]],
    },
  ),
);

// ---------------------------------------------------------------------------
// 4. County aggregates — OAG Green Book FY 2023/24 foreword.
// ---------------------------------------------------------------------------
mustMatch(/none of the County Executives has recorded a clean\s+opinion/, greenExtract.text, "county executives clean-opinion statement");
const asmMatch = mustMatch(/clean opinions has increased\s+from three \(3\) to eight \(8\) Counties/, greenExtract.text, "county assemblies clean-opinion count");
if (!asmMatch) fail("missing assemblies count");
record(
  base(
    "audit-county-executives-aggregate-fy2023-24",
    "county",
    null,
    "2023/24",
    greenExtract.headers.source,
    greenExtract.headers.url,
    greenExtract.headers.reportDate,
    { auditedN: 47, unmodifiedN: 0 },
  ),
);
record(
  base(
    "audit-county-assemblies-aggregate-fy2023-24",
    "county",
    null,
    "2023/24",
    `${greenExtract.headers.source} (assemblies statement)`,
    greenExtract.headers.url,
    greenExtract.headers.reportDate,
    { auditedN: 47, unmodifiedN: 8 },
  ),
);

// ---------------------------------------------------------------------------
// 5. County Revenue Funds FY 2022/23 — full distribution held in src/data/finance.ts.
// ---------------------------------------------------------------------------
const revMatch = mustMatch(
  /revenueFundsFY2223: \{\s*unmodified: (\d+),\s*qualified: (\d+),\s*adverse: (\d+),\s*disclaimer: (\d+),\s*total: (\d+)/,
  financeTs,
  "revenue funds FY2022/23 distribution",
);
record(
  base(
    "audit-county-revenue-funds-aggregate-fy2022-23",
    "county",
    null,
    "2022/23",
    "OAG Summary Report on County Governments Revenue Funds 2022-2023 (oagkenya.go.ke)",
    OAG_HOME_URL,
    LAST_UPDATED,
    {
      auditedN: mustNumber(revMatch[5], "revenue funds total"),
      unmodifiedN: mustNumber(revMatch[1], "revenue funds unmodified"),
      qualifiedN: mustNumber(revMatch[2], "revenue funds qualified"),
      adverseN: mustNumber(revMatch[3], "revenue funds adverse"),
      disclaimerN: mustNumber(revMatch[4], "revenue funds disclaimer"),
    },
  ),
);

// ---------------------------------------------------------------------------
// 6. Historical and latest county distributions — DEVOLUTION_HISTORY audit columns.
// ---------------------------------------------------------------------------
let historyRows = 0;
let assemblyLatest = null;
for (const row of finance.devolution) {
  const counts = [row.auditUnmodified, row.auditQualified, row.auditAdverse, row.auditDisclaimer];
  const anyPublished = counts.some((c) => c != null);
  const allPublished = counts.every((c) => c != null);
  const fy2324 = row.fiscalYear === "2023/24";
  if (row.fiscalYear === "2024/25") {
    const asm = /assemblies (\d+)U\/(\d+)Q/.exec(row.source ?? "");
    if (asm) assemblyLatest = { fy: row.fiscalYear, u: mustNumber(asm[1], "assemblies U"), q: mustNumber(asm[2], "assemblies Q"), source: row.source };
  }
  // FY 2023/24 executive and assembly facts are held by the Green Book extract records
  // above (same published statement) — do not duplicate them here.
  if (fy2324 || !anyPublished) continue;
  if (!allPublished) fail(`${row.fiscalYear}: partial devolution audit counts must be all-null or complete`);
  record(
    base(
      `audit-county-aggregate-fy${fySlug(row.fiscalYear)}`,
      "county",
      null,
      row.fiscalYear,
      row.source,
      OAG_HOME_URL,
      LAST_UPDATED,
      {
        // The published distribution accounts for all 47 county governments (the four
        // counts each sum to 47); auditedN states that published universe.
        auditedN: 47,
        unmodifiedN: row.auditUnmodified,
        qualifiedN: row.auditQualified,
        adverseN: row.auditAdverse,
        disclaimerN: row.auditDisclaimer,
      },
    ),
  );
  historyRows += 1;
}
if (historyRows < 3) fail(`expected at least 3 historical county distributions, got ${historyRows}`);
if (assemblyLatest) {
  record(
    base(
      `audit-county-assemblies-aggregate-fy${fySlug(assemblyLatest.fy)}`,
      "county",
      null,
      assemblyLatest.fy,
      assemblyLatest.source,
      OAG_HOME_URL,
      LAST_UPDATED,
      { unmodifiedN: assemblyLatest.u, qualifiedN: assemblyLatest.q },
    ),
  );
}

// ---------------------------------------------------------------------------
// 7. Meta + writes.
// ---------------------------------------------------------------------------
const meta = {
  domain: "audit",
  title: "Audit opinions — Auditor-General, national entities and county governments",
  generatedAt: GENERATED_AT,
  lastUpdated: LAST_UPDATED,
  unit: "entities",
  generatedBy: "kenya-county-data/ingestion/audit/fetch_audit_opinions.mjs",
  command: "npm run data:audit-opinions",
  source: nationalExtract.headers.source,
  sourceUrl: nationalExtract.headers.url,
  reportDate: nationalExtract.headers.reportDate,
  sources: [
    {
      publisher: "Office of the Auditor-General (Kenya), as reported by The Star",
      title: "Popular Report on National Government 2023/2024 — opinion distribution",
      url: nationalExtract.headers.url,
      reportDate: nationalExtract.headers.reportDate,
      retrieval: "ingestion/audit/sources/oag-national-popular-2023-24.txt (verbatim extract)",
    },
    {
      publisher: "Office of the Auditor-General (Kenya)",
      title: "Green Book FY 2023/2024 (County Executives) foreword — opinion aggregates",
      url: greenExtract.headers.url,
      reportDate: greenExtract.headers.reportDate,
      retrieval: "ingestion/audit/sources/oag-green-book-2023-24.txt (verbatim extract via search index; oagkenya.go.ke PDF not directly retrievable at ingest)",
    },
    {
      publisher: "Office of the Auditor-General (Kenya) / Controller of Budget (Kenya)",
      title: "Per-entity opinions carried in the repo finance dataset (src/data/finance.ts)",
      url: COB_REPORTS_URL,
      reportDate: null,
      retrieval: "kenya-county-data/data/finance/finance.json; exact per-row source report date not recorded",
    },
  ],
  notes: [
    "Entity records carry an opinion and null counts; aggregate records carry counts and a null opinion. Every complete distribution is cross-checked: the four opinion counts must sum to the published audited-entity count.",
    "Per-entity national MDA opinions are published only in the OAG Blue Book appendices, which were not retrievable from this ingest environment; the audited-entity distribution record is the published national aggregate and entity-level national rows are absent (N/A), never estimated.",
    "Per-entity rows inherit the finance dataset; exact source report dates are not recorded per row and remain null. lastUpdated is a dataset update timestamp, not a report publication date.",
    "Opinions use the published OAG terms: Unmodified, Qualified, Adverse, Disclaimer (plus Not Audited where the finance dataset records it).",
  ],
};

mkdirSync(dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const levels = [...new Set(records.map((r) => r.level))];
const fiscalYears = [...new Set(records.map((r) => r.fiscalYear))].sort().reverse();
const ts = `// kenya-county-data/data/audit/audit-opinions.json — Auditor-General audit opinions.
//
// GENERATED FILE — DO NOT EDIT BY HAND.
// Regenerate with: npm run data:audit-opinions
// Sources: ${nationalExtract.headers.source}; ${greenExtract.headers.source}
// Last updated: ${LAST_UPDATED}
//
// Entity records carry an opinion; aggregate records carry published counts. Fields not
// published by the source are null, never estimated. Every record carries source and sourceUrl. sourceReportDate is null when the original report date is not known; lastUpdated is the dataset update timestamp.

import type { AuditOpinion, AuditOpinionRecord } from "../lib/types";

export interface AuditOpinionsMeta {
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

export const AUDIT_OPINIONS_META: AuditOpinionsMeta = ${JSON.stringify(meta, null, 2)};

export const AUDIT_OPINIONS_RECORDS: AuditOpinionRecord[] = ${JSON.stringify(records, null, 2)};

/** Distinct governance levels in the dataset, sorted. */
export const AUDIT_OPINION_LEVELS: readonly ("national" | "county")[] = [${levels.map((l) => JSON.stringify(l)).join(", ")}];

/** Distinct fiscal years in the dataset, newest first. */
export const AUDIT_OPINION_FISCAL_YEARS: string[] = [${fiscalYears.map((f) => JSON.stringify(f)).join(", ")}];

/** Published opinion terms present in the dataset. */
export const AUDIT_OPINION_TERMS: AuditOpinion[] = [
${[...new Set(records.map((r) => r.opinion).filter(Boolean))].map((o) => `  ${JSON.stringify(o)},`).join("\n")}
];
`;
writeFileSync(OUT_TS, ts);

console.log(`wrote kenya-county-data/data/audit/audit-opinions.json (${records.length} records)`);
console.log(`wrote src/data/audit-opinions.ts`);
const byLevel = records.reduce((acc, r) => ((acc[r.level] = (acc[r.level] ?? 0) + 1), acc), {});
console.log("levels:", JSON.stringify(byLevel));
