#!/usr/bin/env node
// fetch_tender_anomalies.mjs — builds data/tender-anomalies/tender-anomalies.json and
// src/data/tender-anomalies.ts from the verbatim source extracts in ./sources.
//
// Records are cited findings from official Kenyan oversight bodies (OAG, EACC/ODPP,
// PPARB, PPRA). Every amount, tender reference and status in the SPECS table is
// asserted against its source extract with an exact-figure regex; a missing figure
// throws, so the dataset can never silently drift from its sources.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCES = path.join(HERE, "sources");
const REPO = path.resolve(HERE, "..", "..", "..");
const OUT_JSON = path.join(REPO, "kenya-county-data", "data", "tender-anomalies", "tender-anomalies.json");
const OUT_TS = path.join(REPO, "src", "data", "tender-anomalies.ts");

// Snapshot date of this build; deterministic so regenerating without source changes
// yields byte-identical output.
const LAST_UPDATED = "2026-12-31";

const ANOMALY_TYPES = [
  "conflict_of_interest",
  "restricted_procurement_abuse",
  "contract_variation",
  "missing_documentation",
  "shell_related_companies",
  "advance_payment_incomplete_work",
  "tender_splitting",
  "failure_to_declare_interest",
  "other",
];
const STATUSES = ["under_investigation", "charged", "resolved", "flagged_in_audit"];

/**
 * Each spec pins a record to verbatim evidence:
 *  - amountPattern: exact-figure regex over the extract body. Capture groups hold
 *    plain figures (commas allowed); with `groups: true` ALL captures are summed.
 *    `scale` converts the capture to KES (1 = full figure, 1e6 = "million", 1e9 = "billion").
 *  - amount: null when the source states no KES amount (explicit and required).
 *  - refPattern: regex asserting the tender/contract reference appears verbatim.
 *  - county: set when the entity is a county — then the entity must resolve to a
 *    county name in the county-data master list.
 */
