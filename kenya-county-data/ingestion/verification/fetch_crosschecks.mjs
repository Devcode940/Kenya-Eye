// Verification layer — cross-checks: pairwise comparisons of the same figure
// as published by two sources (primary Kenyan vs primary Kenyan / secondary
// international). One side always comes from this repo's verified datasets;
// the other from a verbatim verified-source extract.
//
// Extracts: sources/*.txt (pdmo, cbk-weekly, cbk-gfs, wb, imf) plus the
//           National Treasury bulletin extract (../debt/sources).
// Inputs:   data/debt/public-debt.json, data/pending-bills/pending-bills.json
// Outputs:  kenya-county-data/data/crosschecks/crosschecks.json
//           src/data/crosschecks.ts
//
// Status rules (asserted here AND in validation/validate.mjs):
// - confirming    → gapPct computed and <= 1.0
// - discrepancy   → gapPct computed and > 1.0
// - different-basis → gapPct is null; basisNote must explain the non-comparability
// No side is silently preferred: both sides keep value/unit/source/url/reportDate, original publisher, retrieval method, direct/relayed evidence, document version and retrieval date.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");

const LAST_UPDATED = "2026-11-06";

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

function readSource(rel) {
  const text = readFileSync(join(HERE, rel), "utf8");
  const headers = {};
  for (const line of text.split("\n")) {
    if (!line.startsWith("# ")) break;
    const idx = line.indexOf(": ");
    if (idx > 2) headers[line.slice(2, idx)] = line.slice(idx + 2);
  }
  if (!headers.source || !headers.url || !headers.reportDate) {
    fail(`${rel}: extract must declare # source / # url / # reportDate headers`);
  }
  return { text, headers };
}

// ---- extracts -------------------------------------------------------------
const pdmo = readSource("sources/pdmo-external-debt-2026-08.txt");
const cbkWeekly = readSource("sources/cbk-weekly-debt-2026-10.txt");
const cbkGfs = readSource("sources/cbk-gfs-domestic-2026-08.txt");
const wb = readSource("sources/wb-kenya-debt-end2023.txt");
const imf = readSource("sources/imf-kenya-psds-2026.txt");
const treasury = readSource("../debt/sources/treasury-debt-bulletin-2026-08.txt");

function must(text, re, label) {
  const m = text.match(re);
  if (!m) fail(`regex miss: ${label} (${re})`);
  return m;
}

// PDMO figures (KES bn; T → ×1000). must() returns the match array — take group 1.
const pdmoTotalExtT = parseFloat(must(pdmo.text, /Total external \(KES\)[^\n]*\n([\d.]+)T/, "pdmo total external")[1]);
const pdmoUsdBn = parseFloat(must(pdmo.text, /Total external \(USD\)\n([\d.]+)USD Bn/, "pdmo total external USD")[1]);
const pdmoMultilateralT = parseFloat(must(pdmo.text, /- Multilateral KES ([\d.]+)T,/, "pdmo multilateral")[1]);
const pdmoIsbT = parseFloat(must(pdmo.text, /- International Sovereign Bond KES ([\d.]+)T,/, "pdmo ISB")[1]);
const pdmoBilateralB = parseFloat(must(pdmo.text, /- Bilateral KES ([\d.]+)B,/, "pdmo bilateral")[1]);
const pdmoCommercialB = parseFloat(must(pdmo.text, /- Commercial KES ([\d.]+)B,/, "pdmo commercial")[1]);
const pdmoGuaranteedB = parseFloat(must(pdmo.text, /- Guaranteed Debt KES ([\d.]+)B,/, "pdmo guaranteed")[1]);
const pdmoWbT = parseFloat(must(pdmo.text, /- World Bank \(IDA\/IBRD\) KES ([\d.]+)T,/, "pdmo World Bank")[1]);
const pdmoChinaB = parseFloat(must(pdmo.text, /- China KES ([\d.]+)B,/, "pdmo China")[1]);
const pdmoAfdbB = parseFloat(must(pdmo.text, /- AfDB KES ([\d.]+)B,/, "pdmo AfDB")[1]);
const pdmoImfB = parseFloat(must(pdmo.text, /- IMF KES ([\d.]+)B,/, "pdmo IMF")[1]);
const pdmoJapanB = parseFloat(must(pdmo.text, /- Japan KES ([\d.]+)B,/, "pdmo Japan")[1]);

