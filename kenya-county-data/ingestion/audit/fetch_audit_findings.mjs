#!/usr/bin/env node
// ingestion/audit/fetch_audit_findings.mjs — summarized Auditor-General report
// findings (official statements only, per county and national/report level).
//
// Assembles concise per-county and national summaries with key issues quoted
// quoted from cited OAG report extracts (direct or relayed; evidence mode is retained in output). This directory + the tender-anomalies OAG
// extracts). Nothing is invented: every summary fragment and every keyIssues
// quote is asserted against its extract at ingest (whitespace-normalised, so
// line-wrapped PDF/article text matches). fiscalYear stays null when the
// published extract does not state it. Opinions are NOT carried here — they
// live in the audit-opinions dataset and are joined only at display time.
//
// Outputs: kenya-county-data/data/audit/audit-findings.json
//          src/data/audit-findings.ts

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, "..", "..", "..");
const AUDIT_SOURCES = join(HERE, "sources");
const TA_SOURCES = join(REPO, "kenya-county-data", "ingestion", "tender-anomalies", "sources");
const OUT_JSON = join(REPO, "kenya-county-data", "data", "audit", "audit-findings.json");
const OUT_TS = join(REPO, "src", "data", "audit-findings.ts");

const LAST_UPDATED = "2026-12-31";
const GENERATED_AT = "2026-12-31T00:00:00.000Z";

const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
};
const norm = (s) => s.replace(/\s+/g, " ").trim();

function loadExtract(path) {
  if (!existsSync(path)) fail(`missing extract ${path}`);
  const text = readFileSync(path, "utf8");
  const headers = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^# (\w+): (.*)$/);
    if (m) headers[m[1]] = m[2];
  }
  for (const key of ["source", "url", "reportDate"]) {
    if (!headers[key]) fail(`${path}: missing '# ${key}:' header`);
  }
  return { text: norm(text), headers, raw: text };
}

// ---- extracts -------------------------------------------------------------
const xFull = loadExtract(join(AUDIT_SOURCES, "oag-counties-fy2023-24-full.txt"));
const xGreen = loadExtract(join(AUDIT_SOURCES, "oag-green-book-2023-24.txt"));
const xPopular = loadExtract(join(AUDIT_SOURCES, "oag-national-popular-2023-24.txt"));
const xKisumu = loadExtract(join(TA_SOURCES, "oag-kisumu.txt"));
const xMandera = loadExtract(join(TA_SOURCES, "oag-mandera-covid.txt"));
const xMombasa = loadExtract(join(TA_SOURCES, "oag-mombasa-covid.txt"));
const xNairobi = loadExtract(join(TA_SOURCES, "oag-nairobi-cycles.txt"));
const xWajir = loadExtract(join(TA_SOURCES, "oag-wajir.txt"));

// ---- county names (existence check for county-level records) ---------------
const master = JSON.parse(readFileSync(join(REPO, "kenya-county-data", "data", "counties", "county_master.json"), "utf8"));
const names = new Set(master.counties.map((c) => c.name));
if (master.counties.length !== 47) fail(`county_master has ${master.counties.length} counties`);