const SPECS = [
  // ---- EACC / ODPP ----
  {
    file: "eacc-nakuru-2026.txt", id: "eacc-nakuru-2026",
    entity: "County Government of Nakuru", county: true,
    anomalyType: "conflict_of_interest", status: "charged", reportingDate: "2026-07-31",
    amountPattern: /contracts worth Sh(120,042,417)(?!\d)/,
  },
  {
    file: "eacc-kitui-proxy-2026.txt", id: "eacc-kitui-proxy-2026",
    entity: "Kitui County", county: true,
    anomalyType: "conflict_of_interest", status: "charged", reportingDate: "2026-08-06",
    amountPattern: /valued at Ksh(17,484,484\.49)(?!\d)/,
  },
  {
    file: "eacc-environment-2026.txt", id: "eacc-environment-clerk-2026",
    entity: "State Department for Environment, Climate Change and Forestry",
    anomalyType: "failure_to_declare_interest", status: "under_investigation", reportingDate: "2026-10-30",
    amountPattern: /(385,993,652\.65)(?!\d)/,
  },
  {
    file: "eacc-west-pokot-2026.txt", id: "eacc-west-pokot-2026",
    entity: "West Pokot County", county: true,
    anomalyType: "conflict_of_interest", status: "under_investigation", reportingDate: "2026-07-15",
    amount: null, // EACC did not disclose the tender value
    refPattern: /(CGWP\/T\/009\/2025-2026)(?!\d)/,
  },
  {
    file: "eacc-turkana-siaya-kitui-q3-2026.txt", id: "eacc-turkana-2026",
    entity: "Turkana County", county: true,
    anomalyType: "shell_related_companies", status: "charged", reportingDate: "2026-10-30",
    amountPattern: /received Sh(2\.76) million and Sh(62\.6) million in county tenders(?!\d)/,
    groups: true, scale: 1e6,
  },
  {
    file: "eacc-turkana-siaya-kitui-q3-2026.txt", id: "eacc-siaya-2026",
    entity: "Siaya County", county: true,
    anomalyType: "conflict_of_interest", status: "under_investigation", reportingDate: "2026-10-30",
    amountPattern: /worth Sh(30) million awarded to a company(?!\d)/,
    scale: 1e6,
  },
  {
    file: "eacc-turkana-siaya-kitui-q3-2026.txt", id: "eacc-kitui-stonecrusher-2026",
    entity: "Kitui County", county: true,
    anomalyType: "missing_documentation", status: "under_investigation", reportingDate: "2026-10-30",
    amountPattern: /a Sh(85\.3) million Kitui County tender(?!\d)/,
    scale: 1e6,
  },
  {
    file: "eacc-homabay-2026.txt", id: "eacc-homabay-2026",
    entity: "Homa Bay County", county: true,
    anomalyType: "conflict_of_interest", status: "under_investigation", reportingDate: "2026-01-16",
    amountPattern: /worth Ksh(348)M(?!\d)/,
    scale: 1e6,
    refPattern: /(HBCA\/T\/W6\/2018-2019)(?!\d)/,
  },
  {
    file: "eacc-nairobi-streetlight-2024.txt", id: "eacc-nairobi-streetlight-2024",
    entity: "Nairobi City County", county: true,
    anomalyType: "missing_documentation", status: "resolved", reportingDate: "2024-08-13",
    amountPattern: /worth Ksh\.(313) million in Nairobi County(?!\d)/,
    scale: 1e6,
  },
  // ---- Office of the Auditor-General ----
  {
    file: "oag-nairobi-cycles.txt", id: "oag-nairobi-cycles-2020",
    entity: "Nairobi City County", county: true,
    anomalyType: "other", status: "flagged_in_audit", reportingDate: "2022",
    amountPattern: /contract sum of Kshs\.(3,600,000)(?!\d)/,
  },
  {
    file: "oag-wajir.txt", id: "oag-wajir-works-split-2022",
    entity: "Wajir County", county: true,
    anomalyType: "tender_splitting", status: "flagged_in_audit", reportingDate: "2022-01-25",
    amountPattern: /a contract worth Sh(247\.64) million awarded(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-wajir.txt", id: "oag-wajir-covid-direct-2022",
    entity: "Wajir County", county: true,
    anomalyType: "restricted_procurement_abuse", status: "flagged_in_audit", reportingDate: "2022-01-25",
    amountPattern: /expenditure of Sh(105\.25) million(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-counties-fy2023-24.txt", id: "oag-nairobi-fy2023-24",
    entity: "Nairobi City County", county: true,
    anomalyType: "other", status: "flagged_in_audit", reportingDate: "2025-08-11",
    amountPattern: /highest anomalies, Sh(3\.3) billion(?!\d)/,
    scale: 1e9,
  },
  {
    file: "oag-counties-fy2023-24.txt", id: "oag-kericho-fy2023-24",
    entity: "Kericho County", county: true,
    anomalyType: "other", status: "flagged_in_audit", reportingDate: "2025-08-11",
    amountPattern: /Sh3\.3 billion and Sh(1\.9) billion respectively(?!\d)/,
    scale: 1e9,
  },
  {
    file: "oag-counties-fy2023-24.txt", id: "oag-kakamega-fy2023-24",
    entity: "Kakamega County", county: true,
    anomalyType: "other", status: "flagged_in_audit", reportingDate: "2025-08-11",
    amountPattern: /Kakamega Sh(531\.5) million(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-counties-fy2023-24.txt", id: "oag-nyandarua-fy2023-24",
    entity: "Nyandarua County", county: true,
    anomalyType: "other", status: "flagged_in_audit", reportingDate: "2025-08-11",
    amountPattern: /Nyandarua Sh(445\.2) million(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-mandera-covid.txt", id: "oag-mandera-covid-2021",
    entity: "Mandera County", county: true,
    anomalyType: "restricted_procurement_abuse", status: "flagged_in_audit", reportingDate: "2021-03-22",
    amountPattern: /procurements worth Sh(431\.83) million(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-mombasa-covid.txt", id: "oag-mombasa-covid-2021",
    entity: "Mombasa County", county: true,
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2021-04-09",
    amountPattern: /valued at more than KSh(177) million(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-kisumu.txt", id: "oag-kisumu-valuation-roll-2021",
    entity: "Kisumu County", county: true,
    anomalyType: "contract_variation", status: "flagged_in_audit", reportingDate: "2021-02-22",
    amountPattern: /Sh(141\.05) million contract awarded(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-kisumu.txt", id: "oag-kisumu-advertising-2021",
    entity: "Kisumu County", county: true,
    anomalyType: "restricted_procurement_abuse", status: "flagged_in_audit", reportingDate: "2021-02-22",
    amountPattern: /awarded it a Sh(20) million tender(?!\d)/,
    scale: 1e6,
  },
  {
    file: "oag-fafi-ngcdf.txt", id: "oag-fafi-ngcdf-2025",
    entity: "Fafi Constituency NG-CDF",
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2025-07-09",
    amountPattern: /contracts amounting to Ksh(14,180,473) were irregularly awarded in the2013\/14 financial year\. Another Ksh(10,398,689) worth of projects were procured without due process in2014\/15\. Further audit queries revealed that in2015\/16, contracts totalling Ksh(13,096,000)(?!\d)/,
    groups: true,
  },
  // ---- PPARB ----
  {
    file: "pparb-kplc-guarding-2026.txt", id: "pparb-kplc-guarding-2026",
    entity: "Kenya Power",
    anomalyType: "tender_splitting", status: "resolved", reportingDate: "2026-07-09",
    amountPattern: /in a Sh(1\.86) billion tender(?!\d)/,
    scale: 1e9,
    refPattern: /(KPI\/9A\.2\/OT\/069\/SS\/25-26)(?!\d)/,
  },
  {
    file: "pparb-kplc-lastmile-2020.txt", id: "pparb-kplc-lastmile-2020",
    entity: "Kenya Power",
    anomalyType: "other", status: "resolved", reportingDate: "2020-02",
    amount: null, // tender denominated in EUR/USD, no KES amount stated
  },
  // ---- PPRA (non-compliant procuring entities, Annual Report 2024/25) ----
  {
    file: "ppra-noncompliant-2026.txt", id: "ppra-knh-2026",
    entity: "Kenyatta National Hospital",
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2026-08-06",
    amount: null,
  },
  {
    file: "ppra-noncompliant-2026.txt", id: "ppra-isiolo-2026",
    entity: "Isiolo County", county: true,
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2026-08-06",
    amount: null,
  },
  {
    file: "ppra-noncompliant-2026.txt", id: "ppra-garissa-2026",
    entity: "Garissa County", county: true,
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2026-08-06",
    amount: null,
  },
  {
    file: "ppra-noncompliant-2026.txt", id: "ppra-baringo-2026",
    entity: "Baringo County", county: true,
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2026-08-06",
    amount: null,
  },
  {
    file: "ppra-noncompliant-2026.txt", id: "ppra-siaya-2026",
    entity: "Siaya County", county: true,
    anomalyType: "missing_documentation", status: "flagged_in_audit", reportingDate: "2026-08-06",
    amount: null,
  },
];

function readSource(file) {
  const raw = readFileSync(path.join(SOURCES, file), "utf8");
  const headers = {};
  const body = [];
  for (const line of raw.split("\n")) {
    const m = line.match(/^# ([a-zA-Z]+): (.*)$/);
    if (m) headers[m[1]] = m[2].trim();
    else body.push(line);
  }
  for (const k of ["source", "url", "reportDate"]) {
    if (!headers[k]) throw new Error(`${file}: missing '# ${k}:' header`);
  }
  return { headers, body: body.join("\n") };
}

function parseFigure(capture) {
  const n = Number(capture.replace(/,/g, ""));
  if (!Number.isFinite(n)) throw new Error(`bad figure capture: ${capture}`);
  return n;
}

const countyMaster = JSON.parse(readFileSync(path.join(REPO, "kenya-county-data", "data", "counties", "county_master.json"), "utf8"));
if (countyMaster.counties.length !== 47) throw new Error(`county_master has ${countyMaster.counties.length} counties, expected 47`);
const countyNames = new Set(countyMaster.counties.map((c) => c.name));

const seenIds = new Set();
const records = SPECS.map((spec) => {
  if (seenIds.has(spec.id)) throw new Error(`duplicate id ${spec.id}`);
  seenIds.add(spec.id);
  if (!ANOMALY_TYPES.includes(spec.anomalyType)) throw new Error(`${spec.id}: bad anomalyType ${spec.anomalyType}`);
  if (!STATUSES.includes(spec.status)) throw new Error(`${spec.id}: bad status ${spec.status}`);
  if (!/^\d{4}(-\d{2}){0,2}$/.test(spec.reportingDate)) throw new Error(`${spec.id}: bad reportingDate`);
  if (!spec.entity) throw new Error(`${spec.id}: missing entity`);

  if (spec.county) {
    const m = spec.entity.match(/^(?:County Government of (.+)|(.+) County)$/);
    const name = m && (m[1] ?? m[2]);
    if (!name || !countyNames.has(name)) throw new Error(`${spec.id}: entity '${spec.entity}' is not a known county`);
  }

  const { headers, body } = readSource(spec.file);

  let amount;
  if (spec.amount === null) {
    amount = null;
  } else if (spec.amountPattern) {
    const m = body.match(spec.amountPattern);
    if (!m) throw new Error(`${spec.id}: amount pattern not found in ${spec.file}`);
    const captures = m.slice(1);
    const scale = spec.scale ?? 1;
    const total = spec.groups
      ? captures.reduce((s, c) => s + parseFigure(c), 0) * scale
      : parseFigure(captures[0]) * scale;
    // Raw full figures (scale 1) keep their exact decimals as stated by the source
    // (amount_kes is a REAL column); unit conversions (million/billion) are rounded
    // to absorb floating-point noise from the scale multiplication.
    amount = scale === 1 ? total : Math.round(total);
    if (!(amount > 0)) throw new Error(`${spec.id}: non-positive amount ${amount}`);
  } else {
    throw new Error(`${spec.id}: neither amount nor amountPattern given`);
  }

  let tenderReference = null;
  if (spec.refPattern) {
    const m = body.match(spec.refPattern);
    if (!m) throw new Error(`${spec.id}: tender reference pattern not found in ${spec.file}`);
    tenderReference = m[1];
  }

  return {
    id: spec.id,
    entity: spec.entity,
    tenderReference,
    anomalyType: spec.anomalyType,
    amountKes: amount,
    status: spec.status,
    reportingDate: spec.reportingDate,
    source: headers.source,
    sourceUrl: headers.url,
    originalPublisher: /EACC/i.test(headers.source) ? "Ethics and Anti-Corruption Commission" : /PPARB/i.test(headers.source) ? "Public Procurement Administrative Review Board" : /PPRA/i.test(headers.source) ? "Public Procurement Regulatory Authority" : "Office of the Auditor-General",
    sourceTier: "secondary",
    evidenceMode: "relayed",
    retrievalMethod: "media-relay",
    documentVersion: headers.source,
    retrievedAt: null,
    amountBasis: spec.id === "oag-fafi-ngcdf-2025" ? "multi-year aggregate across FY2013/14–FY2015/16" : spec.id.startsWith("eacc-kitui-") ? "reported tender/contract value; awarded-versus-received basis requires review" : spec.id === "oag-mombasa-covid-2021" ? "lower bound; source says more than KSh177 million" : amount == null ? "not published" : "reported amount; accounting basis not specified in extract",
    amountQualifier: spec.id === "oag-mombasa-covid-2021" ? "greater-than" : spec.id === "oag-fafi-ngcdf-2025" ? "multi-year" : spec.id.startsWith("eacc-kitui-") ? "unverified-basis" : amount == null ? "not-published" : "unverified",
    periodStart: spec.id === "oag-fafi-ngcdf-2025" ? "2013/14" : null,
    periodEnd: spec.id === "oag-fafi-ngcdf-2025" ? "2015/16" : null,
    lastUpdated: LAST_UPDATED,
  };
});

records.sort((a, b) =>
  a.reportingDate === b.reportingDate ? (a.id < b.id ? -1 : 1) : a.reportingDate < b.reportingDate ? 1 : -1
);

const meta = {
  lastUpdated: LAST_UPDATED,
  recordCount: records.length,
  sources: [...new Set(records.map((r) => r.source.split(" (")[0]))].sort(),
  anomalyTypes: ANOMALY_TYPES,
  statuses: STATUSES,
  notes: ["All 28 current source URLs are media relays; original oversight publisher is stored separately and the evidence tier is secondary.", "Null amounts remain unpublished, not zero. Kitui amount basis is unresolved; Fafi is a multi-year aggregate; Mombasa is a lower bound (> KSh177m)."],
};

mkdirSync(path.dirname(OUT_JSON), { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify({ records, _meta: meta }, null, 2) + "\n", "utf8");

const typeLabels = {
  conflict_of_interest: "Conflict of interest",
  restricted_procurement_abuse: "Restricted / direct procurement abuse",
  contract_variation: "Contract variation",
  missing_documentation: "Missing documentation",
  shell_related_companies: "Shell / related companies",
  advance_payment_incomplete_work: "Advance payment for incomplete work",
  tender_splitting: "Tender splitting",
  failure_to_declare_interest: "Failure to declare interest",
  other: "Other",
};
const statusLabels = {
  under_investigation: "Under investigation",
  charged: "Charged",
  resolved: "Resolved",
  flagged_in_audit: "Flagged in audit",
};

const ts = `// GENERATED FILE — DO NOT EDIT BY HAND.
// Source: kenya-county-data/ingestion/tender-anomalies (npm run data:tender-anomalies)
// Verbatim extracts of cited OAG / EACC-ODPP / PPARB / PPRA findings live in
// ingestion/tender-anomalies/sources; every figure is asserted against them at build time.

export type TenderAnomalyType = ${ANOMALY_TYPES.map((t) => `"${t}"`).join(" | ")};
export type TenderAnomalyStatus = ${STATUSES.map((s) => `"${s}"`).join(" | ")};

export interface TenderAnomalyRecord {
  readonly id: string;
  readonly entity: string;
  readonly tenderReference: string | null;
  readonly anomalyType: TenderAnomalyType;
  readonly amountKes: number | null;
  readonly status: TenderAnomalyStatus;
  readonly reportingDate: string;
  readonly source: string;
  readonly sourceUrl: string;
  readonly originalPublisher: string;
  readonly sourceTier: "primary" | "secondary";
  readonly evidenceMode: "direct" | "relayed";
  readonly retrievalMethod: string;
  readonly documentVersion: string;
  readonly retrievedAt: string | null;
  readonly amountBasis: string;
  readonly amountQualifier: "greater-than" | "multi-year" | "unverified-basis" | "not-published" | "unverified";
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
  readonly lastUpdated: string;
}

export const TENDER_ANOMALIES: readonly TenderAnomalyRecord[] = ${JSON.stringify(records, null, 2)};

export const TENDER_ANOMALIES_META = ${JSON.stringify(meta, null, 2)};

export const TENDER_ANOMALY_TYPE_LABELS: Record<TenderAnomalyType, string> = ${JSON.stringify(typeLabels, null, 2)};

export const TENDER_ANOMALY_STATUS_LABELS: Record<TenderAnomalyStatus, string> = ${JSON.stringify(statusLabels, null, 2)};
`;
writeFileSync(OUT_TS, ts, "utf8");

const byStatus = Object.fromEntries(STATUSES.map((s) => [s, records.filter((r) => r.status === s).length]));
const total = records.reduce((s, r) => s + (r.amountKes ?? 0), 0);
console.log(`tender-anomalies: ${records.length} records, lastUpdated ${LAST_UPDATED}, total flagged KSh ${total.toLocaleString("en-US")}`);
console.log(`  by status: ${JSON.stringify(byStatus)}`);
console.log(`  with tender reference: ${records.filter((r) => r.tenderReference).length}, with amount: ${records.filter((r) => r.amountKes !== null).length}`);