// CBK weekly bulletin (trillions → bn).
const cbkTotalT = parseFloat(must(cbkWeekly.text, /stood at a provisional Sh([\d.]+) trillion/, "cbk total")[1]);
const cbkDomT = parseFloat(must(cbkWeekly.text, /Domestic debt[^.]*?stood at Sh([\d.]+) trillion/, "cbk domestic")[1]);
const cbkExtM = must(cbkWeekly.text, /External debt[^.]*?was US\$([\d.]+) billion, or Sh([\d.]+) trillion/, "cbk external");
const cbkExtUsdBn = parseFloat(cbkExtM[1]);
const cbkExtT = parseFloat(cbkExtM[2]);
const cbkUsdDomBn = parseFloat(must(cbkWeekly.text, /stood at Sh[\d.]+ trillion \(US\$([\d.]+) billion\) at the end of August/, "cbk domestic USD")[1]);
const cbkBn = (t) => Math.round(t * 1000 * 1000) / 1000;

// CBK GFS (trillions → bn; data as of 21 Aug 2026).
const gfsM = must(cbkGfs.text, /gross domestic debt stood at KSh ([\d.]+) trillion as of August (\d{1,2}), (\d{4})/, "cbk gfs domestic");
const gfsBn = Math.round(parseFloat(gfsM[1]) * 1000 * 1000) / 1000;
const gfsAsOf = `${gfsM[3]}-0${gfsM[2]}`.replace(/-0(\d\d)$/, "-$1"); // "21" → 2026-08-21
const gfsAsOfFixed = `${gfsM[3]}-${String(parseInt(gfsM[2], 10)).padStart(2, "0")}`;

// World Bank (end-2023).
const wbGdpPct = parseFloat(must(wb.text, /reached to ([\d.]+) percent of GDP at end-2023/, "wb debt/GDP")[1]);
const wbTotalUsdM = parseInt(must(wb.text, /\| Total \| ([\d,]+) \| 100\.0 \| 73\.1 \|/, "wb total")[1].replace(/,/g, ""), 10);
const wbExtUsdM = parseInt(must(wb.text, /\| External \| ([\d,]+) \| 55\.2 \| 40\.4 \|/, "wb external")[1].replace(/,/g, ""), 10);

// IMF TA report (fiscal-year-end basis).
const imfM = must(imf.text, /debt reported at (\d+) percent of GDP at the end of the (\d{4}\/\d{2}) fiscal year/, "imf debt/GDP");
const imfGdpPct = parseInt(imfM[1], 10);
const imfFy = imfM[2];

// National Treasury bulletin (total stock + nominal debt/GDP).
const trTotalBn = parseFloat(
  must(treasury.text, /Ksh ([\d,.]+) billion up from/, "treasury total")[1].replace(/,/g, ""),
);
const trGdpPct = parseFloat(must(treasury.text, /This represented ([\d.]+) percent of GDP/, "treasury debt/GDP")[1]);

// ---- inputs: verified datasets -------------------------------------------
const pd = JSON.parse(readFileSync(join(ROOT, "kenya-county-data", "data", "debt", "public-debt.json"), "utf8"));
const pb = JSON.parse(readFileSync(join(ROOT, "kenya-county-data", "data", "pending-bills", "pending-bills.json"), "utf8"));

function pdRecord(id) {
  const r = pd.records.find((x) => x.id === id);
  if (!r) fail(`public-debt.json: missing record ${id}`);
  return r;
}
function pbRecord(id) {
  const r = pb.records.find((x) => x.id === id);
  if (!r) fail(`pending-bills.json: missing record ${id}`);
  return r;
}

// Cross-consistency: the bulletin extract must match the committed dataset.
const dsTotal = pdRecord("pd-stock-2026-08-total");
if (dsTotal.amountB !== trTotalBn) fail(`treasury extract total ${trTotalBn} != dataset ${dsTotal.amountB}`);

