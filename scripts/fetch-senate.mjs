#!/usr/bin/env node
// Build-time ingest: OpenSanctions `ke_senate` → src/data/senate-roster.ts
//
// The Senate roster is not hand-maintained. This script downloads the published
// FollowTheMoney export, validates it (byte size, entity structure, referential
// integrity), joins Person ⋈ Occupancy on `holder`, and regenerates the typed
// roster module consumed by the Senate page.
//
// Usage:
//   node scripts/fetch-senate.mjs                     # fetch from data.opensanctions.org
//   node scripts/fetch-senate.mjs --input FILE        # offline: validate + ingest a local snapshot
//   node scripts/fetch-senate.mjs --input FILE --generated-at TS   # deterministic provenance timestamp
//
// Verification policy (see docs/production-audit.md ASSUMPTIONS):
//   - byte size vs index.json            → HARD FAIL
//   - record counts + referential checks → HARD FAIL
//   - SHA-1 vs index.json checksum       → recorded in provenance; mismatch prints a warning.
//     OpenSanCTIONS index.json currently publishes a checksum that does not match its
//     own served artifact (size matches exactly; content verified record-by-record
//     against two independent renderings, and the sibling names.txt checksum reproduces
//     byte-for-byte from the same snapshot), so a hard fail here would break the build
//     against a live upstream inconsistency.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const INDEX_URL = "https://data.opensanctions.org/datasets/latest/ke_senate/index.json";
const ENTITIES_URL = "https://data.opensanctions.org/datasets/latest/ke_senate/entities.ftm.json";
const OUT_PATH = join(ROOT, "src", "data", "senate-roster.ts");
const PARLIAMENT_ISIOLO_PROFILE = "https://www.parliament.go.ke/index.php/node/17468";
const PARLIAMENT_SENATE_ROSTER = "https://www.parliament.go.ke/the-senate/senators";
const OFFICIAL_CURRENT_SENATE = new Map([
  ["Fatuma Adan Dullo", { sourceUrl: PARLIAMENT_ISIOLO_PROFILE, sourceTier: "primary", evidenceMode: "direct", retrievalMethod: "Parliament of Kenya senator profile", documentVersion: "Parliament profile", effectiveDate: "2022-08-09" }],
  ["Cheburet Kiprono Chemitei V.", { sourceUrl: "https://www.parliament.go.ke/index.php/node/24998", sourceTier: "primary", evidenceMode: "direct", retrievalMethod: "Parliament of Kenya Senate Hansard; IEBC Gazette Notice 17611 PDF link not independently verified", documentVersion: "Hansard records oath administered 2 December 2025; Gazette Notice 17611 PDF contents not independently verified", effectiveDate: "2025-12-02" }],
  ["Kisang William Kipkemoi", { sourceUrl: "https://iebc.or.ke/uploads/resources/1I8vyxes9K.pdf", sourceTier: "primary", evidenceMode: "direct", retrievalMethod: "IEBC Gazette Notice 143; Parliament of Kenya profile/Hansard", documentVersion: "Gazette Notice 143 published 11 January 2023 declares Kisang elected with 41,378 votes; oath 19 January 2023", effectiveDate: "2023-01-19" }],
  ["David Wafula Wakoli", { county: "Bungoma", party: "FORD-KENYA", sourceUrl: "https://iebc.or.ke/uploads/resources/Tf9F34eDJZ.pdf", sourceTier: "primary", evidenceMode: "direct", retrievalMethod: "IEBC Gazette Notice 15569; Parliament of Kenya profile/Hansard", documentVersion: "Gazette Notice 15569 declares David Wafula Wakoli elected in Bungoma with 66,032 votes; oath 30 December 2022", effectiveDate: "2022-12-30" }],
]);

