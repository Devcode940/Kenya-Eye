import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const dataset = JSON.parse(readFileSync(new URL("../src/data/election-declarations.json", import.meta.url), "utf8"));
const declarations = dataset.declarations;
const sources = dataset.sources;
const byId = new Map(declarations.map((declaration) => [declaration.id, declaration]));
const sourceById = new Map(sources.map((source) => [source.id, source]));
const count = (predicate) => declarations.filter(predicate).length;

assert.equal(declarations.length, 1300);
assert.equal(new Set(declarations.map((declaration) => declaration.id)).size, declarations.length);
assert.equal(sources.length, 18);
assert.equal(count((declaration) => !declaration.isLaterDeclaration), 1292);
assert.equal(count((declaration) => declaration.isLaterDeclaration), 8);
assert.equal(count((declaration) => declaration.status === "postponed"), 6);
assert.equal(count((declaration) => declaration.status === "no_contest"), 1);
assert.equal(count((declaration) => declaration.status === "by_election"), 2);
assert.equal(count((declaration) => declaration.eventType === "replacement"), 6);
assert.equal(dataset.coverage.holderRecordsIncludingLaterEvents, 1435);
assert.deepEqual(dataset.coverage.baseSeatCoverage, {
  2013: { governor: 47, senator: 47, womanRepresentative: 47, mp: 290 },
  2017: { governor: 47, senator: 47, womanRepresentative: 47, mp: 289 },
  2022: { governor: 47, senator: 47, womanRepresentative: 47, mp: 290 },
});

for (const declaration of declarations) {
  assert.match(declaration.eventDate, /^\d{4}-\d{2}-\d{2}$/, declaration.id);
  assert.match(declaration.gazetteDate, /^\d{4}-\d{2}-\d{2}$/, declaration.id);
  assert.ok(sourceById.has(declaration.sourceId), declaration.id);
  assert.equal(declaration.noticeNumber, sourceById.get(declaration.sourceId).noticeNumber, declaration.id);
  assert.ok(Array.isArray(declaration.reviewFlags), declaration.id);
  assert.ok(declaration.sourceRow, declaration.id);
  if (declaration.pdfPage != null) assert.ok(declaration.printedPage, `${declaration.id}: printed page missing`);
  if (declaration.status === "postponed") assert.equal(declaration.holders.length, 0, declaration.id);
  else assert.ok(declaration.holders.length > 0, declaration.id);
  for (const key of ["relatedDeclarationId", "supersedesId"]) {
    if (declaration[key]) assert.ok(byId.has(declaration[key]), `${declaration.id}: missing ${key}`);
  }
  if (declaration.relatedSourceId) assert.ok(sourceById.has(declaration.relatedSourceId), declaration.id);
  if (declaration.correction) assert.ok(sourceById.has(declaration.correction.sourceId), declaration.id);
  assert.ok(!["mca", "caw", "cecm"].includes(declaration.office), declaration.id);
}

for (const source of sources) {
  assert.match(source.officialUrl, /^https:\/\//, source.id);
  for (const key of ["sha256", "localSha256", "registeredSha256"]) {
    if (source[key]) assert.match(source[key], /^[0-9a-f]{64}$/, `${source.id}: ${key}`);
  }
}
assert.equal(sourceById.get("2013-3155").sha256, "73c4f6ae9ebe917fed4e3bed67221a10328383ba79ced3ea5f172c1dc1716a98");

const kikuyu = byId.get("2017-mp-120-no-contest");
assert.equal(kikuyu.party, "Jubilee Party");
assert.equal(kikuyu.partyAbbr, "JP");
assert.equal(kikuyu.partyCode, "027");
assert.ok(kikuyu.holders[0].name.includes("Ichung`Wah"));
assert.ok(!declarations.some((declaration) => declaration.sourceId === "2017-7848" && declaration.printedConstituencyName === "Seme"));

const kuresoiSouth = byId.get("2017-mp-170");
const kuresoiNorth = byId.get("2017-mp-171");
assert.equal(kuresoiSouth.printedConstituencyCode, "171");
assert.equal(kuresoiSouth.constituencyCode, 170);
assert.equal(kuresoiSouth.printedCountyCode, "033");
assert.equal(kuresoiSouth.countyCode, 32);
assert.equal(kuresoiNorth.printedConstituencyCode, "171");
assert.equal(kuresoiNorth.constituencyCode, 171);

const bura = byId.get("2022-mp-020");
assert.equal(bura.holders[0].name, "Yakub Adow Kuno");
assert.equal(bura.holders[0].printedName, "Kuno Yakub Dubow");
assert.equal(bura.correction.originalName, "Kuno Yakub Dubow");
assert.equal(bura.correction.replacementName, "Yakub Adow Kuno");

const bungomaOriginal = byId.get("2022-senator-039");
const bungomaByElection = byId.get("2022-senator-039-2022-12-08");
assert.equal(bungomaOriginal.holders[0].name, "Wetangula Moses Masika");
assert.equal(bungomaByElection.holders[0].name, "Wafula David Wakoli");
assert.equal(bungomaByElection.eventType, "by_election");
assert.equal(bungomaByElection.relatedDeclarationId, bungomaOriginal.id);
assert.equal(bungomaOriginal.printedPage, "6713");
assert.equal(byId.get("2022-senator-001").printedPage, "6712");
assert.equal(byId.get("2022-senator-014").printedPage, "6713");

assert.ok(!declarations.some((declaration) =>
  declaration.electionYear === 2017 && declaration.office === "mp" && !declaration.isLaterDeclaration && declaration.seatKey === "2017:mp:45:269"
));
assert.equal(byId.get("2017-mp-269-by-election").eventType, "by_election");
assert.equal(dataset.coverageGaps.length, 1);
assert.equal(dataset.coverageGaps[0].seatKey, "2017:mp:45:269");

for (const [id, printed] of [
  ["2017-mp-028", "8.899"],
  ["2022-senator-011", "29,671."],
  ["2022-mp-200", "17.543"],
  ["2022-mp-209", "17.696"],
  ["2022-mp-210", "24.738"],
]) {
  assert.equal(byId.get(id).votes, null, id);
  assert.equal(byId.get(id).votesAsPrinted, printed, id);
}

console.log(JSON.stringify({
  ok: true,
  declarations: declarations.length,
  originalDeclarations: dataset.coverage.originalDeclarations,
  laterEvents: dataset.coverage.laterEvents,
  holderRecords: dataset.coverage.holderRecordsIncludingLaterEvents,
  coverageGaps: dataset.coverageGaps.length,
  sources: sources.length,
}, null, 2));