function inferPublisher(source) {
  if (/Central Bank of Kenya|\bCBK\b/i.test(source)) return "Central Bank of Kenya";
  if (/Controller of Budget|\bCoB\b/i.test(source)) return "Office of the Controller of Budget";
  if (/Auditor-General|Office of the Auditor-General|\bOAG\b/i.test(source)) return "Office of the Auditor-General";
  if (/PDMO|Public Debt Management Office/i.test(source)) return "Public Debt Management Office, The National Treasury";
  if (/National Treasury|Treasury/i.test(source)) return "The National Treasury";
  if (/World Bank/i.test(source)) return "World Bank";
  if (/IMF|International Monetary Fund/i.test(source)) return "International Monetary Fund";
  return source.split(/[—,]/)[0].trim();
}
function provenance(source, sourceUrl, reportDate, defaultTier, retrievalMethod) {
  const relayed = /as reported by|reported by/i.test(source) ||
    /riotimesonline\.com|tuko\.co\.ke|capitalfm\.africa|the-star\.co\.ke/i.test(sourceUrl);
  return {
    originalPublisher: inferPublisher(source),
    retrievalMethod: relayed ? "media-relay" : retrievalMethod,
    evidenceMode: relayed ? "relayed" : "direct",
    documentVersion: source,
    retrievedAt: null,
    tier: relayed ? "secondary" : defaultTier,
  };
}
function pdSide(id, unit) {
  const r = pdRecord(id);
  return {
    value: r.amountB,
    unit: unit ?? "KSh billions",
    source: r.source,
    sourceUrl: r.sourceUrl,
    reportDate: r.sourceReportDate,
    ...provenance(r.source, r.sourceUrl, r.sourceReportDate, "primary", "direct-fetch"),
  };
}
function pbSide(id) {
  const r = pbRecord(id);
  return {
    value: r.amountM,
    unit: "KSh millions",
    source: r.source,
    sourceUrl: r.sourceUrl,
    reportDate: r.sourceReportDate,
    ...provenance(r.source, r.sourceUrl, r.sourceReportDate, "primary", "via-published-report"),
  };
}
function extractSide(ex, value, unit, tier) {
  return {
    value,
    unit,
    source: ex.headers.source,
    sourceUrl: ex.headers.url,
    reportDate: ex.headers.reportDate,
    ...provenance(ex.headers.source, ex.headers.url, ex.headers.reportDate, tier, "verbatim-source-extract"),
  };
}

function gapPctOf(a, b) {
  const denom = Math.max(Math.abs(a), Math.abs(b));
  if (denom === 0) return 0;
  return Math.round((Math.abs(a - b) / denom) * 100000) / 1000; // 3 dp
}

const records = [];
function add({ id, topic, figure, status, basisNote, sideA, sideB }) {
  if (!/^[a-z0-9-]+$/.test(id)) fail(`${id}: id must be kebab-case`);
  if (!basisNote || basisNote.length < 25) fail(`${id}: basisNote must explain the comparison`);
  const sameUnit = sideA.unit === sideB.unit;
  for (const side of [sideA, sideB]) {
    if (typeof side.value !== "number" || !Number.isFinite(side.value) || side.value <= 0) {
      fail(`${id}: side value must be a positive finite number (got ${side.value})`);
    }
  }
  let gap = null;
  if (status === "confirming" || status === "discrepancy") {
    if (!sameUnit) fail(`${id}: ${status} requires same unit on both sides`);
    gap = gapPctOf(sideA.value, sideB.value);
    if (!Number.isFinite(gap)) fail(`${id}: computed gap is not finite`);
    if (status === "confirming" && gap > 1.0) fail(`${id}: confirming gap ${gap}% > 1.0`);
    if (status === "discrepancy" && gap <= 1.0) fail(`${id}: discrepancy gap ${gap}% <= 1.0`);
  } else if (status !== "different-basis") {
    fail(`${id}: invalid status ${status}`);
  }
  // different-basis → gapPct stays null by design (basisNote explains why).
  for (const side of [sideA, sideB]) {
    if (!["primary", "secondary"].includes(side.tier)) fail(`${id}: bad tier`);
    if (!side.sourceUrl.startsWith("https://")) fail(`${id}: side sourceUrl must be https`);
    if (!side.originalPublisher || !side.retrievalMethod || !["direct", "relayed"].includes(side.evidenceMode)) fail(`${id}: missing evidence provenance`);
    if (side.evidenceMode === "relayed" && side.tier !== "secondary") fail(`${id}: relayed evidence must use secondary tier`);
    if (side.retrievedAt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(side.retrievedAt)) fail(`${id}: invalid retrieval date`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(side.reportDate)) fail(`${id}: bad side reportDate ${side.reportDate}`);
  }
  records.push({
    id,
    topic,
    figure,
    status,
    basisNote,
    sideA,
    sideB,
    gapPct: gap,
    lastUpdated: LAST_UPDATED,
  });
}

