// Verification layer — source registry: one record per official / high-trust
// source category supported by the verified-data layer.
//
// Extracts: sources/*.txt (verbatim where figures are asserted).
// Outputs: kenya-county-data/data/verified-sources/verified-sources.json
//          src/data/verified-sources.ts
//
// Registry discipline (no estimates, no silent preference):
// - Exactly the eleven supported categories must be present (asserted below).
// - tier "primary" = official Kenyan source; "secondary" = World Bank / IMF
//   (cross-check only, never preferred over primary Kenyan sources).
// - status "figures-ingested" requires usedIn to be non-empty; status
//   "registered" means no figure has been asserted yet (explicit gap — never
//   estimated, e.g. CRB non-personal aggregates).
// - officialUrl values are asserted against the exact URLs verified at ingest.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");

const LAST_UPDATED = "2026-12-31";

const REQUIRED_CATEGORIES = [
  "cbk",
  "pdmo",
  "treasury",
  "cob",
  "oag",
  "eacc-odpp",
  "ppra-ppard",
  "knbs",
  "gazette",
  "crb",
  "wb-imf",
];

// Official URLs verified at ingest (search index / known REPORTS entries).
const EXPECTED_URLS = {
  cbk: "https://www.centralbank.go.ke/",
  pdmo: "https://pdmo.treasury.go.ke/external-debt",
  treasury: "https://www.treasury.go.ke/",
  cob: "https://cob.go.ke/reports/",
  oag: "https://www.oagkenya.go.ke/",
  "eacc-odpp": "https://eacc.go.ke/",
  "ppra-ppard": "https://ppra.go.ke/",
  knbs: "https://www.knbs.or.ke/",
  gazette: "https://kenyalaw.org/gazettes/",
  crb: "https://www.centralbank.go.ke/",
  "wb-imf": "https://www.worldbank.org/en/country/kenya",
};

const RETRIEVALS = new Set([
  "direct-fetch",
  "search-index",
  "via-published-report",
  "registered-only",
]);