// ---- record SPECS ---------------------------------------------------------
// Each record: fragments[] must appear in its extract (asserted), summary must
// contain every fragment, keyIssues[] are verbatim quotes (asserted).
const Q = {
  // FY2023/24 County Executives audit (People Daily extract)
  xQuote1:
    "Review of the County Executives' procurement records revealed that thirty-two (32) County Executives had various procurement irregularities amounting to Sh10,094,695,416.",
  xQuote2:
    "Use of direct procurement method without qualifications contrary to Section 91 of the Public Procurement and Asset Disposal Act, 2015 which provides that open tendering shall be the preferred procurement method for procurement of goods, works and services.",
  xRanking:
    "The report ranks Governor Johnson Sakaja's Nairobi City County and Eric Mutai's Kericho County as the counties with highest anomalies, Sh3.3 billion and Sh1.9 billion respectively.",
  xLatePlans:
    "procurement plans for the financial year 2023/2024 were not submitted by the required deadline of June 30, as specified under Regulation 8 of the Public Procurement and Asset Disposal Regulations.",
  xRfq:
    "use of Request for Quotation to procure items was beyond the prescribed threshold of Sh3 million instead of open tender.",
  xCog:
    "another 23 county executives for making irregular contributions to the Council of Governors (CoG) amounting to Sh79.8 million, contrary to Section 37 of the Intergovernmental Relations Act, 2012.",
  // Green Book + Popular Report
  greenQuote:
    "However, none of the County Executives has recorded a clean opinion while the number of County Assemblies with clean opinions has increased from three (3) to eight (8) Counties.",
  popularQuote1:
    "Out of the 336 entities audited, the Auditor General returned 248 unqualified opinions, 85 qualified opinions, two adverse opinions and one disclaimer.",
  popularQuote2:
    "The report showed the government had outstanding bills amounting to Sh194.7 billion made up of Sh130.3 billion and Sh64.4 billion for MDAs and donor-funded projects, respectively.",
  // Per-county OAG extracts
  kisumu1: "The county executive, the report shows, has put some Sh78.56 million at risk of loss.",
  kisumu2: "The contract also varied along the way and the figure shot upwards by18 per cent against the15 per cent ceiling.",
  kisumu3: "The county hand-picked a local company and awarded it a Sh20 million tender for advertising and media branding.",
  kisumu4: "This is contrary to Section94 of the PPAD Act.",
  mandera1:
    "They include use of inappropriate procurement methods where the county dished out tenders through restricted tendering contrary to the law, irregular processes and unsupported expenditures.",
  mandera2:
    "In addition, the county undertook procurements worth Sh431.83 million without professional opinion from the county's head of procurement contrary to Section84(1) of the Public Procurement and Asset Disposal Act.",
  mandera3:
    "These procurement processes should have been done through open tender since the amounts involved were above the RFQ threshold",
  mombasa1:
    "Mombasa leads the six counties, with the audit identifying irregularities in the award of about30 tenders valued at more than KSh177 million.",
  mombasa2:
    "Irregularities in Mombasa include awarding tenders to ineligible bidders, giving medical allowances to non-medical staff, failure to notify bidders of the tender outcome and not inspecting purchased items.",
  mombasa3:
    "The audit further established that the company was awarded the contract in March2020 yet its tax compliance certificate had expired on January31.",
  nairobi1:
    "However, the same set of officers comprised the Tender Opening Committee, Tender Evaluation Committee and the Inspection and Acceptance Committee, contrary to Section78(1)b of the Public Procurement and Asset Disposal Act,2015.",
  nairobi2:
    "Further, the lowest bidder at Kshs.1,950,000 was disqualified for, reportedly, not submitting tender security valid for120 days.",
  wajir1: "Gathungu cited a contract worth Sh247.64 million awarded for procurement of works, goods and services.",
  wajir2: "It was not noted that works of similar nature within the same project locality were split and awarded to different contractors and in some instances to the same contractor",
  wajir3: "This was a clear indication that the suppliers had no qualification and experience to supply the stores",
};

// FY2023/24 named counties: entity -> published amount fragment (verbatim).
const FY2324_AMOUNTS = [
  ["Nairobi City", "Sh3.3 billion", true],
  ["Kericho", "Sh1.9 billion", true],
  ["Kakamega", "Kakamega Sh531.5 million", false],
  ["Nyandarua", "Nyandarua445.2 million", false],
  ["Kisii", "Kisii364.1 million", false],
  ["Migori", "Migori338.8 million", false],
  ["Samburu", "Samburu335.3 million", false],
  ["Machakos", "Machakos292.4 million", false],
  ["Narok", "Narok273.4 million", false],
  ["Kiambu", "Kiambu271.4 million", false],
  ["Kilifi", "Kilifi243 million", false],
  ["West Pokot", "West Pokot232 million", false],
  ["Uasin Gishu", "Uasin Gishu225.5 million", false],
  ["Tana River", "Tana River200 million", false],
  ["Lamu", "Lamu169.9 million", false],
  ["Nandi", "Nandi109.9 million", false],
  ["Isiolo", "Isiolo104.4 million", false],
  ["Laikipia", "Laikipia94.4 million", false],
  ["Nyeri", "Nyeri76.7 million", false],
  ["Bomet", "Bomet65.8 million", false],
  ["Nakuru", "Nakuru51.6 million", false],
  ["Elgeyo-Marakwet", "Elgeyo Marakwet16.5 million", false],
  ["Wajir", "Wajir13.7 million", false],
];