// ---- pairs: National Treasury (primary) vs PDMO (primary) ----------------
const trTotalSide = pdSide("pd-stock-2026-08-total");
const trExtSide = pdSide("pd-cred-2026-08-total-external");
const trDomSide = pdSide("pd-stock-2026-08-domestic");
const pdmoSide = (value, unit) => extractSide(pdmo, value, unit, "primary");

add({
  id: "xk-ext-total-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "External debt total (KSh bn)",
  status: "confirming",
  basisNote:
    "Same end-August 2026 external-debt stock published by two primary Kenyan sources: the Treasury monthly bulletin (31 Aug 2026) and the PDMO external-debt page (updated 30 Oct 2026, rounded to KES 5.80T). Values agree within published rounding; both are recorded, neither preferred.",
  sideA: trExtSide,
  sideB: pdmoSide(Math.round(pdmoTotalExtT * 1000 * 1000) / 1000, "KSh billions"),
});
add({
  id: "xk-ext-bilateral-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "Bilateral creditors subtotal (KSh bn)",
  status: "confirming",
  basisNote:
    "Bilateral-creditor subtotal for end-August 2026 from the Treasury bulletin Annex II vs the PDMO table (KES 985.7B, rounded). Same institution group, same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-bilateral-creditors-subtotal"),
  sideB: pdmoSide(pdmoBilateralB, "KSh billions"),
});
add({
  id: "xk-ext-multilateral-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "Multilateral creditors subtotal (KSh bn)",
  status: "confirming",
  basisNote:
    "Multilateral-creditor subtotal for end-August 2026 from the Treasury bulletin Annex II vs the PDMO table (KES 3.21T rounded to two decimals of a trillion). Same date, two primary publications; rounding accounts for the gap.",
  sideA: pdSide("pd-cred-2026-08-multilateral-creditors-subtotal"),
  sideB: pdmoSide(Math.round(pdmoMultilateralT * 1000 * 1000) / 1000, "KSh billions"),
});
add({
  id: "xk-ext-commercial-bank-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "Commercial bank loans (KSh bn)",
  status: "confirming",
  basisNote:
    "PDMO's 'Commercial' category (KES 161.8B) is commercial bank loans only — the bulletin's Commercial Bank line — so the two figures are the same measure; ISB and Suppliers' Credit are listed separately on both sides.",
  sideA: pdSide("pd-cred-2026-08-commercial-commercial-bank"),
  sideB: pdmoSide(pdmoCommercialB, "KSh billions"),
});
add({
  id: "xk-ext-guaranteed-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "Guaranteed debt subtotal (KSh bn)",
  status: "confirming",
  basisNote:
    "External guaranteed-debt subtotal for end-August 2026 from the Treasury bulletin vs the PDMO table (KES 70.6B rounded). Same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-guaranteed-debt-subtotal"),
  sideB: pdmoSide(pdmoGuaranteedB, "KSh billions"),
});
add({
  id: "xk-ext-china-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "China creditor stock (KSh bn)",
  status: "confirming",
  basisNote:
    "China's bilateral stock for end-August 2026 from the Treasury bulletin Annex II vs the PDMO table (KES 604.8B rounded). Same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-bilateral-china"),
  sideB: pdmoSide(pdmoChinaB, "KSh billions"),
});
add({
  id: "xk-ext-isb-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "International Sovereign Bonds (KSh bn)",
  status: "confirming",
  basisNote:
    "ISB stock for end-August 2026 from the Treasury bulletin vs the PDMO table (KES 1.36T rounded to two decimals of a trillion). Same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-commercial-international-sovereign-bond"),
  sideB: pdmoSide(Math.round(pdmoIsbT * 1000 * 1000) / 1000, "KSh billions"),
});
add({
  id: "xk-ext-japan-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "Japan creditor stock (KSh bn)",
  status: "confirming",
  basisNote:
    "Japan's bilateral stock for end-August 2026 from the Treasury bulletin Annex II vs the PDMO table (KES 92.2B rounded). Same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-bilateral-japan"),
  sideB: pdmoSide(pdmoJapanB, "KSh billions"),
});
add({
  id: "xk-ext-imf-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "IMF creditor stock (KSh bn)",
  status: "confirming",
  basisNote:
    "IMF's bilateral stock for end-August 2026 from the Treasury bulletin Annex II vs the PDMO table (KES 447.3B rounded). Same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-multilateral-imf"),
  sideB: pdmoSide(pdmoImfB, "KSh billions"),
});
add({
  id: "xk-ext-afdb-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "AfDB/ADF creditor stock (KSh bn)",
  status: "confirming",
  basisNote:
    "African Development Bank / ADF stock for end-August 2026 from the Treasury bulletin Annex II vs the PDMO table (KES 567.9B rounded). Same date, two primary publications.",
  sideA: pdSide("pd-cred-2026-08-multilateral-adb-adf"),
  sideB: pdmoSide(pdmoAfdbB, "KSh billions"),
});
add({
  id: "xk-wb-scope-pdmo-2026-08",
  topic: "External debt — Treasury vs PDMO (Aug 2026)",
  figure: "World Bank creditor stock (KSh bn)",
  status: "different-basis",
  basisNote:
    "Different scope, same date: the bulletin's IDA line counts IDA only (KSh 1,793.66bn), while the PDMO page's 'World Bank (IDA/IBRD)' line (KES 2.10T) combines IDA and IBRD. Not comparable as published — neither figure is adjusted or preferred; both are recorded.",
  sideA: pdSide("pd-cred-2026-08-multilateral-ida"),
  sideB: pdmoSide(Math.round(pdmoWbT * 1000 * 1000) / 1000, "KSh billions"),
});