const SOURCES = [
  {
    id: "cbk",
    category: "cbk",
    publisher: "Central Bank of Kenya",
    tier: "primary",
    officialUrl: "https://www.centralbank.go.ke/",
    retrieval: "search-index",
    status: "figures-ingested",
    usedIn: ["public-debt", "crosschecks"],
    notes:
      "Government Finance Statistics and Weekly Bulletin figures are asserted from the published text of CBK releases (search index of centralbank.go.ke and reports of it); the /public-debt/ path was not directly retrievable from the ingest environment — no figure is taken from an unasserted page.",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "pdmo",
    category: "pdmo",
    publisher: "Public Debt Management Office, The National Treasury",
    tier: "primary",
    officialUrl: "https://pdmo.treasury.go.ke/external-debt",
    retrieval: "search-index",
    status: "figures-ingested",
    usedIn: ["crosschecks"],
    notes:
      "Monthly external creditor table (Jul 2025 – Aug 2026, updated 30 Oct 2026) asserted verbatim for cross-checks; the direct fetch returned HTTP 500 at ingest, so figures come from the published page's search index.",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "treasury",
    category: "treasury",
    publisher: "The National Treasury, Republic of Kenya",
    tier: "primary",
    officialUrl: "https://www.treasury.go.ke/",
    retrieval: "direct-fetch",
    status: "figures-ingested",
    usedIn: ["public-debt", "crosschecks"],
    notes:
      "Public Debt Monthly Bulletins fetched directly from treasury.go.ke and asserted figure-by-figure (domestic/external split, creditor Annex II).",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "cob",
    category: "cob",
    publisher: "Office of the Controller of Budget",
    tier: "primary",
    officialUrl: "https://cob.go.ke/reports/",
    retrieval: "via-published-report",
    status: "figures-ingested",
    usedIn: ["absorption", "pending-bills", "crosschecks"],
    notes:
      "BIRR figures are asserted from verbatim extracts of published reports and the repo finance dataset; the BIRR PDFs were not directly fetchable from the ingest environment, so per-report URLs are never invented (the reports index is cited).",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "oag",
    category: "oag",
    publisher: "Office of the Auditor-General",
    tier: "primary",
    officialUrl: "https://www.oagkenya.go.ke/",
    retrieval: "search-index",
    status: "figures-ingested",
    usedIn: ["audit-opinions", "pending-bills", "tender-anomalies", "crosschecks"],
    notes:
      "Opinions and findings are asserted from verbatim extracts of published OAG reports via their search index / published reports; oagkenya.go.ke PDFs were fetch-blocked at ingest, so unasserted details stay absent (N/A).",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "eacc-odpp",
    category: "eacc-odpp",
    publisher: "Ethics and Anti-Corruption Commission and Office of the Director of Public Prosecutions",
    tier: "primary",
    officialUrl: "https://eacc.go.ke/",
    retrieval: "via-published-report",
    status: "figures-ingested",
    usedIn: ["tender-anomalies"],
    notes:
      "ODPP publishes at https://odpp.go.ke/ (verified). Findings are ingested from verbatim published reports of EACC/ODPP statements, each record citing the reporting vehicle — house precedent for official statements not fetchable as primary pages.",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "ppra-ppard",
    category: "ppra-ppard",
    publisher: "Public Procurement Regulatory Authority and Public Procurement Administrative Review Board",
    tier: "primary",
    officialUrl: "https://ppra.go.ke/",
    retrieval: "via-published-report",
    status: "figures-ingested",
    usedIn: ["tender-anomalies"],
    notes:
      "PPARD decisions and PPRA findings are cited through published reports of the boards' determinations, with the reporting vehicle named in each record.",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "knbs",
    category: "knbs",
    publisher: "Kenya National Bureau of Statistics",
    tier: "primary",
    officialUrl: "https://www.knbs.or.ke/",
    retrieval: "via-published-report",
    status: "figures-ingested",
    usedIn: ["demographics", "education"],
    notes:
      "Census 2019 and Economic Survey figures feed the county domain datasets (demographics, education and related) through the verified in-app data pipeline.",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "gazette",
    category: "gazette",
    publisher: "Government Printer / Kenya Law (National Council for Law Reporting)",
    tier: "primary",
    officialUrl: "https://kenyalaw.org/gazettes/",
    retrieval: "search-index",
    status: "figures-ingested",
    usedIn: ["gazette"],
    notes:
      "Kenya Gazette appointment notices are asserted verbatim from Kenya Law official gazette PDFs (search index at ingest); only notices whose full text was retrieved are ingested — the rest stay absent (N/A).",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "crb",
    category: "crb",
    publisher: "Central Bank of Kenya (credit reference bureau regulation)",
    tier: "primary",
    officialUrl: "https://www.centralbank.go.ke/",
    retrieval: "registered-only",
    status: "registered",
    usedIn: [],
    notes:
      "Non-personal CRB sector aggregates (e.g. Bank Supervision Annual Report credit-report request counts) are identified but not yet asserted verbatim from the official CBK publication — registered so future figures land under the same extraction rules; no figure is estimated or copied from a relay in the meantime.",
    lastUpdated: LAST_UPDATED,
  },
  {
    id: "wb-imf",
    category: "wb-imf",
    publisher: "World Bank and International Monetary Fund",
    tier: "secondary",
    officialUrl: "https://www.worldbank.org/en/country/kenya",
    retrieval: "search-index",
    status: "figures-ingested",
    usedIn: ["crosschecks"],
    notes:
      "SECONDARY verification only — IMF publishes at https://www.imf.org/en/Countries/KEN. Kenya figures from the World Bank (public debt note, end-2023) and the IMF (Data Quality Assessment TA report, Apr 2026) are compared against primary Kenyan sources with explicit basis notes and are never preferred over them.",
    lastUpdated: LAST_UPDATED,
  },
];

const RELAYED_CATEGORIES = new Set(["cob", "eacc-odpp", "ppra-ppard"]);
const MIXED_CATEGORIES = new Set(["cbk", "oag"]);
const DOCUMENT_VERSIONS = { cbk: null, pdmo: "PDMO External Debt by Creditor Category, updated 30 October 2026", treasury: "National Treasury Public Debt Monthly Bulletin, August 2026", cob: null, oag: null, "eacc-odpp": null, "ppra-ppard": null, knbs: "2019 Kenya Population and Housing Census, Volume I, Table 2.4", gazette: null, crb: null, "wb-imf": "World Bank Kenya public debt note (end-2023) and IMF Kenya public debt statistics assessment (2026)" };
for (const source of SOURCES) {
  source.originalPublisher = source.publisher;
  source.retrievalMethod = source.retrieval;
  source.evidenceMode = source.status === "registered" ? "registered" : RELAYED_CATEGORIES.has(source.id) ? "relayed" : MIXED_CATEGORIES.has(source.id) ? "mixed" : "direct";
  source.documentVersion = DOCUMENT_VERSIONS[source.id] ?? null;
  source.retrievedAt = null;
}

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

