// Validate all data/*.json files against structural rules + county code coverage.
// Usage: node kenya-county-data/ingestion/validation/validate.mjs   (exit 1 on errors)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

const DATA = join(dirname(new URL(import.meta.url).pathname), "../../data");
const errors = [];
const warnings = [];

function load(rel) {
  return JSON.parse(readFileSync(join(DATA, rel), "utf8"));
}

const master = load("counties/county_master.json");
const codes = new Set(master.counties.map((c) => c.code));
const names = new Set(master.counties.map((c) => c.name));

if (master.counties.length !== 47) errors.push(`county_master has ${master.counties.length} counties, expected 47`);
for (const c of master.counties) {
  if (!(c.code >= 1 && c.code <= 47)) errors.push(`bad code ${c.code}`);
  if (!c.governor?.name) errors.push(`${c.name}: missing governor`);
  if (!c.senator?.name) warnings.push(`${c.name}: missing senator`);
  if (!c.womanRepresentative?.name) warnings.push(`${c.name}: missing woman rep`);
  if (typeof c.population2019 !== "number" || c.population2019 <= 0) errors.push(`${c.name}: bad population`);
}

const geo = load("counties/county_boundaries.geojson");
if (geo.type !== "FeatureCollection" || geo.features.length !== 47) errors.push("geojson must have 47 features");
for (const f of geo.features) {
  const [lon, lat] = f.geometry.coordinates;
  if (lon < 32 || lon > 42 || lat < -5 || lat > 5) errors.push(`centroid out of Kenya bounds: ${f.properties.name}`);
}

const domains = ["demographics/demographics.json", "elections/elections_2022.json", "finance/finance.json", "governance/governance.json", "health/health.json", "education/education.json", "agriculture/agriculture.json", "infrastructure/infrastructure.json", "projects/projects.json", "procurement/procurement.json", "environment/environment.json"];
for (const d of domains) {
  const j = load(d);
  const countyMap = j.counties ?? (d.startsWith("finance") ? null : null);
  if (d.startsWith("finance")) {
    for (const r of j.counties) {
      if (!names.has(r.countyName)) errors.push(`finance: unknown county ${r.countyName}`);
      if (r.overallAbsorption != null && (r.overallAbsorption < 0 || r.overallAbsorption > 100)) errors.push(`finance: absorption out of range ${r.countyName}`);
      if (!r.source) errors.push(`finance: missing source ${r.countyName}`);
    }
    continue;
  }
  const keys = Object.keys(countyMap);
  if (keys.length !== 47) errors.push(`${d}: ${keys.length} county entries, expected 47`);
  for (const k of keys) {
    if (!names.has(k)) errors.push(`${d}: unknown county ${k}`);
    if (countyMap[k].countyCode !== master.counties.find((c) => c.name === k)?.code) errors.push(`${d}: code mismatch ${k}`);
  }
}