// ---- pairs: National Treasury (primary) vs CBK weekly (primary) ----------
add({
  id: "xk-total-debt-cbk-2026-08",
  topic: "Total public debt — Treasury vs CBK weekly (end-Aug 2026)",
  figure: "Total public debt (KSh bn)",
  status: "confirming",
  basisNote:
    "Treasury monthly bulletin (31 Aug 2026) vs the CBK Weekly Bulletin of 23 Oct 2026 (provisional end-Aug table crediting Treasury and CBK): two primary publications of the same stock, agreeing within published rounding/trillions precision.",
  sideA: trTotalSide,
  sideB: extractSide(cbkWeekly, cbkBn(cbkTotalT), "KSh billions", "primary"),
});
add({
  id: "xk-domestic-debt-cbk-2026-08",
  topic: "Domestic debt — Treasury vs CBK weekly (end-Aug 2026)",
  figure: "Domestic debt (KSh bn)",
  status: "confirming",
  basisNote:
    "Treasury monthly bulletin domestic stock (31 Aug 2026) vs CBK Weekly Bulletin (23 Oct 2026, end-August): two primary publications of the same stock, agreeing within trillions precision (57.0% vs 56.9% shares are rounding of the same ratio).",
  sideA: trDomSide,
  sideB: extractSide(cbkWeekly, cbkBn(cbkDomT), "KSh billions", "primary"),
});
add({
  id: "xk-external-debt-cbk-2026-08",
  topic: "External debt — Treasury vs CBK weekly (end-Aug 2026)",
  figure: "External debt (KSh bn)",
  status: "confirming",
  basisNote:
    "Treasury monthly bulletin external stock (31 Aug 2026) vs CBK Weekly Bulletin (23 Oct 2026, Sh5.80T end-August): two primary publications of the same stock, agreeing within trillions precision.",
  sideA: trExtSide,
  sideB: extractSide(cbkWeekly, cbkBn(cbkExtT), "KSh billions", "primary"),
});
add({
  id: "xk-ext-usd-pdmo-cbk-2026-08",
  topic: "External debt in USD — PDMO vs CBK weekly (end-Aug 2026)",
  figure: "External debt (US$ bn)",
  status: "discrepancy",
  basisNote:
    "Both primary sources report the same end-August 2026 external stock (KSh 5.80T) but publish different US dollar totals: PDMO US$42.34bn vs the CBK bulletin US$44.8bn (CBK converts at its Sh129.91 rate of 22 Oct 2026). The ~5.5% gap is an FX-conversion-basis discrepancy in the published USD figures — recorded on both sides, neither converted or preferred.",
  sideA: extractSide(pdmo, pdmoUsdBn, "US$ billions", "primary"),
  sideB: extractSide(cbkWeekly, cbkExtUsdBn, "US$ billions", "primary"),
});
add({
  id: "xk-domestic-gfs-cbk-2026-08",
  topic: "Domestic debt — Treasury vs CBK GFS (Aug 2026)",
  figure: "Domestic debt (KSh bn)",
  status: "different-basis",
  basisNote: `Different reference dates: the Treasury bulletin reads the stock at 31 Aug 2026, while CBK Government Finance Statistics read it at ${gfsAsOfFixed} Aug 2026 (published 28 Aug 2026) — a 10-day window, not the same reading. Shown side by side without adjustment; neither date's value is preferred.`,
  sideA: trDomSide,
  sideB: extractSide(cbkGfs, gfsBn, "KSh billions", "primary"),
});