const SPECS = [
  // ---- national / report-level summaries ----
  {
    id: "find-national-county-exec-fy2023-24",
    level: "national",
    entity: null,
    fiscalYear: "2023/24",
    extract: xFull,
    fragments: ["Sh10,094,695,416", "Sh3 million", "Sh79.8 million"],
    summary:
      "FY2023/24 County Executives audit: thirty-two County Executives had procurement irregularities totalling Sh10,094,695,416, alongside report-level findings on late procurement plans, RFQs beyond the Sh3 million threshold and irregular CoG contributions of Sh79.8 million by 23 county executives.",
    keyIssues: [Q.xQuote1, Q.xQuote2, Q.xLatePlans, Q.xRfq, Q.xCog],
  },
  {
    id: "find-national-greenbook-fy2023-24",
    level: "national",
    entity: null,
    fiscalYear: "2023/24",
    extract: xGreen,
    fragments: ["none of the County Executives has recorded a clean opinion"],
    summary:
      "Green Book FY2023/24: none of the County Executives has recorded a clean opinion, while County Assemblies with clean opinions rose from three to eight.",
    keyIssues: [Q.greenQuote],
  },
  {
    id: "find-national-popular-fy2023-24",
    level: "national",
    entity: null,
    fiscalYear: "2023/24",
    extract: xPopular,
    fragments: ["336 entities", "Sh194.7 billion"],
    summary:
      "Popular Report FY2023/24: of 336 entities audited — 248 unqualified opinions, 85 qualified, two adverse and one disclaimer; outstanding bills stood at Sh194.7 billion (MDAs Sh130.3 billion, donor-funded Sh64.4 billion).",
    keyIssues: [Q.popularQuote1, Q.popularQuote2],
  },
  // ---- FY2023/24 county records (named amounts) ----
  ...FY2324_AMOUNTS.map(([entity, fragment, isTop]) => ({
    id: `find-${entity.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-fy2023-24`,
    level: "county",
    entity,
    fiscalYear: "2023/24",
    extract: xFull,
    fragments: [fragment, "Sh10,094,695,416"],
    summary: isTop
      ? `Ranked among the counties with the highest anomalies in the FY2023/24 County Executives audit at ${fragment} (part of Sh10,094,695,416 across thirty-two County Executives).`
      : `Flagged in the FY2023/24 County Executives audit for procurement irregularities (${fragment}), part of Sh10,094,695,416 across thirty-two County Executives.`,
    keyIssues: isTop ? [Q.xRanking, Q.xQuote1, Q.xQuote2] : [Q.xQuote1, Q.xQuote2],
  })),
  // ---- older per-county OAG report findings ----
  {
    id: "find-kisumu-fy2018-19",
    level: "county",
    entity: "Kisumu",
    fiscalYear: "2018/19",
    extract: xKisumu,
    fragments: ["Sh78.56 million", "by18 per cent", "Sh20 million", "Section94 of the PPAD Act"],
    summary:
      "Valuation-roll contract put Sh78.56 million at risk of loss and varied by18 per cent against the15 per cent ceiling; a Sh20 million advertising tender was hand-picked to a firm outside the 26 prequalified suppliers (contrary to Section94 of the PPAD Act).",
    keyIssues: [Q.kisumu1, Q.kisumu2, Q.kisumu3, Q.kisumu4],
  },
  {
    id: "find-mandera-covid-special",
    level: "county",
    entity: "Mandera",
    fiscalYear: null,
    extract: xMandera,
    fragments: ["Sh480 million", "Sh431.83 million", "restricted tendering"],
    summary:
      "Covid-19 procurement of Sh480 million cited for restricted tendering contrary to the law, procurements worth Sh431.83 million above the RFQ threshold done without the head of procurement's professional opinion (Section84(1) PPADA), and unsupported expenditures.",
    keyIssues: [Q.mandera1, Q.mandera2, Q.mandera3],
  },
  {
    id: "find-mombasa-covid-special",
    level: "county",
    entity: "Mombasa",
    fiscalYear: null,
    extract: xMombasa,
    fragments: ["KSh177 million", "Seliyani Ventures Ltd", "KSh590,300", "medical allowances to non-medical staff"],
    summary:
      "About 30 tenders valued at more than KSh177 million flagged for irregularities including awards to ineligible bidders (Seliyani Ventures Ltd was awarded KSh590,300 with an expired tax compliance certificate), medical allowances to non-medical staff, and failure to notify bidders or inspect purchased items.",
    keyIssues: [Q.mombasa1, Q.mombasa2, Q.mombasa3],
  },
  {
    id: "find-nairobi-fy2019-20",
    level: "county",
    entity: "Nairobi City",
    fiscalYear: "2019/20",
    extract: xNairobi,
    fragments: ["Kshs.3,600,000", "Kshs.1,950,000", "Section78(1)b"],
    summary:
      "Ten motor cycles worth Kshs.3,600,000 were awarded with the same officers sitting on the Tender Opening, Evaluation and Inspection and Acceptance Committees (contrary to Section78(1)b of the PPADA 2015); the lowest bidder at Kshs.1,950,000 was disqualified.",
    keyIssues: [Q.nairobi1, Q.nairobi2],
  },
  {
    id: "find-wajir-fy2019-20",
    level: "county",
    entity: "Wajir",
    fiscalYear: "2019/20",
    extract: xWajir,
    fragments: ["Sh247.64 million", "Sh105.25 million", "no qualification and experience"],
    summary:
      "Contracts worth Sh247.64 million were split to keep them within the request-for-quotation threshold 'in order to defeat competition', and Covid-19 items worth Sh105.25 million were bought by direct procurement from suppliers that had no qualification and experience.",
    keyIssues: [Q.wajir1, Q.wajir2, Q.wajir3],
  },
];