// Budget absorption dataset (CoB BIRR): structure, ranges, source attribution,
// and published-vs-computed absorption consistency.
const abs = load("absorption/absorption.json");
if (!Array.isArray(abs.records) || abs.records.length < 1) {
  errors.push("absorption: records array missing or empty");
} else {
  const absIds = new Set();
  const LEVELS = new Set(["national", "county"]);
  const PERIODS = new Set(["quarter", "half-year", "annual"]);
  for (const r of abs.records) {
    const tag = `absorption:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("absorption: record without string id");
    else if (absIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else absIds.add(r.id);
    if (!LEVELS.has(r.level)) errors.push(`${tag}: bad level ${r.level}`);
    if (r.level === "national" && r.entity != null) errors.push(`${tag}: national record must not name an entity`);
    if (r.level === "county" && r.entity != null && !names.has(r.entity)) errors.push(`${tag}: unknown county ${r.entity}`);
    if (!/^\d{4}\/\d{2}$/.test(r.fiscalYear ?? "")) errors.push(`${tag}: bad fiscalYear ${r.fiscalYear}`);
    if (!PERIODS.has(r.reportingPeriod)) errors.push(`${tag}: bad reportingPeriod ${r.reportingPeriod}`);
    if (!(typeof r.approvedBudget === "number" && r.approvedBudget > 0)) errors.push(`${tag}: approvedBudget must be > 0`);
    if (!(typeof r.actualExpenditure === "number" && r.actualExpenditure >= 0)) errors.push(`${tag}: actualExpenditure must be >= 0`);
    if (!(typeof r.overallAbsorption === "number" && r.overallAbsorption >= 0 && r.overallAbsorption <= 100)) {
      errors.push(`${tag}: overallAbsorption out of range`);
    } else if (r.approvedBudget > 0) {
      const computed = (r.actualExpenditure / r.approvedBudget) * 100;
      if (Math.abs(computed - r.overallAbsorption) > 0.6) {
        errors.push(`${tag}: overall ${r.overallAbsorption}% != computed ${computed.toFixed(2)}%`);
      }
    }
    for (const k of ["recurrentAbsorption", "developmentAbsorption"]) {
      const v = r[k];
      if (v != null && !(typeof v === "number" && v >= 0 && v <= 100)) errors.push(`${tag}: ${k} out of range`);
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate ${r.sourceReportDate}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!abs._meta?.lastUpdated) warnings.push("absorption: _meta.lastUpdated missing");
  if (!Array.isArray(abs._meta?.sources) || abs._meta.sources.length < 1) errors.push("absorption: _meta.sources missing");
}

// Tender anomalies dataset: structure, enums, per-record source attribution,
// county-entity resolution, and reporting-date/last-updated formats.
const ta = load("tender-anomalies/tender-anomalies.json");
const TA_TYPES = new Set(["conflict_of_interest", "restricted_procurement_abuse", "contract_variation", "missing_documentation", "shell_related_companies", "advance_payment_incomplete_work", "tender_splitting", "failure_to_declare_interest", "other"]);
const TA_STATUS = new Set(["under_investigation", "charged", "resolved", "flagged_in_audit"]);
if (!Array.isArray(ta.records) || ta.records.length < 1) {
  errors.push("tender-anomalies: records array missing or empty");
} else {
  const taIds = new Set();
  for (const r of ta.records) {
    const tag = `tender-anomalies:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("tender-anomalies: record without string id");
    else if (taIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else taIds.add(r.id);
    if (!r.entity || typeof r.entity !== "string") errors.push(`${tag}: missing entity`);
    else {
      const m = r.entity.match(/^(?:County Government of (.+)|(.+) County)$/);
      const name = m && (m[1] ?? m[2]);
      if (name && !names.has(name)) errors.push(`${tag}: unknown county entity ${r.entity}`);
    }
    if (!TA_TYPES.has(r.anomalyType)) errors.push(`${tag}: bad anomalyType ${r.anomalyType}`);
    if (!TA_STATUS.has(r.status)) errors.push(`${tag}: bad status ${r.status}`);
    if (r.amountKes != null && !(typeof r.amountKes === "number" && r.amountKes > 0)) errors.push(`${tag}: amountKes must be null or > 0`);
    if (r.tenderReference != null && typeof r.tenderReference !== "string") errors.push(`${tag}: bad tenderReference`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.reportingDate ?? "")) errors.push(`${tag}: bad reportingDate ${r.reportingDate}`);
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!ta._meta?.lastUpdated) errors.push("tender-anomalies: _meta.lastUpdated missing");
  if (!Array.isArray(ta._meta?.sources) || ta._meta.sources.length < 1) errors.push("tender-anomalies: _meta.sources missing");
}