// ---- pairs: pending bills measures (both from verified datasets) ----------
add({
  id: "xk-pending-vs-outstanding-fy2023-24",
  topic: "FY 2023/24 pending bills — CoB vs OAG",
  figure: "FY 2023/24 national pending bills (KSh m)",
  status: "different-basis",
  basisNote:
    "Different measures, same fiscal year: the CoB figure is the pending-bills total (KSh 516,270m reported Sep 2024), while the OAG figure is outstanding payables not settled as at end-June 2024 (KSh 194,700m, national aggregate from the Star's FY report). 'Pending bills' and 'outstanding payables' are not interchangeable — both figures are recorded verbatim; neither is preferred and no gap is computed.",
  sideA: pbSide("pb-national-fy2023-24"),
  sideB: pbSide("pb-national-oag-outstanding-fy2023-24"),
});

// ---- pairs: primary Kenyan vs secondary international ---------------------
add({
  id: "xk-debt-gdp-wb-end2023",
  topic: "Debt-to-GDP — Treasury vs World Bank (secondary)",
  figure: "Public debt (% of GDP)",
  status: "different-basis",
  basisNote:
    "Different reference dates and vintages: the Treasury bulletin reports 72.3% of GDP for Aug 2026 (nominal), the World Bank public debt note reports 73.1% for end-2023. SECONDARY cross-check only — the World Bank figure is recorded for verification context and never preferred over the primary Kenyan figure; no interpolation between dates is made.",
  sideA: {
    value: trGdpPct,
    unit: "% of GDP",
    source: treasury.headers.source,
    sourceUrl: treasury.headers.url,
    reportDate: treasury.headers.reportDate,
    tier: "primary",
  },
  sideB: extractSide(wb, wbGdpPct, "% of GDP", "secondary"),
});
add({
  id: "xk-ext-stock-wb-end2023",
  topic: "External debt stock — Treasury vs World Bank (secondary)",
  figure: "External debt stock",
  status: "different-basis",
  basisNote:
    "Different units and dates: the Treasury bulletin publishes KSh 5,799.13bn for end-Aug 2026, the World Bank note publishes US$38,995m for end-2023. No FX conversion is applied — converting would derive a value neither source published. SECONDARY cross-check recorded side by side only; the primary Kenyan figure stands unadjusted.",
  sideA: trExtSide,
  sideB: extractSide(wb, wbExtUsdM / 1000, "US$ billions", "secondary"),
});
add({
  id: "xk-debt-gdp-imf-fy2023-24",
  topic: "Debt-to-GDP — Treasury vs IMF (secondary)",
  figure: "Public debt (% of GDP)",
  status: "different-basis",
  basisNote: `Different reference periods: the Treasury bulletin reports 72.3% of GDP for Aug 2026 (nominal), while the IMF Data Quality Assessment TA report cites ${imfGdpPct}% at the end of FY ${imfFy} on a fiscal-year-end basis. SECONDARY cross-check only — recorded for verification context, never preferred over the primary Kenyan figure; no value is adjusted to match.`,
  sideA: {
    value: trGdpPct,
    unit: "% of GDP",
    source: treasury.headers.source,
    sourceUrl: treasury.headers.url,
    reportDate: treasury.headers.reportDate,
    tier: "primary",
  },
  sideB: extractSide(imf, imfGdpPct, "% of GDP", "secondary"),
});