// ---- assertions -----------------------------------------------------------
const records = [];
const seen = new Set();
for (const spec of SPECS) {
  if (seen.has(spec.id)) fail(`duplicate id ${spec.id}`);
  seen.add(spec.id);
  const body = spec.extract.text;
  if (spec.level === "county") {
    if (!spec.entity || !names.has(spec.entity)) fail(`${spec.id}: unknown county entity ${spec.entity}`);
  } else if (spec.entity !== null) {
    fail(`${spec.id}: national-level record must have entity null`);
  }
  if (spec.fiscalYear !== null && !/^\d{4}\/\d{2}$/.test(spec.fiscalYear)) {
    fail(`${spec.id}: bad fiscalYear ${spec.fiscalYear}`);
  }
  if (typeof spec.summary !== "string" || spec.summary.length < 40) {
    fail(`${spec.id}: summary too short — must restate only stated facts`);
  }
  for (const frag of spec.fragments) {
    if (!body.includes(norm(frag))) fail(`${spec.id}: fragment not in extract: "${frag}"`);
    if (!norm(spec.summary).includes(norm(frag))) fail(`${spec.id}: summary missing fragment: "${frag}"`);
  }
  if (!Array.isArray(spec.keyIssues) || spec.keyIssues.length < 1) fail(`${spec.id}: keyIssues required`);
  for (const q of spec.keyIssues) {
    if (!body.includes(norm(q))) fail(`${spec.id}: keyIssue not verbatim in extract: "${q.slice(0, 70)}..."`);
    if (q.length < 30) fail(`${spec.id}: keyIssue too short to be a finding`);
  }
  records.push({
    id: spec.id,
    level: spec.level,
    entity: spec.entity,
    fiscalYear: spec.fiscalYear,
    summary: spec.summary,
    keyIssues: spec.keyIssues,
    source: spec.extract.headers.source,
    sourceUrl: spec.extract.headers.url,
    sourceReportDate: spec.extract.headers.reportDate,
    originalPublisher: spec.extract.headers.url.includes("nairobiassembly.go.ke") ? "Nairobi City County Assembly" : "Office of the Auditor-General",
    sourceTier: /oagkenya\.go\.ke|nairobiassembly\.go\.ke/i.test(spec.extract.headers.url) ? "primary" : "secondary",
    evidenceMode: /oagkenya\.go\.ke|nairobiassembly\.go\.ke/i.test(spec.extract.headers.url) ? "direct" : "relayed",
    retrievalMethod: /oagkenya\.go\.ke|nairobiassembly\.go\.ke/i.test(spec.extract.headers.url) ? "official-document" : "media-relay",
    documentVersion: spec.extract.headers.source,
    retrievedAt: null,
    lastUpdated: LAST_UPDATED,
  });
}