function fail(msg) {
  console.error(`[fetch-senate] ERROR: ${msg}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = { input: null, generatedAt: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input") args.input = argv[++i];
    else if (argv[i] === "--generated-at") args.generatedAt = argv[++i];
    else fail(`unknown argument: ${argv[i]}`);
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

async function fetchBuffer(url) {
  let res;
  try {
    res = await fetch(url, { headers: { accept: "*/*" }, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    fail(`network error fetching ${url}: ${err?.message ?? err}`);
  }
  if (!res.ok) fail(`HTTP ${res.status} fetching ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** index.json → published metadata for entities.ftm.json (online mode only). */
async function loadIndexMeta() {
  const buf = await fetchBuffer(INDEX_URL);
  let index;
  try {
    index = JSON.parse(buf.toString("utf8"));
  } catch {
    fail("index.json is not valid JSON");
  }
  const entry = (index.resources ?? []).find((r) => r.path === "entities.ftm.json");
  if (!entry) fail("index.json has no entities.ftm.json resource");
  return {
    version: String(index.version ?? "unknown"),
    lastExport: String(index.last_export ?? index.updated_at ?? ""),
    entityCount: Number(index.entity_count),
    targetCount: Number(index.target_count),
    publishedSize: Number(entry.size),
    publishedSha1: String(entry.checksum ?? ""),
    upstreamMetadataStatus: "checked-against-index",
  };
}

/** Parse NDJSON → records, validating line-level JSON. */
function parseNdjson(buf, label) {
  const text = buf.toString("utf8");
  const lines = text.split("\n").filter((l) => l.length > 0);
  return lines.map((line, i) => {
    try {
      return JSON.parse(line);
    } catch (err) {
      fail(`${label}: line ${i + 1} is not valid JSON (${err?.message ?? err})`);
    }
  });
}

/**
 * Structural validation + Person ⋈ Occupancy join.
 * Returns roster rows: one per sitting senator (target Person with a current Occupancy).
 */
function buildRoster(records, expected) {
  const persons = records.filter((r) => r.schema === "Person" && r.target === true);
  const occupancies = records.filter((r) => r.schema === "Occupancy");
  const positions = records.filter((r) => r.schema === "Position");

  if (expected.entityCount != null && records.length !== expected.entityCount) {
    fail(`entity count ${records.length} != index.json entity_count ${expected.entityCount}`);
  }
  if (expected.targetCount != null && persons.length !== expected.targetCount) {
    fail(`target Person count ${persons.length} != index.json target_count ${expected.targetCount}`);
  }
  if (occupancies.length !== persons.length) {
    fail(`occupancy count ${occupancies.length} != person count ${persons.length}`);
  }
  if (positions.length !== 1 || positions[0].id !== "Q18555726") {
    fail(`expected exactly one Position record Q18555726, got ${positions.length}`);
  }

  const byId = new Map(records.map((r) => [r.id, r]));
  const rows = [];
  const seenHolders = new Set();

  for (const occ of occupancies) {
    const p = occ.properties ?? {};
    const holderId = Array.isArray(p.holder) ? p.holder[0] : null;
    const status = Array.isArray(p.status) ? p.status[0] : null;
    const constituency = Array.isArray(p.constituency) ? p.constituency[0] : null;
    const post = Array.isArray(p.post) ? p.post[0] : null;
    if (!holderId) fail(`occupancy ${occ.id}: missing holder`);
    if (status !== "current") fail(`occupancy ${occ.id}: status ${status} is not "current"`);
    if (post !== "Q18555726") fail(`occupancy ${occ.id}: post ${post} != Q18555726`);
    if (!constituency) fail(`occupancy ${occ.id}: missing constituency`);
    if (seenHolders.has(holderId)) fail(`holder ${holderId} has more than one current occupancy`);
    seenHolders.add(holderId);

    const person = byId.get(holderId);
    if (!person || person.schema !== "Person") {
      fail(`occupancy ${occ.id}: holder ${holderId} does not resolve to a Person`);
    }
    const name = person.properties?.name?.[0];
    const party = person.properties?.political?.[0];
    if (!name) fail(`person ${person.id}: missing name`);
    if (!party) fail(`person ${person.id}: missing political party`);

    const nominated = constituency === "Nominated";
    rows.push({
      id: person.id,
      name,
      party,
      county: nominated ? null : constituency,
      seat: nominated ? "Nominated" : "Elected",
      sourceTier: "secondary",
      evidenceMode: "mirror",
      retrievalMethod: "OpenSanctions mirror export",
      documentVersion: expected.version ?? "unknown",
      retrievedAt: null,
      effectiveDate: null,
    });
  }

  for (const person of persons) {
    if (!seenHolders.has(person.id)) fail(`person ${person.id} has no current occupancy`);
  }

  // OpenSanctions currently omits Isiolo, although Parliament lists Sen. Fatuma Adan Dullo.
  if (!rows.some((row) => row.seat === "Elected" && row.county?.toLowerCase().includes("isiolo"))) {
    rows.push({ id: "parliament-senator-isiolo-fatuma-adan-dullo", name: "Fatuma Adan Dullo", party: "JP", county: "Isiolo", seat: "Elected", sourceUrl: PARLIAMENT_ISIOLO_PROFILE, sourceTier: "primary", evidenceMode: "direct", retrievalMethod: "Parliament of Kenya profile", documentVersion: "Parliament profile", retrievedAt: null });
  }
  const electedCount = rows.filter((row) => row.seat === "Elected").length;
  const nominatedCount = rows.filter((row) => row.seat === "Nominated").length;
  const electedCounties = rows.filter((row) => row.seat === "Elected").map((row) => row.county?.trim().toLowerCase());
  if (electedCount !== 47 || nominatedCount !== 20 || new Set(electedCounties).size !== 47) {
    fail(`reconciled roster must contain 47 unique elected counties + 20 nominated seats; got ${electedCount} elected / ${nominatedCount} nominated`);
  }

  for (const row of rows) {
    const official = OFFICIAL_CURRENT_SENATE.get(row.name);
    if (official) Object.assign(row, official);
  }
  // Deterministic order: elected (county asc) first, then nominated (name asc).
  rows.sort((a, b) => {
    if (a.seat !== b.seat) return a.seat === "Elected" ? -1 : 1;
    const ka = a.county ?? a.name;
    const kb = b.county ?? b.name;
    return ka.localeCompare(kb, "en");
  });
  return rows;
}

function ts(s) {
  // JSON string escaping for the generated module.
  return JSON.stringify(s);
}

function renderModule({ rows, meta }) {
  const body = rows
    .map(
      (r) =>
        `  { id: ${ts(r.id)}, name: ${ts(r.name)}, party: ${ts(r.party)}, county: ${
          r.county === null ? "null" : ts(r.county)
        }, seat: ${ts(r.seat)}, sourceTier: ${ts(r.sourceTier)}, evidenceMode: ${ts(r.evidenceMode)}, retrievalMethod: ${ts(r.retrievalMethod)}, documentVersion: ${ts(r.documentVersion)}, retrievedAt: ${r.retrievedAt === null ? "null" : ts(r.retrievedAt)}, effectiveDate: ${r.effectiveDate === null ? "null" : ts(r.effectiveDate)}${r.sourceUrl ? `, sourceUrl: ${ts(r.sourceUrl)}` : ""} },`,
    )
    .join("\n");
  return `// AUTO-GENERATED by scripts/fetch-senate.mjs — do not edit by hand.
// Source: OpenSanctions ke_senate mirror (secondary) + official Parliament profile supplement.
// Offline snapshots are not independently validated against the upstream index; see SENATE_ROSTER_META.
// Regenerate: npm run data:senate   (or: node scripts/fetch-senate.mjs --input <snapshot>)

export interface SenateRosterRow {
  /** OpenSanctions entity id (Q-id or ke-senate slug). */
  id: string;
  name: string;
  /** Party abbreviation as published (ODM, UDA, WDM, JP, DP, NRA, UDM, (Ford K)). */
  party: string;
  /** County for elected senators; null for nominated members. */
  county: string | null;
  seat: "Elected" | "Nominated";
  sourceTier: "primary" | "secondary";
  evidenceMode: "direct" | "mirror";
  retrievalMethod: string;
  documentVersion: string;
  retrievedAt: string | null;
  effectiveDate: string | null;
  sourceUrl?: string;
}

export interface SenateRosterMeta {
  source: string;
  dataset: string;
  url: string;
  /** Upstream export version (index.json "version"). */
  version: string;
  /** Upstream export timestamp (index.json "last_export"). */
  exportedAt: string;
  /** SHA-1 of the ingested bytes. */
  snapshotSha1: string;
  /** Checksum published by index.json (may differ from snapshotSha1 — upstream inconsistency). */
  publishedSha1: string | null;
  upstreamMetadataStatus: "checked-against-index" | "not-checked-offline";
  upstreamEntityCount: number | null;
  upstreamTargetCount: number | null;
  rosterCount: number;
  electedSeatCount: number;
  nominatedSeatCount: number;
  /** Byte size of the ingested snapshot. */
  size: number | null;
  entityCount: number;
  targetCount: number;
  supplementalSources?: string[];
  unverifiedSupplementalSources?: string[];
}

export const SENATE_ROSTER_META: SenateRosterMeta = {
  source: ${ts(meta.source)},
  dataset: "ke_senate + IEBC and Parliament supplements",
  url: ${ts(meta.url)},
  version: ${ts(meta.version)},
  exportedAt: ${ts(meta.exportedAt)},
  snapshotSha1: ${ts(meta.snapshotSha1)},
  publishedSha1: ${ts(meta.publishedSha1)},
  size: ${meta.size},
  entityCount: ${meta.entityCount},
  targetCount: ${meta.targetCount},
  upstreamMetadataStatus: ${ts(meta.upstreamMetadataStatus)},
  upstreamEntityCount: ${meta.upstreamEntityCount === null ? "null" : meta.upstreamEntityCount},
  upstreamTargetCount: ${meta.upstreamTargetCount === null ? "null" : meta.upstreamTargetCount},
  rosterCount: ${meta.rosterCount},
  electedSeatCount: ${meta.electedSeatCount},
  nominatedSeatCount: ${meta.nominatedSeatCount},
  unverifiedSupplementalSources: ["https://iebc.or.ke/uploads/resources/EHWTStffeC.pdf"],
  supplementalSources: [${ts(PARLIAMENT_SENATE_ROSTER)}, ${ts(PARLIAMENT_ISIOLO_PROFILE)}, ${ts("https://iebc.or.ke/uploads/resources/EHWTStffeC.pdf")}, ${ts("https://www.parliament.go.ke/index.php/node/24998")}, ${ts("https://iebc.or.ke/uploads/resources/1I8vyxes9K.pdf")}, ${ts("https://www.parliament.go.ke/index.php/the-senate/sen-kisang-william-kipkemoi-cbs")}, ${ts("https://iebc.or.ke/uploads/resources/Tf9F34eDJZ.pdf")}, ${ts("https://www.parliament.go.ke/the-senate/sen-david-wafula-wakoli-cbs-mp")}],
};

/** ${rows.length} sitting senators: ${rows.filter((r) => r.seat === "Elected").length} elected + ${rows.filter((r) => r.seat === "Nominated").length} nominated. */
export const SENATE_ROSTER: SenateRosterRow[] = [
${body}
];
`;
}

async function main() {
  const isOffline = Boolean(args.input);
  let bytes;
  let indexMeta;

  if (isOffline) {
    try {
      bytes = readFileSync(args.input);
    } catch (err) {
      fail(`cannot read --input file ${args.input}: ${err?.message ?? err}`);
    }
    indexMeta = {
      version: "local-snapshot",
      lastExport: args.generatedAt ?? "",
      entityCount: null,
      targetCount: null,
      publishedSize: bytes.byteLength,
      publishedSha1: null,
      upstreamMetadataStatus: "not-checked-offline",
    };
    console.log(`[fetch-senate] offline ingest: ${args.input} (${bytes.byteLength} bytes)`);
  } else {
    indexMeta = await loadIndexMeta();
    console.log(`[fetch-senate] upstream version ${indexMeta.version} (exported ${indexMeta.lastExport})`);
    bytes = await fetchBuffer(ENTITIES_URL);
  }

  const sha1 = createHash("sha1").update(bytes).digest("hex");

  if (!isOffline) {
    if (bytes.byteLength !== indexMeta.publishedSize) {
      fail(`size mismatch: fetched ${bytes.byteLength} bytes, index.json says ${indexMeta.publishedSize}`);
    }
    if (indexMeta.publishedSha1 && sha1 !== indexMeta.publishedSha1) {
      console.warn(
        `[fetch-senate] WARNING: SHA-1 ${sha1} != index.json checksum ${indexMeta.publishedSha1} ` +
          `(size matches at ${bytes.byteLength} bytes). Known upstream inconsistency; recorded in provenance.`,
      );
    } else if (indexMeta.publishedSha1) {
      console.log(`[fetch-senate] SHA-1 verified: ${sha1}`);
    }
  } else if (args.generatedAt === null && indexMeta.lastExport === "") {
    console.warn("[fetch-senate] offline mode without --generated-at; provenance exportedAt will be empty");
  }

  const records = parseNdjson(bytes, isOffline ? args.input : "entities.ftm.json");
  const rows = buildRoster(records, indexMeta);
  console.log(`[fetch-senate] ${records.length} records → ${rows.length} roster rows (validated)`);

  const meta = {
    source: isOffline ? "OpenSanctions mirror (offline snapshot) + four official primary-source supplements" : "OpenSanctions mirror + four official primary-source supplements",
    url: ENTITIES_URL,
    version: indexMeta.version,
    exportedAt: indexMeta.lastExport || args.generatedAt || "",
    snapshotSha1: sha1,
    publishedSha1: indexMeta.publishedSha1 ?? null,
    upstreamMetadataStatus: indexMeta.upstreamMetadataStatus ?? "not-checked-offline",
    upstreamEntityCount: indexMeta.entityCount ?? null,
    upstreamTargetCount: indexMeta.targetCount ?? null,
    size: bytes.byteLength,
    entityCount: records.length,
    targetCount: records.filter((r) => r.schema === "Person" && r.target === true).length,
    rosterCount: rows.length,
    electedSeatCount: rows.filter((r) => r.seat === "Elected").length,
    nominatedSeatCount: rows.filter((r) => r.seat === "Nominated").length,
  };

  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, renderModule({ rows, meta }), "utf8");
  console.log(`[fetch-senate] wrote ${OUT_PATH}`);
}

main().catch((err) => fail(err?.stack ?? String(err)));