// ---- integrity ------------------------------------------------------------
if (new Set(records.map((r) => r.id)).size !== records.length) fail("duplicate crosscheck ids");
const counts = records.reduce((acc, r) => ((acc[r.status] = (acc[r.status] || 0) + 1), acc), {});
if (!counts.confirming || !counts.discrepancy || !counts["different-basis"]) {
  fail(`expected all three statuses present, got ${JSON.stringify(counts)}`);
}
// At least one primary×primary and one primary×secondary pair each way.
if (!records.some((r) => r.sideA.tier === "primary" && r.sideB.tier === "primary")) {
  fail("missing primary×primary pair");
}
if (!records.some((r) => r.sideA.tier === "primary" && r.sideB.tier === "secondary")) {
  fail("missing primary×secondary pair");
}
// Domestic USD sanity: CBK's published USD parts must sum to its USD total.
if (Math.abs(cbkUsdDomBn + cbkExtUsdBn - 103.9) > 0.05) {
  fail(`cbk weekly USD parts ${cbkUsdDomBn}+${cbkExtUsdBn} != US$103.9bn`);
}

const meta = {
  dataset: "crosschecks",
  description:
    "Pairwise cross-checks of the same figure as published by two sources: primary Kenyan sources against each other and against secondary international sources (World Bank, IMF). Discrepancies and non-comparable bases are recorded explicitly — no side is silently preferred.",
  lastUpdated: LAST_UPDATED,
  sources: [
    { name: pdmo.headers.source, url: pdmo.headers.url, reportDate: pdmo.headers.reportDate },
    { name: cbkWeekly.headers.source, url: cbkWeekly.headers.url, reportDate: cbkWeekly.headers.reportDate },
    { name: cbkGfs.headers.source, url: cbkGfs.headers.url, reportDate: cbkGfs.headers.reportDate },
    { name: wb.headers.source, url: wb.headers.url, reportDate: wb.headers.reportDate },
    { name: imf.headers.source, url: imf.headers.url, reportDate: imf.headers.reportDate },
    { name: treasury.headers.source, url: treasury.headers.url, reportDate: treasury.headers.reportDate },
  ],
  notes: [
    "Status rules: confirming → gapPct <= 1.0; discrepancy → gapPct > 1.0; different-basis → gapPct null with basisNote explaining non-comparability.",
    "Evidence tier describes the evidence actually retrieved, not only the original institution: media relays are secondary; originalPublisher is stored separately. retrievedAt is null when no retrieval timestamp was recorded.",
    "Secondary sources (World Bank, IMF) are verification-only: never preferred over primary Kenyan sources, never used to adjust them.",
    "Figures are recorded exactly as published (units and dates kept per side); no conversion, interpolation or estimation is applied.",
  ],
};

const outDir = join(ROOT, "kenya-county-data", "data", "crosschecks");
writeFileSync(join(outDir, "crosschecks.json"), `${JSON.stringify({ _meta: meta, records }, null, 2)}\n`);

const ts = `// Generated by kenya-county-data/ingestion/verification/fetch_crosschecks.mjs.
// Do not edit by hand — run npm run data:crosschecks.

import type { CrossCheckRecord, SourceTier } from "../lib/types";

export const CROSSCHECKS_META = ${JSON.stringify(meta, null, 2)} as const;

export const CROSSCHECKS: CrossCheckRecord[] = ${JSON.stringify(records, null, 2)};

export type { SourceTier };
`;
writeFileSync(join(ROOT, "src", "data", "crosschecks.ts"), ts);

console.log(`crosschecks: ${records.length} records written (${JSON.stringify(counts)})`);