const countyCount = new Set(records.filter((r) => r.level === "county").map((r) => r.entity)).size;
const nullFy = records.filter((r) => r.fiscalYear === null).length;
if (countyCount < 10) fail(`only ${countyCount} counties covered — expected the full FY2023/24 list`);

// ---- outputs --------------------------------------------------------------
mkdirSync(dirname(OUT_JSON), { recursive: true });
const meta = {
  domain: "audit-findings",
  title: "Summarized Auditor-General report findings — counties and national",
  generatedAt: GENERATED_AT,
  lastUpdated: LAST_UPDATED,
  generatedBy: "kenya-county-data/ingestion/audit/fetch_audit_findings.mjs",
  command: "npm run data:audit-findings",
  recordCount: records.length,
  countiesCovered: countyCount,
  sources: [...new Map(records.map((r) => [r.sourceUrl, { source: r.source, url: r.sourceUrl, reportDate: r.sourceReportDate }])).values()],
  notes: [
    "Summaries restate the cited extract; media-relayed extracts are secondary evidence and are not presented as direct official OAG documents.",
    "Repeated keyIssues phrases are shared themes from the extract, not independent county-specific confirmation.",
    "fiscalYear is null where the cited extract does not state it. Audit opinion types live in the separate audit-opinions dataset.",
    "Only counties with a sourced finding appear; absence is an explicit gap, not an estimate.",
  ],
};
writeFileSync(OUT_JSON, `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const ts = `// AUTO-GENERATED by kenya-county-data/ingestion/audit/fetch_audit_findings.mjs — do not edit by hand.
// Summarized Auditor-General findings with per-record direct/relayed evidence metadata. Regenerate: npm run data:audit-findings

export interface AuditFindingRecord {
  id: string;
  level: "national" | "county";
  /** County name for county-level findings; null for national / report-level summaries. */
  entity: string | null;
  /** null when the published extract does not state the fiscal year (never inferred). */
  fiscalYear: string | null;
  /** Concise summary restating only facts stated in the cited source. */
  summary: string;
  /** Quoted statements from the cited extract; evidenceMode distinguishes direct official documents from media relays. */
  keyIssues: string[];
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  originalPublisher: string;
  sourceTier: "primary" | "secondary";
  evidenceMode: "direct" | "relayed";
  retrievalMethod: string;
  documentVersion: string;
  retrievedAt: string | null;
  lastUpdated: string;
}

export const AUDIT_FINDINGS_META = ${JSON.stringify(meta, null, 2)} as const;

export const AUDIT_FINDINGS: AuditFindingRecord[] = ${JSON.stringify(records, null, 2)};
`;
writeFileSync(OUT_TS, ts);

console.log(`audit-findings: ${records.length} records written (${countyCount} counties, ${nullFy} with fiscalYear null)`);
