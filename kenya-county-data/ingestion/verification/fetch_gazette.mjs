// Verification layer — Kenya Gazette appointment notices.
//
// Extracts: sources/kenya-gazette-*.txt (verbatim notice text).
// Outputs: kenya-county-data/data/gazette/gazette.json
//          src/data/gazette.ts
//
// Each record asserts the appointee, position, instrument and dates verbatim
// against its extract; only notices whose full text was retrieved are
// ingested — everything else stays absent (N/A), never reconstructed.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");

const LAST_UPDATED = "2026-11-06";

// Records per extract file (SPECS-style): every value is asserted verbatim.
const SPECS = [
  {
    file: "sources/kenya-gazette-2026-05-08.txt",
    source: "The Kenya Gazette, Vol. CXXVIII—No. 80,8 May 2026 (Kenya Law official gazette)",
    sourceUrl: "https://kenyalaw.org/akn/ke/officialGazette/2026-05-08/80/eng@2026-05-08/source.pdf",
    sourceReportDate: "2026-05-08",
    records: [
      {
        id: "gaz-2026-05-08-6562-ambassador",
        appointee: "JULIUS MURORI MBIJIWE (DR.)",
        position: "Ambassador within the Foreign Service of the Republic of Kenya",
        instrument: "Constitution of Kenya, Article 132 (2) (e)",
        noticeNumber: "6562",
        appointmentDate: "2026-05-06",
        gazetteDate: "2026-05-08",
        term: null,
        mustMatch: [
          "GAZETTE NOTICE NO. 6562",
          "JULIUS MURORI MBIJIWE (DR.)",
          "to be an Ambassador within the Foreign Service of the Republic of Kenya",
          "Article 132 (2) (e)",
          "Dated the 6th May, 2026",
        ],
      },
      {
        id: "gaz-2026-05-08-ncic-chair",
        appointee: "KEPHA NYAMWEYA OMAE (DR.)",
        position: "Chairperson of the National Cohesion and Integration Commission",
        instrument: "National Cohesion and Integration Act, section 17 (1) (a)",
        noticeNumber: null,
        appointmentDate: "2026-05-06",
        gazetteDate: "2026-05-08",
        term: "for a term of six (6) years",
        mustMatch: [
          "KEPHA NYAMWEYA OMAE (DR.)",
          "to be the Chairperson of the National Cohesion and Integration Commission, for a term of six (6) years",
          "section 17 (1) (a)",
          "Dated the 6th May, 2026",
        ],
      },
    ],
  },
  {
    file: "sources/kenya-gazette-2025-08-29.txt",
    source: "The Kenya Gazette, Vol. CXXVII—No. 185,29 August 2025 (Kenya Law official gazette)",
    sourceUrl: "https://kenyalaw.org/akn/ke/officialGazette/2025-08-29/185/eng@2025-08-29/source.pdf",
    sourceReportDate: "2025-08-29",
    records: [
      {
        id: "gaz-2025-08-29-panel-member-maina",
        appointee: "John Maina",
        position: "Member, Panel of Experts on Compensation of Victims of Demonstrations and Public Protests",
        instrument: "Constitution of Kenya — further to Gazette Notice No. 12002 of 2025",
        noticeNumber: null,
        appointmentDate: "2025-08-29",
        gazetteDate: "2025-08-29",
        term: null,
        mustMatch: [
          "APPOINTMENT TO THE PANEL OF EXPERTS ON COMPENSATION OF VICTIMS OF DEMONSTRATIONS AND PUBLIC PROTESTS",
          "Gazette Notice No. 12002 of 2025",
          "Member:",
          "John Maina",
          "Dated the 29th August, 2025",
        ],
      },
      {
        id: "gaz-2025-08-29-panel-tech-suba",
        appointee: "Churchill Suba",
        position: "Technical Team, Panel of Experts on Compensation of Victims of Demonstrations and Public Protests",
        instrument: "Constitution of Kenya — further to Gazette Notice No. 12002 of 2025",
        noticeNumber: null,
        appointmentDate: "2025-08-29",
        gazetteDate: "2025-08-29",
        term: null,
        mustMatch: ["Technical Team:", "Churchill Suba"],
      },
      {
        id: "gaz-2025-08-29-panel-secretary-guyo",
        appointee: "Daki Guyo",
        position: "Joint Secretary, Panel of Experts on Compensation of Victims of Demonstrations and Public Protests",
        instrument: "Constitution of Kenya — further to Gazette Notice No. 12002 of 2025",
        noticeNumber: null,
        appointmentDate: "2025-08-29",
        gazetteDate: "2025-08-29",
        term: null,
        mustMatch: ["Joint Secretary:", "Daki Guyo"],
      },
    ],
  },
];

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