// Sourced CECM dataset: structure, county resolution, per-record source
// attribution, and date formats. appointment_date may be null (the cited
// extract does not state one) but must be a full date when present.
const cecm = load("cecm/cecm.json");
if (!Array.isArray(cecm.records) || cecm.records.length < 1) {
  errors.push("cecm: records array missing or empty");
} else {
  const cecmIds = new Set();
  const cecmPairs = new Set();
  for (const r of cecm.records) {
    const tag = `cecm:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("cecm: record without string id");
    else if (cecmIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else cecmIds.add(r.id);
    if (!r.county || !names.has(r.county)) errors.push(`${tag}: unknown county ${r.county}`);
    if (!r.name || typeof r.name !== "string") errors.push(`${tag}: missing name`);
    if (!r.portfolio || typeof r.portfolio !== "string") errors.push(`${tag}: missing portfolio`);
    const pair = `${r.county}|${r.name}|${r.portfolio}`;
    if (cecmPairs.has(pair)) errors.push(`${tag}: duplicate county/name/portfolio`);
    else cecmPairs.add(pair);
    if (r.appointmentDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(r.appointmentDate)) {
      errors.push(`${tag}: bad appointmentDate ${r.appointmentDate}`);
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!cecm._meta?.lastUpdated) errors.push("cecm: _meta.lastUpdated missing");
  if (!Array.isArray(cecm._meta?.sources) || cecm._meta.sources.length < 1) errors.push("cecm: _meta.sources missing");
  if (cecm._meta?.recordCount !== cecm.records.length) errors.push("cecm: _meta.recordCount mismatch");
  if (!(cecm._meta?.countiesCovered >= 1 && cecm._meta.countiesCovered <= 47)) errors.push("cecm: bad _meta.countiesCovered");
  // Coverage split: counties with records vs explicit gaps (never placeholders).
  const cov = cecm._meta?.coverage?.covered;
  const gapList = cecm._meta?.coverage?.gaps;
  if (!Array.isArray(cov) || !Array.isArray(gapList)) {
    errors.push("cecm: _meta.coverage missing");
  } else {
    const covSet = new Set(cov);
    const gapSet = new Set(gapList);
    if (cov.length !== covSet.size || gapList.length !== gapSet.size) errors.push("cecm: coverage lists contain duplicates");
    if (cov.length + gapList.length !== 47) errors.push(`cecm: coverage split ${cov.length}+${gapList.length} != 47`);
    if (cecm._meta?.coverage?.coveredCount !== cov.length || cecm._meta?.coverage?.gapCount !== gapList.length) {
      errors.push("cecm: coverage counts mismatch");
    }
    if (cecm._meta?.countiesCovered !== cov.length) errors.push("cecm: countiesCovered != coverage.coveredCount");
    const countiesWithRecords = new Set(cecm.records.map((r) => r.county));
    for (const n of cov) {
      if (!names.has(n)) errors.push(`cecm: coverage covered unknown county ${n}`);
      if (gapSet.has(n)) errors.push(`cecm: county listed as both covered and gap: ${n}`);
      if (!countiesWithRecords.has(n)) errors.push(`cecm: coverage covered but no records: ${n}`);
    }
    for (const n of gapList) {
      if (!names.has(n)) errors.push(`cecm: coverage gap unknown county ${n}`);
      if (countiesWithRecords.has(n)) errors.push(`cecm: gap county has records: ${n}`);
    }
    for (const n of countiesWithRecords) {
      if (!covSet.has(n)) errors.push(`cecm: records county missing from coverage: ${n}`);
    }
  }
}

// Public debt dataset: structure, enums, published-share ranges, per-stock-date
// cross-checks (domestic + external = total; holder and instrument annex sums equal
// the domestic stock), attribution and date formats.
const pd = load("debt/public-debt.json");
const PD_KINDS = new Set(["stock", "creditor", "domestic-holder", "domestic-instrument"]);
if (!Array.isArray(pd.records) || pd.records.length < 1) {
  errors.push("public-debt: records array missing or empty");
} else {
  const pdIds = new Set();
  const stockByDate = new Map();
  const holderSum = new Map();
  const instSum = new Map();
  for (const r of pd.records) {
    const tag = `public-debt:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("public-debt: record without string id");
    else if (pdIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else pdIds.add(r.id);
    if (!PD_KINDS.has(r.kind)) errors.push(`${tag}: bad kind ${r.kind}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.asOf ?? "")) errors.push(`${tag}: bad asOf ${r.asOf}`);
    if (!(typeof r.amountB === "number" && r.amountB > 0)) errors.push(`${tag}: amountB must be > 0`);
    if (r.sharePct != null && !(typeof r.sharePct === "number" && r.sharePct > 0 && r.sharePct <= 100)) {
      errors.push(`${tag}: sharePct out of range`);
    }
    if (r.kind === "stock") {
      const v = stockByDate.get(r.asOf) ?? {};
      if (r.label === "Total public debt") v.total = r.amountB;
      else if (r.label === "Domestic debt") v.dom = r.amountB;
      else if (r.label === "External debt") v.ext = r.amountB;
      stockByDate.set(r.asOf, v);
    }
    if (r.kind === "domestic-holder") holderSum.set(r.asOf, (holderSum.get(r.asOf) ?? 0) + r.amountB);
    if (r.kind === "domestic-instrument") instSum.set(r.asOf, (instSum.get(r.asOf) ?? 0) + r.amountB);
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate ${r.sourceReportDate}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  for (const [asOf, v] of stockByDate) {
    if (v.total != null && v.dom != null && v.ext != null && Math.abs(v.dom + v.ext - v.total) > 0.11) {
      errors.push(`public-debt: stock ${asOf}: domestic + external != total`);
    }
  }
  for (const [asOf, sum] of holderSum) {
    const dom = stockByDate.get(asOf)?.dom;
    if (dom != null && Math.abs(sum - dom) > 0.11) errors.push(`public-debt: holders ${asOf}: sum != domestic stock`);
  }
  for (const [asOf, sum] of instSum) {
    const dom = stockByDate.get(asOf)?.dom;
    if (dom != null && Math.abs(sum - dom) > 0.11) errors.push(`public-debt: instruments ${asOf}: sum != domestic stock`);
  }
  if (!pd._meta?.lastUpdated) errors.push("public-debt: _meta.lastUpdated missing");
  if (!Array.isArray(pd._meta?.sources) || pd._meta.sources.length < 1) errors.push("public-debt: _meta.sources missing");
}

// Source-specific debt/fiscal register: published units, nulls, provisional
// flags, pairwise provenance, and reconciliation arithmetic. This is separate
// from the legacy public-debt and crosschecks vocabularies above.
const ds = load("debt/source-series.json");
const DS_KINDS = new Set(["stock", "creditor", "domestic-holder", "domestic-instrument", "fiscal-revenue", "fiscal-expenditure", "fiscal-financing", "share", "holder-share"]);
const DS_UNITS = new Set(["Ksh billions", "Ksh millions", "USD billions", "USD millions", "percent"]);
const DS_STATUSES = new Set(["match", "material difference", "one source only", "not comparable"]);
if (!Array.isArray(ds.records) || ds.records.length < 1) {
  errors.push("debt-source-series: records array missing or empty");
} else {
  const dsIds = new Set();
  const dsById = new Map();
  for (const r of ds.records) {
    const tag = `debt-source-series:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("debt-source-series: record without string id");
    else if (dsIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else { dsIds.add(r.id); dsById.set(r.id, r); }
    if (!DS_KINDS.has(r.kind)) errors.push(`${tag}: bad kind ${r.kind}`);
    if (!DS_UNITS.has(r.unit)) errors.push(`${tag}: bad unit ${r.unit}`);
    if (r.amount !== null && !(typeof r.amount === "number" && Number.isFinite(r.amount))) errors.push(`${tag}: amount must be finite or null`);
    if (r.sharePct !== null && !(typeof r.sharePct === "number" && Number.isFinite(r.sharePct) && r.sharePct >= 0 && r.sharePct <= 100)) errors.push(`${tag}: sharePct must be 0–100 or null`);
    if (r.amount === null && r.sharePct === null && !/null|'-'/i.test(r.basis ?? "")) errors.push(`${tag}: null amount needs an explicit published-null basis`);
    if (r.asOf !== null && !/^\d{4}-\d{2}-\d{2}$/.test(r.asOf ?? "")) errors.push(`${tag}: bad asOf`);
    if (!r.series || !r.label || !r.basis) errors.push(`${tag}: missing series/label/basis`);
    if (typeof r.provisional !== "boolean") errors.push(`${tag}: provisional must be boolean`);
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated`);
    if (!r.extract) errors.push(`${tag}: missing extract provenance`);
  }
  if (ds._meta?.recordCount !== ds.records.length) errors.push("debt-source-series: _meta.recordCount mismatch");
  if (!Array.isArray(ds._meta?.sources) || ds._meta.sources.length < 1) errors.push("debt-source-series: _meta.sources missing");
  const toKshBillions = (r) => {
    if (r.amount === null) return null;
    if (r.unit === "Ksh billions") return r.amount;
    if (r.unit === "Ksh millions") return r.amount / 1000;
    return null;
  };
  if (!Array.isArray(ds.reconciliations) || ds.reconciliations.length < 1) {
    errors.push("debt-source-series: reconciliations array missing or empty");
  } else {
    const reconIds = new Set();
    for (const r of ds.reconciliations) {
      const tag = `debt-source-series-reconciliation:${r.id ?? "<no id>"}`;
      if (!r.id || reconIds.has(r.id)) errors.push(`${tag}: missing/duplicate id`);
      else reconIds.add(r.id);
      if (!DS_STATUSES.has(r.status)) errors.push(`${tag}: bad status ${r.status}`);
      if (!r.basisNote) errors.push(`${tag}: missing basisNote`);
      const left = r.left ? dsById.get(r.left.observationId) : null;
      const right = r.right ? dsById.get(r.right.observationId) : null;
      if (r.left && !left) errors.push(`${tag}: left observation missing`);
      if (r.right && !right) errors.push(`${tag}: right observation missing`);
      if (r.status === "one source only" && Boolean(r.left) === Boolean(r.right)) errors.push(`${tag}: one-source-only requires exactly one side`);
      if (["match", "material difference"].includes(r.status) && (!left || !right || r.differenceKshBillions === null)) errors.push(`${tag}: paired status requires two values and a difference`);
      if (r.status === "not comparable" && r.differenceKshBillions !== null) errors.push(`${tag}: not-comparable difference must be null`);
      if (left && right) {
        const a = toKshBillions(left);
        const b = toKshBillions(right);
        if (a !== null && b !== null && r.differenceKshBillions !== null) {
          const expected = b - a;
          if (Math.abs(expected - r.differenceKshBillions) > 0.000001) errors.push(`${tag}: difference is not right minus left`);
          const expectedStatus = Math.abs(expected) <= (r.materialityThresholdKshBillions ?? 0.1) + 1e-9 ? "match" : "material difference";
          if (r.status !== expectedStatus) errors.push(`${tag}: status does not follow the documented rounding rule`);
        }
      }
    }
    if (ds._meta?.reconciliationCount !== ds.reconciliations.length) errors.push("debt-source-series: _meta.reconciliationCount mismatch");
    // Regression anchors: these are source discrepancies, not values to smooth.
    const august = ds.reconciliations.find((r) => r.id === "recon-treasury-cbk-2026-08-domestic");
    if (!august || august.status !== "material difference" || Math.abs((august.differenceKshBillions ?? 0) - 7.63) > 0.000001) {
      errors.push("debt-source-series: August CBK/Treasury domestic discrepancy was not preserved");
    }
    const nullGrant = ds.records.find((r) => r.period === "FY 2026/27" && r.asOf === "2026-07-31" && r.group === "grants");
    if (!nullGrant || nullGrant.amount !== null || !nullGrant.provisional) errors.push("debt-source-series: July grants must remain a provisional null");
    const sepCbk = ds.records.find((r) => r.series === "cbk-weekly-2026-12-24-table-10" && r.asOf === "2026-09-30" && r.group === "total");
    if (!sepCbk?.provisional) errors.push("debt-source-series: CBK September Table 10 provisional flag missing");
    const table7Shares = ds.records.filter((r) => r.series === "cbk-weekly-2026-12-24-table-7" && r.unit === "percent");
    if (table7Shares.length !== 16 || new Set(table7Shares.map((r) => r.asOf)).size !== 8 || table7Shares.some((r) => !r.basis.includes("distinct from Table 8"))) {
      errors.push("debt-source-series: CBK Table 7 securities-share rows must be retained on a distinct basis");
    }
    const chart2Shares = ds.records.filter((r) => r.series === "treasury-bulletin-2026-09-chart-2");
    if (chart2Shares.length !== 6 || chart2Shares.some((r) => r.unit !== "percent" || r.amount !== null || r.sharePct === null)) {
      errors.push("debt-source-series: Treasury Chart 2 category shares must remain published percentages");
    }
  }
}

// Audit opinions dataset: structure, opinion/count exclusivity, complete-distribution
// sum checks, entity resolution, attribution and date formats.
const ao = load("audit/audit-opinions.json");
const AO_LEVELS = new Set(["national", "county"]);
const AO_OPINIONS = new Set(["Unmodified", "Qualified", "Adverse", "Disclaimer", "Not Audited"]);
const AO_COUNT_KEYS = ["unmodifiedN", "qualifiedN", "adverseN", "disclaimerN"];
if (!Array.isArray(ao.records) || ao.records.length < 1) {
  errors.push("audit-opinions: records array missing or empty");
} else {
  const aoIds = new Set();
  for (const r of ao.records) {
    const tag = `audit-opinions:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("audit-opinions: record without string id");
    else if (aoIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else aoIds.add(r.id);
    if (!AO_LEVELS.has(r.level)) errors.push(`${tag}: bad level ${r.level}`);
    if (!/^\d{4}\/\d{2}$/.test(r.fiscalYear ?? "")) errors.push(`${tag}: bad fiscalYear ${r.fiscalYear}`);
    if (r.level === "county" && r.entity != null && !names.has(r.entity)) errors.push(`${tag}: unknown county entity ${r.entity}`);
    if (r.level === "national" && r.entity != null && typeof r.entity !== "string") errors.push(`${tag}: bad entity`);
    const counts = AO_COUNT_KEYS.map((k) => r[k]);
    if (r.opinion != null) {
      if (!AO_OPINIONS.has(r.opinion)) errors.push(`${tag}: bad opinion ${r.opinion}`);
      if (counts.some((c) => c != null)) errors.push(`${tag}: opinion record must not carry counts`);
    } else {
      if (r.entity != null) errors.push(`${tag}: aggregate record must not carry an entity`);
      if (counts.every((c) => c == null)) errors.push(`${tag}: aggregate without published counts`);
      if (counts.every((c) => c != null)) {
        const sum = counts.reduce((a, b) => a + b, 0);
        if (r.auditedN == null) errors.push(`${tag}: complete counts require auditedN`);
        else if (sum !== r.auditedN) errors.push(`${tag}: counts sum ${sum} != auditedN ${r.auditedN}`);
      }
    }
    for (const k of [...AO_COUNT_KEYS, "auditedN"]) {
      const v = r[k];
      if (v != null && !(typeof v === "number" && Number.isInteger(v) && v >= 0)) errors.push(`${tag}: bad ${k} ${v}`);
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate ${r.sourceReportDate}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!ao._meta?.lastUpdated) errors.push("audit-opinions: _meta.lastUpdated missing");
  if (!Array.isArray(ao._meta?.sources) || ao._meta.sources.length < 1) errors.push("audit-opinions: _meta.sources missing");
}

// Pending bills dataset: structure, ranges, entity resolution, attribution and
// date formats. Records are as published and never summed across sources.
const pb = load("pending-bills/pending-bills.json");
const PB_LEVELS = new Set(["national", "county"]);
if (!Array.isArray(pb.records) || pb.records.length < 1) {
  errors.push("pending-bills: records array missing or empty");
} else {
  const pbIds = new Set();
  for (const r of pb.records) {
    const tag = `pending-bills:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("pending-bills: record without string id");
    else if (pbIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else pbIds.add(r.id);
    if (!PB_LEVELS.has(r.level)) errors.push(`${tag}: bad level ${r.level}`);
    if (!/^\d{4}\/\d{2}$/.test(r.fiscalYear ?? "")) errors.push(`${tag}: bad fiscalYear ${r.fiscalYear}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.asOf ?? "")) errors.push(`${tag}: bad asOf ${r.asOf}`);
    if (r.level === "county" && r.entity != null && !names.has(r.entity)) errors.push(`${tag}: unknown county entity ${r.entity}`);
    if (r.level === "national" && r.entity != null && (typeof r.entity !== "string" || r.entity === "")) {
      errors.push(`${tag}: bad national entity`);
    }
    if (!(typeof r.amountM === "number" && r.amountM > 0)) errors.push(`${tag}: amountM must be > 0`);
    for (const k of ["stateCorporationsM", "mdasM", "executiveM", "assemblyM", "donorFundedM"]) {
      const v = r[k];
      if (v != null && !(typeof v === "number" && v > 0)) errors.push(`${tag}: ${k} must be null or > 0`);
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: missing https sourceUrl`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate ${r.sourceReportDate}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated ${r.lastUpdated}`);
  }
  if (!pb._meta?.lastUpdated) errors.push("pending-bills: _meta.lastUpdated missing");
  if (!Array.isArray(pb._meta?.sources) || pb._meta.sources.length < 1) errors.push("pending-bills: _meta.sources missing");
}

// Summarized Auditor-General report findings: verbatim-asserted summaries with
// explicit gaps (fiscalYear null when unstated; only retrieved counties present).
const af = load("audit/audit-findings.json");
if (!Array.isArray(af.records) || af.records.length < 1) {
  errors.push("audit-findings: records array missing or empty");
} else {
  const afIds = new Set();
  let afCounties = 0;
  for (const r of af.records) {
    const tag = `audit-findings:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("audit-findings: record without string id");
    else if (afIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else afIds.add(r.id);
    if (!["national", "county"].includes(r.level)) errors.push(`${tag}: bad level ${r.level}`);
    if (r.level === "county") {
      if (typeof r.entity !== "string" || !names.has(r.entity)) errors.push(`${tag}: county entity not in county_master: ${r.entity}`);
      else afCounties += 1;
    } else if (r.entity !== null) {
      errors.push(`${tag}: national-level record must have entity null`);
    }
    if (r.fiscalYear !== null && !/^\d{4}\/\d{2}$/.test(r.fiscalYear)) {
      errors.push(`${tag}: bad fiscalYear ${r.fiscalYear} (null allowed when unstated)`);
    }
    if (typeof r.summary !== "string" || r.summary.length < 40) errors.push(`${tag}: summary missing or too short`);
    if (!Array.isArray(r.keyIssues) || r.keyIssues.length < 1) errors.push(`${tag}: keyIssues must be a non-empty array`);
    else {
      for (const q of r.keyIssues) {
        if (typeof q !== "string" || q.length < 30) errors.push(`${tag}: keyIssue must be a verbatim quote (>=30 chars)`);
      }
    }
    if (!r.source) errors.push(`${tag}: missing source`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: sourceUrl must be https`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated`);
  }
  if (afCounties < 10) errors.push(`audit-findings: only ${afCounties} counties covered`);
  if (!af._meta?.lastUpdated) errors.push("audit-findings: _meta.lastUpdated missing");
  if (!Array.isArray(af._meta?.sources) || af._meta.sources.length < 1) errors.push("audit-findings: _meta.sources missing");
}

// ---- verified-data layer: source registry, cross-checks, gazette notices ----
const vs = load("verified-sources/verified-sources.json");
const VS_CATEGORIES = new Set([
  "cbk", "pdmo", "treasury", "cob", "oag", "eacc-odpp",
  "ppra-ppard", "knbs", "gazette", "crb", "wb-imf",
]);
const VS_TIERS = new Set(["primary", "secondary"]);
const VS_STATUSES = new Set(["figures-ingested", "registered"]);
const VS_RETRIEVALS = new Set(["direct-fetch", "search-index", "via-published-report", "registered-only"]);
if (!Array.isArray(vs.records) || vs.records.length < 1) {
  errors.push("verified-sources: records array missing or empty");
} else {
  const vsIds = new Set();
  for (const r of vs.records) {
    const tag = `verified-sources:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("verified-sources: record without string id");
    else if (vsIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else vsIds.add(r.id);
    if (!VS_CATEGORIES.has(r.category)) errors.push(`${tag}: unknown category ${r.category}`);
    if (!VS_TIERS.has(r.tier)) errors.push(`${tag}: bad tier ${r.tier}`);
    if (!VS_STATUSES.has(r.status)) errors.push(`${tag}: bad status ${r.status}`);
    if (!VS_RETRIEVALS.has(r.retrieval)) errors.push(`${tag}: bad retrieval ${r.retrieval}`);
    if (!r.publisher) errors.push(`${tag}: missing publisher`);
    if (typeof r.officialUrl !== "string" || !r.officialUrl.startsWith("https://")) {
      errors.push(`${tag}: officialUrl must be https`);
    }
    if (!Array.isArray(r.usedIn)) errors.push(`${tag}: usedIn must be an array`);
    else if (r.status === "figures-ingested" && r.usedIn.length < 1) {
      errors.push(`${tag}: figures-ingested requires non-empty usedIn`);
    } else if (r.status === "registered" && r.usedIn.length !== 0) {
      errors.push(`${tag}: registered source must have empty usedIn`);
    }
    if (typeof r.notes !== "string" || r.notes.length < 40) errors.push(`${tag}: notes must explain provenance`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated`);
    // Tier rule: primary = official Kenyan source; secondary = World Bank / IMF only.
    const shouldBeSecondary = r.category === "wb-imf";
    if (shouldBeSecondary !== (r.tier === "secondary")) {
      errors.push(`${tag}: tier ${r.tier} violates primary-Kenyan vs secondary-international rule`);
    }
  }
  // All eleven supported source categories must be present.
  const seenCats = new Set(vs.records.map((r) => r.category));
  for (const c of VS_CATEGORIES) {
    if (!seenCats.has(c)) errors.push(`verified-sources: missing required category ${c}`);
  }
  if (vs.records.length !== VS_CATEGORIES.size) {
    errors.push(`verified-sources: ${vs.records.length} records, expected ${VS_CATEGORIES.size} (one per category)`);
  }
  if (!vs._meta?.lastUpdated) errors.push("verified-sources: _meta.lastUpdated missing");
}

const xc = load("crosschecks/crosschecks.json");
const XC_STATUS = new Set(["confirming", "discrepancy", "different-basis"]);
const XC_TIERS = new Set(["primary", "secondary"]);
if (!Array.isArray(xc.records) || xc.records.length < 1) {
  errors.push("crosschecks: records array missing or empty");
} else {
  const xcIds = new Set();
  const xcStatuses = new Set();
  let hasPrimaryPair = false;
  let hasSecondaryPair = false;
  for (const r of xc.records) {
    const tag = `crosschecks:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("crosschecks: record without string id");
    else if (xcIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else xcIds.add(r.id);
    if (!XC_STATUS.has(r.status)) errors.push(`${tag}: bad status ${r.status}`);
    else xcStatuses.add(r.status);
    if (!r.topic || !r.figure) errors.push(`${tag}: missing topic/figure`);
    if (typeof r.basisNote !== "string" || r.basisNote.length < 25) {
      errors.push(`${tag}: basisNote must explain the comparison`);
    }
    for (const [key, side] of [["sideA", r.sideA], ["sideB", r.sideB]]) {
      if (!side || typeof side !== "object") { errors.push(`${tag}: ${key} missing`); continue; }
      if (typeof side.value !== "number" || !Number.isFinite(side.value) || side.value <= 0) {
        errors.push(`${tag}: ${key}.value must be a positive finite number`);
      }
      if (!side.unit) errors.push(`${tag}: ${key}.unit missing`);
      if (typeof side.source !== "string" || !side.source) errors.push(`${tag}: ${key}.source missing`);
      if (typeof side.sourceUrl !== "string" || !side.sourceUrl.startsWith("https://")) {
        errors.push(`${tag}: ${key}.sourceUrl must be https`);
      }
      if (!/^\d{4}(-\d{2}){0,2}$/.test(side.reportDate ?? "")) errors.push(`${tag}: ${key}.bad reportDate ${side.reportDate}`);
      if (!XC_TIERS.has(side.tier)) errors.push(`${tag}: ${key}.bad tier ${side.tier}`);
    }
    if (r.sideA?.tier === "primary" && r.sideB?.tier === "primary") hasPrimaryPair = true;
    if ((r.sideA?.tier === "primary" && r.sideB?.tier === "secondary") ||
        (r.sideA?.tier === "secondary" && r.sideB?.tier === "primary")) hasSecondaryPair = true;
    // Status/gapPct rules: confirming ≤1.0; discrepancy >1.0; different-basis null.
    const sameUnit = r.sideA?.unit === r.sideB?.unit;
    if (r.status === "confirming" || r.status === "discrepancy") {
      if (!sameUnit) errors.push(`${tag}: ${r.status} requires same unit on both sides`);
      if (typeof r.gapPct !== "number" || !Number.isFinite(r.gapPct)) {
        errors.push(`${tag}: ${r.status} requires a numeric gapPct`);
      } else if (r.status === "confirming" && r.gapPct > 1.0) {
        errors.push(`${tag}: confirming gapPct ${r.gapPct} > 1.0`);
      } else if (r.status === "discrepancy" && r.gapPct <= 1.0) {
        errors.push(`${tag}: discrepancy gapPct ${r.gapPct} <= 1.0`);
      }
    } else if (r.status === "different-basis" && r.gapPct != null) {
      errors.push(`${tag}: different-basis must carry null gapPct`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated`);
  }
  for (const s of XC_STATUS) {
    if (!xcStatuses.has(s)) errors.push(`crosschecks: status '${s}' never occurs`);
  }
  if (!hasPrimaryPair) errors.push("crosschecks: missing primary×primary pair");
  if (!hasSecondaryPair) errors.push("crosschecks: missing primary×secondary pair (secondary verification)");
  if (!xc._meta?.lastUpdated) errors.push("crosschecks: _meta.lastUpdated missing");
  if (!Array.isArray(xc._meta?.sources) || xc._meta.sources.length < 1) {
    errors.push("crosschecks: _meta.sources missing");
  }
}

const gz = load("gazette/gazette.json");
if (!Array.isArray(gz.records) || gz.records.length < 1) {
  errors.push("gazette: records array missing or empty");
} else {
  const gzIds = new Set();
  for (const r of gz.records) {
    const tag = `gazette:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string") errors.push("gazette: record without string id");
    else if (gzIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else gzIds.add(r.id);
    if (typeof r.appointee !== "string" || !r.appointee) errors.push(`${tag}: missing appointee`);
    if (typeof r.position !== "string" || !r.position) errors.push(`${tag}: missing position`);
    if (typeof r.instrument !== "string" || !r.instrument) errors.push(`${tag}: missing instrument`);
    if (r.noticeNumber != null && (typeof r.noticeNumber !== "string" || r.noticeNumber === "")) {
      errors.push(`${tag}: noticeNumber must be null or a non-empty string`);
    }
    if (r.appointmentDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(r.appointmentDate)) {
      errors.push(`${tag}: bad appointmentDate ${r.appointmentDate}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.gazetteDate ?? "")) errors.push(`${tag}: bad gazetteDate`);
    if (r.term != null && (typeof r.term !== "string" || r.term === "")) errors.push(`${tag}: term must be null or string`);
    if (typeof r.source !== "string" || !r.source.includes("Kenya Gazette")) errors.push(`${tag}: source must name the Kenya Gazette`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: sourceUrl must be https`);
    if (!/^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate ?? "")) errors.push(`${tag}: bad sourceReportDate`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated ?? "")) errors.push(`${tag}: bad lastUpdated`);
    if (r.sourceReportDate !== r.gazetteDate) errors.push(`${tag}: sourceReportDate != gazetteDate`);
  }
  if (!gz._meta?.lastUpdated) errors.push("gazette: _meta.lastUpdated missing");
  if (!Array.isArray(gz._meta?.sources) || gz._meta.sources.length < 1) errors.push("gazette: _meta.sources missing");
}

// Historical officeholders are a separate current-directory boundary. Keep the
// approved four Presidents + two Deputy Presidents scope and validate the
// metadata that the backend history API exposes.
const historical = load("counties/historical-officeholders.json");
const currentRepresentatives = load("counties/representatives.json");
const expectedHistoricalIds = [
  "pres-jomo-kenyatta", "pres-daniel-arap-moi", "pres-mwai-kibaki",
  "pres-uhuru-kenyatta", "dp-ruto", "dp-gachagua",
];
const currentRepIds = new Set(currentRepresentatives.representatives.map((r) => r.id));
const historicalIds = new Set();
if (!Array.isArray(historical.records) || historical.records.length !== 6) {
  errors.push("historical-officeholders: expected exactly six records");
} else {
  for (const r of historical.records) {
    const tag = `historical-officeholders:${r.id ?? "<no id>"}`;
    if (!r.id || typeof r.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(r.id)) errors.push(`${tag}: invalid stable id`);
    else if (historicalIds.has(r.id)) errors.push(`${tag}: duplicate id`);
    else historicalIds.add(r.id);
    if (currentRepIds.has(r.id)) errors.push(`${tag}: id overlaps current representatives`);
    if (r.verified !== false) errors.push(`${tag}: historical records must use verified:false`);
    if (r.isFormer !== true) errors.push(`${tag}: historical records must use isFormer:true`);
    if (r.party !== "") errors.push(`${tag}: historical party must remain blank`);
    if (!r.bioSource || typeof r.bioSource !== "string") errors.push(`${tag}: missing bioSource`);
    if (typeof r.sourceUrl !== "string" || !r.sourceUrl.startsWith("https://")) errors.push(`${tag}: sourceUrl must be https`);
    if (!/^\d{4}(?:-\d{2}-\d{2})?$/.test(r.termStart ?? "") || !/^\d{4}(?:-\d{2}-\d{2})?$/.test(r.termEnd ?? "")) {
      errors.push(`${tag}: invalid term date`);
    }
    if (r.countyCode != null && !codes.has(r.countyCode)) errors.push(`${tag}: unknown countyCode`);
    if (/vice president/i.test(r.title ?? "")) errors.push(`${tag}: Vice Presidents are out of scope`);
  }
  const actualIds = [...historicalIds].sort();
  if (JSON.stringify(actualIds) !== JSON.stringify([...expectedHistoricalIds].sort())) {
    errors.push("historical-officeholders: approved ID set changed");
  }
  const presidents = historical.records.filter((r) => r.title === "President of the Republic of Kenya").length;
  const deputies = historical.records.filter((r) => r.title === "Deputy President of the Republic of Kenya").length;
  if (presidents !== 4 || deputies !== 2) errors.push("historical-officeholders: expected four Presidents and two Deputy Presidents");
}
if (historical._meta?.recordCount !== historical.records?.length) errors.push("historical-officeholders: _meta.recordCount mismatch");

// every JSON file under data/ must parse
(function walk(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".json") || p.endsWith(".geojson")) {
      try { JSON.parse(readFileSync(p, "utf8")); } catch (err) { errors.push(`unparseable ${p}: ${err}`); }
    }
  }
})(DATA);

console.log("validation:", errors.length ? `FAILED (${errors.length})` : "OK", warnings.length ? `warnings: ${warnings.length}` : "");
for (const e of errors) console.log("ERROR:", e);
for (const w of warnings.slice(0, 10)) console.log("warn:", w);
process.exit(errors.length ? 1 : 0);