// ---- registry assertions --------------------------------------------------
const categories = SOURCES.map((s) => s.category);
if (new Set(categories).size !== categories.length) {
  fail("duplicate source categories");
}
for (const required of REQUIRED_CATEGORIES) {
  if (!categories.includes(required)) fail(`missing required category: ${required}`);
}
if (categories.length !== REQUIRED_CATEGORIES.length) {
  fail(`expected ${REQUIRED_CATEGORIES.length} categories, found ${categories.length}`);
}
const TIERS = new Set(["primary", "secondary"]);
const STATUSES = new Set(["figures-ingested", "registered"]);
for (const s of SOURCES) {
  if (!TIERS.has(s.tier)) fail(`${s.id}: invalid tier ${s.tier}`);
  if (!STATUSES.has(s.status)) fail(`${s.id}: invalid status ${s.status}`);
  if (!RETRIEVALS.has(s.retrieval)) fail(`${s.id}: invalid retrieval ${s.retrieval}`);
  if (!s.officialUrl.startsWith("https://")) fail(`${s.id}: officialUrl must be https`);
  if (s.officialUrl !== EXPECTED_URLS[s.category]) {
    fail(`${s.id}: officialUrl changed — expected ${EXPECTED_URLS[s.category]}, got ${s.officialUrl}`);
  }
  if (!Array.isArray(s.usedIn)) fail(`${s.id}: usedIn must be an array`);
  if (s.notes.length < 40) fail(`${s.id}: notes must explain provenance (>=40 chars)`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.lastUpdated)) fail(`${s.id}: bad lastUpdated`);
  // Tier rule: Kenyan official categories are primary; WB/IMF is secondary.
  const shouldBeSecondary = s.category === "wb-imf";
  if (shouldBeSecondary !== (s.tier === "secondary")) {
    fail(`${s.id}: tier ${s.tier} violates primary-Kenyan vs secondary-international rule`);
  }
  if (s.status === "figures-ingested" && s.usedIn.length < 1) {
    fail(`${s.id}: figures-ingested requires non-empty usedIn`);
  }
  if (s.status === "registered" && s.usedIn.length !== 0) {
    fail(`${s.id}: registered source must not claim consumers (usedIn must be empty)`);
  }
  if (s.id === "wb-imf" && !s.usedIn.includes("crosschecks")) {
    fail(`${s.id}: secondary sources are consumed via crosschecks`);
  }
}

// ---- outputs --------------------------------------------------------------
const records = SOURCES.map((s) => ({ ...s }));

const meta = {
  dataset: "verified-sources",
  description:
    "Registry separates original publisher, publisher tier, actual retrieval method, direct/relayed/mixed evidence mode, document version and retrieval timestamp.",
  lastUpdated: LAST_UPDATED,
  lastUpdatedMeaning: "Dataset metadata update timestamp only; not a report publication date or source retrieval date.",
  categories: REQUIRED_CATEGORIES,
  notes: [
    "Tier rule: primary = official Kenyan sources; secondary = World Bank / IMF — cross-check only, never preferred over primary Kenyan sources.",
    "Status rule: figures-ingested requires verified verbatim figures; registered means no figure has been asserted yet (explicit gap — never estimated).",
    "Retrieval: direct-fetch (fetched from the source domain), search-index (published page via its search index when direct fetch failed), via-published-report (asserted from verbatim published reports of the agency's statements), registered-only (onboarded, no figures asserted).",
  ],
};

const outDir = join(ROOT, "kenya-county-data", "data", "verified-sources");
writeFileSync(join(outDir, "verified-sources.json"), `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const ts = `// Generated by kenya-county-data/ingestion/verification/fetch_verified_sources.mjs.
// Do not edit by hand — run npm run data:verified-sources.

export type SourceTier = "primary" | "secondary";

export interface VerifiedSourceRecord {
  id: string;
  category: string;
  publisher: string;
  tier: SourceTier;
  officialUrl: string;
  retrieval: string;
  originalPublisher: string;
  retrievalMethod: string;
  evidenceMode: "direct" | "relayed" | "mixed" | "registered";
  documentVersion: string | null;
  retrievedAt: string | null;
  status: "figures-ingested" | "registered";
  usedIn: string[];
  notes: string;
  lastUpdated: string;
}

export const VERIFIED_SOURCES_META = ${JSON.stringify(meta, null, 2)} as const;

export const VERIFIED_SOURCES: VerifiedSourceRecord[] = ${JSON.stringify(records, null, 2)};
`;
writeFileSync(join(ROOT, "src", "data", "verified-sources.ts"), ts);

console.log(`verified-sources: ${records.length} records written (categories: ${categories.join(", ")})`);