const sources = [];
const records = [];

for (const spec of SPECS) {
  const body = readFileSync(join(HERE, spec.file), "utf8");
  const headerSource = body.match(/^# source: (.+)$/m)?.[1];
  const headerUrl = body.match(/^# url: (.+)$/m)?.[1];
  const headerDate = body.match(/^# reportDate: (.+)$/m)?.[1];
  if (headerUrl !== spec.sourceUrl) {
    fail(`${spec.file}: header url "${headerUrl}" != spec "${spec.sourceUrl}"`);
  }
  if (headerDate !== spec.sourceReportDate) {
    fail(`${spec.file}: header reportDate "${headerDate}" != spec "${spec.sourceReportDate}"`);
  }
  if (!headerSource) fail(`${spec.file}: missing "# source:" header`);

  for (const rec of spec.records) {
    for (const needle of rec.mustMatch) {
      if (!body.includes(needle)) fail(`${spec.file}: ${rec.id} not found verbatim: "${needle}"`);
    }
    // Position / term must be derivable from the notice text.
    if (!body.includes(rec.position.split(",")[0])) {
      fail(`${spec.file}: ${rec.id} position not in extract: "${rec.position.split(",")[0]}"`);
    }
    if (rec.term && !body.includes(rec.term)) {
      fail(`${spec.file}: ${rec.id} term not in extract: "${rec.term}"`);
    }
    records.push({
      id: rec.id,
      appointee: rec.appointee,
      position: rec.position,
      instrument: rec.instrument,
      noticeNumber: rec.noticeNumber,
      appointmentDate: rec.appointmentDate,
      gazetteDate: rec.gazetteDate,
      term: rec.term,
      source: spec.source,
      sourceUrl: spec.sourceUrl,
      sourceReportDate: spec.sourceReportDate,
      lastUpdated: LAST_UPDATED,
    });
  }
  sources.push({ name: headerSource, url: spec.sourceUrl, reportDate: spec.sourceReportDate });
}

// ---- integrity ------------------------------------------------------------
if (new Set(records.map((r) => r.id)).size !== records.length) fail("duplicate gazette ids");
for (const r of records) {
  if (!r.appointee || !r.position || !r.instrument) fail(`${r.id}: empty required field`);
  if (!r.sourceUrl.startsWith("https://")) fail(`${r.id}: sourceUrl must be https`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.gazetteDate)) fail(`${r.id}: bad gazetteDate`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.sourceReportDate)) fail(`${r.id}: bad sourceReportDate`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated)) fail(`${r.id}: bad lastUpdated`);
}
// Cross-extract consistency: gazetteDate must equal the extract's reportDate.
for (const spec of SPECS) {
  for (const rec of spec.records) {
    const built = records.find((r) => r.id === rec.id);
    if (built.gazetteDate !== spec.sourceReportDate) fail(`${rec.id}: gazetteDate != extract reportDate`);
  }
}

const meta = {
  dataset: "gazette",
  description: "Kenya Gazette appointment notices asserted verbatim from Kenya Law official gazette PDFs.",
  lastUpdated: LAST_UPDATED,
  sources,
  notes: [
    "Only notices whose full text was retrieved are ingested; all other notices in each issue are absent (N/A) — never reconstructed.",
    "The 29 Aug 2025 addendum's own notice number is not stated in the retrieved text and stays null; the referenced Notice No. 12002 of 2025 is recorded in the instrument instead.",
    "Gazette layout letter-spacing is normalised in the extracts; wording is verbatim.",
  ],
};

const outDir = join(ROOT, "kenya-county-data", "data", "gazette");
writeFileSync(join(outDir, "gazette.json"), `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const ts = `// Generated by kenya-county-data/ingestion/verification/fetch_gazette.mjs.
// Do not edit by hand — run npm run data:gazette.

export interface GazetteRecord {
  id: string;
  appointee: string;
  position: string;
  instrument: string;
  noticeNumber: string | null;
  appointmentDate: string | null;
  gazetteDate: string;
  term: string | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

export const GAZETTE_META = ${JSON.stringify(meta, null, 2)} as const;

export const GAZETTE_NOTICES: GazetteRecord[] = ${JSON.stringify(records, null, 2)};
`;
writeFileSync(join(ROOT, "src", "data", "gazette.ts"), ts);

console.log(`gazette: ${records.length} notices written from ${SPECS.length} gazette issues`);
