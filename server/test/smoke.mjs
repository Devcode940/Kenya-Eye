#!/usr/bin/env node
// Postgres-path smoke test: boots the COMPILED app (dist/main.js) against an embedded
// PostgreSQL (PGlite, real Postgres wasm build) in a throwaway data dir, and asserts the
// same critical behaviour as the jest suite. Run: npm --prefix server run build && npm --prefix server run test:smoke
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, scryptSync } from "node:crypto";
import { createServer } from "node:http";

const here = dirname(fileURLToPath(import.meta.url));
const serverDir = join(here, "..");
const PORT = Number(process.env.SMOKE_PORT ?? 4010);
const BASE = `http://127.0.0.1:${PORT}/api`;
const ADMIN_PASSWORD = "smoke-admin-password";

const salt = randomBytes(16);
const hash = scryptSync(ADMIN_PASSWORD, salt, 32);
const adminHash = `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;

const tmp = mkdtempSync(join(tmpdir(), "kyg-pglite-smoke-"));

// Local Supabase Auth stand-in: the compiled server verifies citizen writes
// against /auth/v1/user; only good-token resolves to a verified account.
const authMock = createServer((req, res) => {
  if (req.url === "/auth/v1/user" && req.headers.authorization === "Bearer good-token") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ id: "user-1", email: "smoke@example.com", user_metadata: { full_name: "SmokeBot Citizen" } }));
    return;
  }
  res.statusCode = 401;
  res.end("{}");
});
await new Promise((resolve) => authMock.listen(0, "127.0.0.1", resolve));
const authPort = authMock.address().port;
const CITIZEN = { Authorization: "Bearer good-token" };

const child = spawn("node", [join(serverDir, "dist", "main.js")], {
  env: {
    ...process.env,
    PORT: String(PORT),
    KYG_DB_DRIVER: "pglite",
    KYG_DB_FILE: join(tmp, "pg"),
    ADMIN_PASSWORD_HASH: adminHash,
    JWT_SECRET: "smoke-test-secret",
    NODE_ENV: "test",
    SUPABASE_URL: `http://127.0.0.1:${authPort}`,
    SUPABASE_ANON_KEY: "smoke-anon-key",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let log = "";
child.stdout.on("data", (d) => (log += d));
child.stderr.on("data", (d) => (log += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok) => {
  results.push([name, ok]);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
};

async function waitForHealth(timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  return false;
}

try {
  if (!(await waitForHealth())) {
    throw new Error(`API did not become healthy in time.\n${log}`);
  }

  const health = await (await fetch(`${BASE}/health`)).json();
  check("health ok + postgres dialect", health.ok === true && health.dialect === "postgres");
  check("47 counties seeded", health.counties === 47);

  const county = await (await fetch(`${BASE}/counties/47`)).json();
  check("county 47 = Nairobi City with representatives", county.name === "Nairobi City" && county.representatives.length > 0);

  const countyDomains = ["health", "education", "agriculture", "infrastructure", "projects", "procurement", "environment", "demographics", "finance", "governance", "elections"];
  for (const domainName of countyDomains) {
    const response = await fetch(`${BASE}/counties/47/${domainName}`);
    const body = await response.json();
    check(`county domain ${domainName} is exposed with a row`, response.status === 200 && body.domain === domainName && body.row !== null);
  }
  const demographicsDomain = await (await fetch(`${BASE}/counties/47/demographics`)).json();
  check("demographics domain carries the official KNBS PDF URL", demographicsDomain.source_url?.startsWith("https://repository.knbs.or.ke/"));
  const healthDomain = await (await fetch(`${BASE}/counties/47/health`)).json();
  check("legacy domain API preserves data availability, partial fields, notes and source URL", Object.hasOwn(healthDomain.row, "data_available") && Array.isArray(healthDomain.row.partial_fields) && Object.hasOwn(healthDomain.row, "note") && Object.hasOwn(healthDomain.row, "source_url"));
  check("generic domain API preserves row coverage fields and dataset note", demographicsDomain.row.dataAvailable === true && Array.isArray(demographicsDomain.row.partialFields) && typeof demographicsDomain.row.datasetNote === "string");

  const bogus = await fetch(`${BASE}/counties/1/definitely-not-a-domain`);
  check("unknown domain → 404", bogus.status === 404);

  const csv = await (await fetch(`${BASE}/finance?format=csv`)).text();
  check("finance CSV export", csv.includes("county,fy,approvedBudget"));

  const anon = await fetch(`${BASE}/feedback`);
  check("anonymous admin route → 401", anon.status === 401);

  const badLogin = await fetch(`${BASE}/auth/admin-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "nope-nope-nope" }),
  });
  check("wrong admin password → 401", badLogin.status === 401);

  const goodLogin = await fetch(`${BASE}/auth/admin-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  const { token } = await goodLogin.json();
  check("admin login → token", goodLogin.status === 200 && typeof token === "string" && token.length > 20);

  const created = await fetch(`${BASE}/feedback`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Smoke", county: "Nakuru", topic: "Water", message: "smoke test submission" }),
  });
  const createdBody = await created.json();
  check("public feedback submit → 201", created.status === 201 && Boolean(createdBody.id));

  const list = await fetch(`${BASE}/feedback`, { headers: { authorization: `Bearer ${token}` } });
  const listBody = await list.json();
  check("admin can list feedback and see ours", list.status === 200 && listBody.some((f) => f.id === createdBody.id));

  const patched = await fetch(`${BASE}/feedback/${createdBody.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ status: "Under review" }),
  });
  const patchedBody = await patched.json();
  check("admin triage PATCH round-trip", patched.status === 200 && patchedBody.history?.length === 2);

  const statsRes = await fetch(`${BASE}/public-stats`);
  const stats = await statsRes.json();
  const representativesPath = join(here, "..", "..", "kenya-county-data", "data", "counties", "representatives.json");
  const representativesDataset = JSON.parse(readFileSync(representativesPath, "utf8"));
  const expectedRepresentativeCount = representativesDataset.representatives.length;
  const representativeRows = representativesDataset.representatives;
  const dagorettiRows = representativeRows.filter((r) => String(r.id).includes("dagoretti-south"));
  check("Dagoretti South appears once under Nairobi City", dagorettiRows.length === 1 && dagorettiRows[0].countyCode === 47 && dagorettiRows[0].name === "Waweru John Kiarie");
  const cynthiaRows = representativeRows.filter((r) => r.name === "Cynthia Muge");
  check("Cynthia Muge cross-role identity collision is explicit and unverified", cynthiaRows.length === 2 && cynthiaRows.every((r) => r.identityReviewStatus === "unresolved" && r.verified === false));
  const currentSenators = representativeRows.filter((r) => r.title?.startsWith("Senator"));
  check("current county Senate directory has 47 rows", currentSenators.length === 47);
  const senatorDates = new Map([["Fatuma Adan Dullo", "2022-08-09"], ["David Wafula Wakoli", "2022-12-30"], ["William Kisang", "2023-01-19"], ["Cheburet Kiprono Chemitei V.", "2025-12-02"]]);
  check("four reconciled senators have effective dates and primary source URLs", [...senatorDates].every(([name, date]) => currentSenators.some((r) => r.name === name && r.effectiveDate === date && r.termEnd === "2027-08-09" && r.sourceUrl?.startsWith("https://") && r.verified === true)));
  check(
    "public-stats is public and reports source-backed counts",
    statsRes.status === 200 &&
      Number.isInteger(stats.counties) && stats.counties === 47 &&
      Number.isInteger(stats.feedback) && stats.feedback >= 1 &&
      Number.isInteger(stats.representatives) &&
      expectedRepresentativeCount > 0 &&
      stats.representatives === expectedRepresentativeCount,
  );
  const representativesApi = await (await fetch(`${BASE}/representatives?limit=500`)).json();
  check("representatives database read model matches the 189-row export and removes the duplicate seat", Array.isArray(representativesApi) && representativesApi.length === expectedRepresentativeCount && !representativesApi.some((r) => r.id === "mp-22-dagoretti-south") && representativesApi.some((r) => r.id === "mp-47-dagoretti-south"));
  check("representatives API exposes effective date and identity review columns", representativesApi.some((r) => r.full_name === "David Wafula Wakoli" && r.effective_date === "2022-12-30" && r.source_url) && representativesApi.filter((r) => r.full_name === "Cynthia Muge").every((r) => r.identity_review_status === "unresolved"));

  // --- current/history contract and bounded public reads ---
  const historyRes = await fetch(`${BASE}/historical-officeholders`);
  const historyBody = await historyRes.json();
  check(
    "historical-officeholders serves six sourced former records",
    historyRes.status === 200 && historyBody.total === 6 && Array.isArray(historyBody.items) &&
      historyBody.items.every((r) => r.isFormer === true && r.verified === false && r.sourceUrl?.startsWith("https://")),
  );
  const repsPageRes = await fetch(`${BASE}/representatives?limit=2&offset=1`);
  const repsPage = await repsPageRes.json();
  check(
    "representatives pagination is bounded and exposes totals",
    repsPageRes.status === 200 && Array.isArray(repsPage) && repsPage.length === 2 &&
      repsPageRes.headers.get("x-limit") === "2" && repsPageRes.headers.get("x-offset") === "1" &&
      Number(repsPageRes.headers.get("x-total-count")) > 2,
  );
  check(
    "public current representative count excludes historical rows",
    stats.representatives === Number(repsPageRes.headers.get("x-total-count")) &&
      stats.representatives !== Number(repsPageRes.headers.get("x-total-count")) + historyBody.total,
  );
  const historySearchRes = await fetch(`${BASE}/search?q=Jomo&limit=1`);
  const historySearch = await historySearchRes.json();
  check(
    "search excludes historical people and returns pagination metadata",
    historySearchRes.status === 200 && Array.isArray(historySearch.people) &&
      !historySearch.people.some((r) => r.id === "pres-jomo-kenyatta") &&
      historySearch.pagination?.limit === 1,
  );
  const invalidPage = await fetch(`${BASE}/search?limit=0`);
  check("invalid search limit → 400", invalidPage.status === 400);

  // --- observability: trace correlation, Prometheus metrics, JSON access log ---
  const corr = await fetch(`${BASE}/counties/1`);
  check("x-request-id correlation header echoed", Boolean(corr.headers.get("x-request-id")));

  const metricsRes = await fetch(`${BASE}/metrics`);
  const metricsText = await metricsRes.text();
  check(
    "metrics endpoint serves Prometheus text with process + HTTP metrics",
    metricsRes.status === 200 &&
      (metricsRes.headers.get("content-type") ?? "").includes("text/plain") &&
      metricsText.includes("http_requests_total") &&
      metricsText.includes("process_cpu_user_seconds_total"),
  );

  const counterLine = metricsText
    .split("\n")
    .find((l) => l.startsWith("http_requests_total{") && l.includes('route="/api/counties/:code"'));
  const counterValue = counterLine ? Number(counterLine.slice(counterLine.lastIndexOf(" ") + 1)) : 0;
  check("http_requests_total counts real traffic", counterValue >= 1);

  check(
    "access log emits JSON lines with trace ids",
    log.includes('"event":"http"') && log.includes('"path":"/api/counties/47"') && log.includes('"trace_id":'),
  );

  // --- Hansard proxy: must answer (200 mapped results) or degrade to a clean 502 ---
  const hansardRes = await fetch(`${BASE}/hansard?q=committee&size=5`);
  const hansardOk = hansardRes.status === 200 || hansardRes.status === 502;
  check("GET /api/hansard answers 200 or graceful 502", hansardOk);
  if (hansardRes.status === 200) {
    const hansardBody = await hansardRes.json();
    check(
      "hansard 200 body has items + source",
      Array.isArray(hansardBody.items) && hansardBody.source === "https://hansardsn.parliament.go.ke",
    );
  } else if (hansardRes.status === 502) {
    const hansardBody = await hansardRes.json();
    check("hansard 502 body carries a human message", typeof hansardBody.message === "string" && hansardBody.message.length > 0);
  }

  // --- Budget absorption dataset (CoB BIRR): file integrity + migrated/seeded endpoint ---
  const absPath = join(here, "..", "..", "kenya-county-data", "data", "absorption", "absorption.json");
  const abs = JSON.parse(readFileSync(absPath, "utf8"));
  check("absorption.json has >= 40 records", Array.isArray(abs.records) && abs.records.length >= 40);
  check(
    "every absorption record cites source + report date + lastUpdated",
    Array.isArray(abs.records) &&
      abs.records.every(
        (r) =>
          r.source &&
          typeof r.sourceUrl === "string" &&
          r.sourceUrl.startsWith("https://") &&
          /^\d{4}(-\d{2}){0,2}$/.test(r.sourceReportDate) &&
          /^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated) &&
          r.approvedBudget > 0 &&
          r.overallAbsorption >= 0 &&
          r.overallAbsorption <= 100,
      ),
  );
  const absRes = await fetch(`${BASE}/budget-absorption`);
  check("GET /api/budget-absorption answers 200", absRes.status === 200);
  if (absRes.status === 200) {
    const absBody = await absRes.json();
    check(
      "absorption API serves every seeded record with attribution",
      Array.isArray(absBody) &&
        absBody.length === abs.records.length &&
        absBody.every((r) => r.source && r.sourceUrl && r.sourceReportDate && r.lastUpdated),
    );
    const natRes = await fetch(`${BASE}/budget-absorption?level=national`);
    const natBody = await natRes.json();
    check(
      "absorption level filter returns only national rows",
      natRes.status === 200 && Array.isArray(natBody) && natBody.length > 0 && natBody.every((r) => r.level === "national"),
    );
  }

  // --- Tender anomalies dataset (OAG/EACC/PPARB/PPRA): file integrity + migrated/seeded endpoint ---
  const taPath = join(here, "..", "..", "kenya-county-data", "data", "tender-anomalies", "tender-anomalies.json");
  const ta = JSON.parse(readFileSync(taPath, "utf8"));
  const TA_TYPES = new Set([
    "conflict_of_interest", "restricted_procurement_abuse", "contract_variation", "missing_documentation",
    "shell_related_companies", "advance_payment_incomplete_work", "tender_splitting", "failure_to_declare_interest", "other",
  ]);
  const TA_STATUS = new Set(["under_investigation", "charged", "resolved", "flagged_in_audit"]);
  check("tender-anomalies.json has >= 25 records", Array.isArray(ta.records) && ta.records.length >= 25);
  check("tender evidence tiers and amount bases are explicit", ta.records.every((r) => r.sourceTier === "secondary" && r.evidenceMode === "relayed" && r.originalPublisher && r.retrievalMethod && r.documentVersion && r.amountBasis && r.amountQualifier));
  check("tender amounts preserve unknown, multi-year and lower-bound semantics", ta.records.filter((r) => r.amountKes === null).length === 7 && ta.records.some((r) => r.id === "oag-fafi-ngcdf-2025" && r.amountQualifier === "multi-year" && r.periodStart === "2013/14" && r.periodEnd === "2015/16") && ta.records.some((r) => r.id === "oag-mombasa-covid-2021" && r.amountQualifier === "greater-than" && r.amountKes === 177000000) && ta.records.filter((r) => r.id.startsWith("eacc-kitui-")).every((r) => r.amountQualifier === "unverified-basis"));
  check(
    "every tender-anomaly record cites source + status + reportingDate + lastUpdated",
    Array.isArray(ta.records) &&
      ta.records.every(
        (r) =>
          r.entity &&
          TA_TYPES.has(r.anomalyType) &&
          TA_STATUS.has(r.status) &&
          (r.amountKes === null || r.amountKes > 0) &&
          r.source &&
          typeof r.sourceUrl === "string" &&
          r.sourceUrl.startsWith("https://") &&
          /^\d{4}(-\d{2}){0,2}$/.test(r.reportingDate) &&
          /^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated),
      ),
  );
  const taRes = await fetch(`${BASE}/tender-anomalies`);
  check("GET /api/tender-anomalies answers 200", taRes.status === 200);
  if (taRes.status === 200) {
    const taBody = await taRes.json();
    check(
      "tender-anomalies API serves every seeded record with attribution",
      Array.isArray(taBody) &&
        taBody.length === ta.records.length &&
        taBody.every((r) => r.entity && r.anomalyType && r.status && r.source && r.sourceUrl && r.lastUpdated),
    );
    const chargedRes = await fetch(`${BASE}/tender-anomalies?status=charged`);
    const chargedBody = await chargedRes.json();
    check(
      "tender-anomalies status filter returns only charged rows",
      chargedRes.status === 200 && Array.isArray(chargedBody) && chargedBody.length > 0 && chargedBody.every((r) => r.status === "charged"),
    );
    // Reference-only q match: each OR predicate needs its own bound parameter
    // (a reused $n leaves ref/source unbound on the sqlite driver; PG path here).
    const qRes = await fetch(`${BASE}/tender-anomalies?q=KPI%2F9A.2`);
    const qBody = await qRes.json();
    check(
      "tender-anomalies q matches tender reference without an entity match",
      qRes.status === 200 && Array.isArray(qBody) && qBody.length === 1 && qBody[0].id === "pparb-kplc-guarding-2026",
    );
    // entity= must fold case on PostgreSQL too (LIKE is case-sensitive there).
    const entRes = await fetch(`${BASE}/tender-anomalies?entity=KITUI`);
    const entBody = await entRes.json();
    check(
      "tender-anomalies entity filter is case-insensitive",
      entRes.status === 200 && Array.isArray(entBody) && entBody.length === 2 && entBody.every((r) => r.entity.includes("Kitui")),
    );
  }

  // --- Sourced CECM roster (official county listings): file integrity + migrated/seeded endpoint ---
  {
    const cmPath = join(here, "..", "..", "kenya-county-data", "data", "cecm", "cecm.json");
    const cm = JSON.parse(readFileSync(cmPath, "utf8"));
    check(
      "cecm.json has records across multiple counties",
      Array.isArray(cm.records) && cm.records.length >= 50 && cm._meta.countiesCovered >= 5,
    );
    check(
      "every CECM record cites source + sourceUrl + lastUpdated",
      cm.records.every((r) => r.county && r.name && r.portfolio && r.source && r.sourceUrl?.startsWith("https://") && /^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated) && (r.appointmentDate === null || /^\d{4}-\d{2}-\d{2}$/.test(r.appointmentDate))),
    );
    const cmRes = await fetch(`${BASE}/cecm`);
    check("GET /api/cecm answers 200", cmRes.status === 200);
    const cmBody = await cmRes.json();
    check(
      "cecm API serves every seeded record with attribution",
      Array.isArray(cmBody) && cmBody.length === cm.records.length && cmBody.every((r) => r.source && r.sourceUrl?.startsWith("https://")),
    );
    const cRes = await fetch(`${BASE}/cecm?county=Kisumu`);
    const cBody = await cRes.json();
    check(
      "cecm county filter returns only that county's rows",
      cRes.status === 200 && Array.isArray(cBody) && cBody.length > 0 && cBody.every((r) => r.county === "Kisumu"),
    );
    const cqRes = await fetch(`${BASE}/cecm?q=Green%20Nairobi`);
    const cqBody = await cqRes.json();
    check(
      "cecm q matches portfolio text",
      cqRes.status === 200 && Array.isArray(cqBody) && cqBody.length > 0 && cqBody.every((r) => r.portfolio.toLowerCase().includes("green nairobi")),
    );
  }

  // --- Sourced datasets: public debt, audit opinions, pending bills ---
  {
    const dataDir = join(here, "..", "..", "kenya-county-data", "data");
    const pd = JSON.parse(readFileSync(join(dataDir, "debt", "public-debt.json"), "utf8"));
    const ds = JSON.parse(readFileSync(join(dataDir, "debt", "source-series.json"), "utf8"));
    const ao = JSON.parse(readFileSync(join(dataDir, "audit", "audit-opinions.json"), "utf8"));
    const pb = JSON.parse(readFileSync(join(dataDir, "pending-bills", "pending-bills.json"), "utf8"));
    const hasAttribution = (r) =>
      r.source && r.sourceUrl?.startsWith("https://") && /^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated);
    check(
      "every debt/audit/pending record cites source + sourceUrl + lastUpdated",
      pd.records.every(hasAttribution) && ao.records.every(hasAttribution) && pb.records.every(hasAttribution),
    );
    check(
      "unknown audit/pending report dates remain null, not copied from dataset update stamps",
      ao.records.filter((r) => r.sourceDateStatus === "not-recorded").every((r) => r.sourceReportDate === null) &&
        pb.records.filter((r) => r.sourceDateStatus === "not-recorded").every((r) => r.sourceReportDate === null),
    );

    const pdRes = await fetch(`${BASE}/public-debt`);
    const pdBody = await pdRes.json();
    check(
      "public-debt API serves every seeded record with attribution",
      pdRes.status === 200 && Array.isArray(pdBody) && pdBody.length === pd.records.length && pdBody.every(hasAttribution),
    );
    const pdKind = await (await fetch(`${BASE}/public-debt?kind=stock`)).json();
    check("public-debt kind filter returns only stock rows", pdKind.length > 0 && pdKind.every((r) => r.kind === "stock"));
    const pdBad = await (await fetch(`${BASE}/public-debt?kind=bogus`)).json();
    check("public-debt unknown kind → []", Array.isArray(pdBad) && pdBad.length === 0);

    const sourceSeries = await (await fetch(`${BASE}/debt-source-series`)).json();
    check("debt-source-series API serves source-specific observations", sourceSeries.length === ds.records.length);
    const augustCbk = sourceSeries.find((r) => r.id === "cbk-weekly-t10-aug-26-domestic");
    const treasuryAugust = sourceSeries.find((r) => r.id === "pd-stock-2026-08-domestic");
    const julyGrants = sourceSeries.find((r) => r.period === "FY 2026/27" && r.asOf === "2026-07-31" && r.group === "grants");
    check("debt-source-series preserves August source values and July null",
      augustCbk?.amount === 7676.02 && treasuryAugust?.amount === 7668.39 &&
      julyGrants?.amount === null && julyGrants?.sharePct === null && julyGrants?.provisional === true);
    const reconciliations = await (await fetch(`${BASE}/debt-source-series/reconciliations`)).json();
    const augustDifference = reconciliations.find((r) => r.id === "recon-treasury-cbk-2026-08-domestic");
    check("debt reconciliations preserve both sides and material difference", reconciliations.length === ds.reconciliations.length &&
      augustDifference?.status === "material difference" && augustDifference?.differenceKshBillions === 7.63 &&
      augustDifference?.left?.amount === 7668.39 && augustDifference?.right?.amount === 7676.02);

    const aoRes = await fetch(`${BASE}/audit-opinions`);
    const aoBody = await aoRes.json();
    check(
      "audit-opinions API serves every seeded record with attribution",
      aoRes.status === 200 && Array.isArray(aoBody) && aoBody.length === ao.records.length && aoBody.every(hasAttribution),
    );
    const aoOp = await (await fetch(`${BASE}/audit-opinions?opinion=Qualified`)).json();
    check("audit-opinions opinion filter matches the term", aoOp.length > 0 && aoOp.every((r) => r.opinion === "Qualified"));
    const aoFy = await (await fetch(`${BASE}/audit-opinions?fy=2023%2F24`)).json();
    check("audit-opinions fy filter returns only that year", aoFy.length > 0 && aoFy.every((r) => r.fiscalYear === "2023/24"));
    const aoBad = await (await fetch(`${BASE}/audit-opinions?level=bogus`)).json();
    check("audit-opinions unknown level → []", Array.isArray(aoBad) && aoBad.length === 0);

    const pbRes = await fetch(`${BASE}/pending-bills`);
    const pbBody = await pbRes.json();
    check(
      "pending-bills API serves every seeded record with attribution",
      pbRes.status === 200 && Array.isArray(pbBody) && pbBody.length === pb.records.length && pbBody.every(hasAttribution),
    );
    const pbNat = await (await fetch(`${BASE}/pending-bills?level=national`)).json();
    check("pending-bills national filter returns only national rows", pbNat.length > 0 && pbNat.every((r) => r.level === "national"));
    const pbFy = await (await fetch(`${BASE}/pending-bills?fy=2023%2F24`)).json();
    check("pending-bills fy filter returns only that year", pbFy.length > 0 && pbFy.every((r) => r.fiscalYear === "2023/24"));
    const pbBad = await (await fetch(`${BASE}/pending-bills?level=bogus`)).json();
    check("pending-bills unknown level → []", Array.isArray(pbBad) && pbBad.length === 0);
  }

  // --- Verified-data layer: source registry, cross-checks, gazette notices ---
  {
    const dataDir = join(here, "..", "..", "kenya-county-data", "data");
    const vs = JSON.parse(readFileSync(join(dataDir, "verified-sources", "verified-sources.json"), "utf8"));
    const xc = JSON.parse(readFileSync(join(dataDir, "crosschecks", "crosschecks.json"), "utf8"));
    const gz = JSON.parse(readFileSync(join(dataDir, "gazette", "gazette.json"), "utf8"));

    check(
      "verified-sources: all eleven categories present",
      vs.records.length === 11 && new Set(vs.records.map((r) => r.category)).size === 11,
    );
    check(
      "verified-sources: tier rule (Kenyan primary / WB-IMF secondary)",
      vs.records.every((r) => (r.category === "wb-imf") === (r.tier === "secondary")),
    );
    const vsRes = await fetch(`${BASE}/verified-sources`);
    const vsBody = await vsRes.json();
    check(
      "verified-sources API serves every registered category with official URLs",
      vsRes.status === 200 && Array.isArray(vsBody) && vsBody.length === vs.records.length &&
        vsBody.every((r) => r.officialUrl.startsWith("https://") && Array.isArray(r.usedIn)),
    );
    const vsTier = await (await fetch(`${BASE}/verified-sources?tier=secondary`)).json();
    check(
      "verified-sources tier filter returns only the secondary (WB/IMF) source",
      vsTier.length > 0 && vsTier.every((r) => r.category === "wb-imf"),
    );
    const vsBad = await (await fetch(`${BASE}/verified-sources?tier=bogus`)).json();
    check("verified-sources unknown tier → []", Array.isArray(vsBad) && vsBad.length === 0);

    check(
      "crosschecks: status/gapPct rules hold (confirming ≤1.0 / discrepancy >1.0 / different-basis null)",
      xc.records.length > 0 && xc.records.every((r) =>
        r.status === "confirming"
          ? typeof r.gapPct === "number" && r.gapPct <= 1.0
          : r.status === "discrepancy"
            ? typeof r.gapPct === "number" && r.gapPct > 1.0
            : r.gapPct == null,
      ),
    );
    check(
      "crosschecks: primary×primary and primary×secondary pairs both present",
      xc.records.some((r) => r.sideA.tier === "primary" && r.sideB.tier === "primary") &&
        xc.records.some((r) => r.sideA.tier === "secondary" || r.sideB.tier === "secondary"),
    );
    const xcRes = await fetch(`${BASE}/crosschecks`);
    const xcBody = await xcRes.json();
    check(
      "crosschecks API serves every record with both sides attributed",
      xcRes.status === 200 && Array.isArray(xcBody) && xcBody.length === xc.records.length &&
        xcBody.every((r) => r.sideA.sourceUrl?.startsWith("https://") && r.sideB.sourceUrl?.startsWith("https://")),
    );
    const xcDisc = await (await fetch(`${BASE}/crosschecks?status=discrepancy`)).json();
    check("crosschecks discrepancy filter → only >1.0% gaps", xcDisc.length > 0 && xcDisc.every((r) => r.gapPct > 1.0));
    const xcBad = await (await fetch(`${BASE}/crosschecks?status=bogus`)).json();
    check("crosschecks unknown status → []", Array.isArray(xcBad) && xcBad.length === 0);

    check(
      "gazette: every notice carries verbatim provenance",
      gz.records.length > 0 && gz.records.every(
        (r) => r.appointee && r.position && r.instrument && r.source.includes("Kenya Gazette") &&
          r.sourceUrl.startsWith("https://") && /^\d{4}-\d{2}-\d{2}$/.test(r.gazetteDate),
      ),
    );
    const gzRes = await fetch(`${BASE}/gazette-notices`);
    const gzBody = await gzRes.json();
    check(
      "gazette API serves every seeded notice",
      gzRes.status === 200 && Array.isArray(gzBody) && gzBody.length === gz.records.length,
    );
    const gzQ = await (await fetch(`${BASE}/gazette-notices?q=Maina`)).json();
    check(
      "gazette q filter matches appointee/position/instrument",
      gzQ.length > 0 && gzQ.every((r) => `${r.appointee} ${r.position} ${r.instrument}`.toLowerCase().includes("maina")),
    );
    const gzBad = await (await fetch(`${BASE}/gazette-notices?from=not-a-date`)).json();
    check("gazette bad date filter → []", Array.isArray(gzBad) && gzBad.length === 0);

    // Summarized Auditor-General report findings
    const af = JSON.parse(readFileSync(join(dataDir, "audit", "audit-findings.json"), "utf8"));
    check(
      "audit-findings: every record carries direct/relayed provenance and qualified issue summaries",
      af.records.length > 0 && af.records.every(
        (r) => r.source && r.sourceUrl?.startsWith("https://") && /^\d{4}-\d{2}-\d{2}$/.test(r.lastUpdated) &&
          Array.isArray(r.keyIssues) && r.keyIssues.length > 0 && r.keyIssues.every((q) => typeof q === "string" && q.length >= 30) &&
          ["primary", "secondary"].includes(r.sourceTier) && ["direct", "relayed"].includes(r.evidenceMode) &&
          r.originalPublisher && r.retrievalMethod && r.documentVersion &&
          (r.retrievedAt === null || /^\d{4}-\d{2}-\d{2}$/.test(r.retrievedAt)) &&
          (r.level === "county" ? typeof r.entity === "string" : r.entity == null),
      ),
    );
    const afRes = await fetch(`${BASE}/audit-findings`);
    const afBody = await afRes.json();
    check(
      "audit-findings API serves every seeded record",
      afRes.status === 200 && Array.isArray(afBody) && afBody.length === af.records.length,
    );
    const afCounty = await (await fetch(`${BASE}/audit-findings?level=county&entity=Nakuru`)).json();
    check(
      "audit-findings entity filter returns only that county",
      afCounty.length > 0 && afCounty.every((r) => r.level === "county" && r.entity === "Nakuru" && r.keyIssues.length > 0),
    );
    const afBad = await (await fetch(`${BASE}/audit-findings?level=bogus`)).json();
    check("audit-findings unknown level → []", Array.isArray(afBad) && afBad.length === 0);
  }

  // --- Finance scope and explicit nulls ---
  {
    const financePath = join(here, "..", "..", "kenya-county-data", "data", "finance", "finance.json");
    const finance = JSON.parse(readFileSync(financePath, "utf8"));
    const national2524 = finance.national.find((r) => r.fiscalYear === "2024/25");
    const countyAggregate = finance.countyGovernmentAggregate;
    check("FY2024/25 national and county-government finance scopes are separate", national2524?.scope === "national-government" && national2524.overallAbsorption === 92.2 && countyAggregate?.scope === "county-government-aggregate" && countyAggregate.overallAbsorption === null && countyAggregate.recurrentExpenditure === null && countyAggregate.totalDebt === null);
    check("county finance row count metadata distinguishes 21 current from 18 historical rows", finance.counties.length === 39 && finance._meta.countyRows === 21 && finance.counties.filter((r) => r.fiscalYear === "2023/24").length === 21);
    const knbs = JSON.parse(readFileSync(join(here, "..", "..", "kenya-county-data", "data", "demographics", "knbs-table-2-4.json"), "utf8"));
    check("KNBS Volume I Table 2.4 manifest contains all 47 counties and official total", knbs.counties.length === 47 && knbs._meta.populationTotal === 47564296);
  }
  // --- Data assistant: grounded answers, cited sources, explicit gaps ---
  {
    const dataDir = join(here, "..", "..", "kenya-county-data", "data");
    const absorption = JSON.parse(readFileSync(join(dataDir, "absorption", "absorption.json"), "utf8"));
    const pending = JSON.parse(readFileSync(join(dataDir, "pending-bills", "pending-bills.json"), "utf8"));
    const master = JSON.parse(readFileSync(join(dataDir, "counties", "county_master.json"), "utf8"));
    const absCounty = absorption.records.find((r) => r.level === "county" && r.entity);
    const noPendingCounty = master.counties
      .map((c) => c.name)
      .find((n) => !pending.records.some((r) => r.level === "county" && r.entity === n));
    const ask = async (body) => {
      const res = await fetch(`${BASE}/assistant/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    };

    const aAbs = await ask({ question: `What does budget absorption mean for ${absCounty.entity}?` });
    check(
      "assistant: absorption answer carries the published figure and its source",
      aAbs.status === 201 &&
        aAbs.body.intent === "absorption" &&
        typeof aAbs.body.short === "string" &&
        aAbs.body.short.includes(absCounty.entity) &&
        aAbs.body.short.includes(absCounty.overallAbsorption.toFixed(1)) &&
        Array.isArray(aAbs.body.sources) &&
        aAbs.body.sources.some((s) => s.url === absCounty.sourceUrl),
    );

    const aFind = await ask({ question: "What do the Auditor-General findings say nationally?" });
    check(
      "assistant: national findings answer quotes dataset summaries with sources",
      aFind.status === 201 &&
        aFind.body.intent === "audit-findings" &&
        aFind.body.sources.length > 0 &&
        aFind.body.sources.every((s) => s.url.startsWith("https://")) &&
        aFind.body.detailed.length > 0,
    );

    const aGap = await ask({ question: `What are the pending bills for ${noPendingCounty}?`, county: noPendingCounty });
    check(
      "assistant: missing record stated as an explicit gap, never estimated",
      aGap.status === 201 &&
        Array.isArray(aGap.body.gaps) &&
        aGap.body.gaps.length > 0 &&
        /not available|not estimated|No pending-bills record/.test(aGap.body.gaps.join(" ")),
    );

    const aFallback = await ask({ question: "What will the weather be in Mombasa next week?" });
    check(
      "assistant: out-of-scope question refused with a stated limitation",
      aFallback.status === 201 &&
        aFallback.body.intent === "fallback" &&
        Array.isArray(aFallback.body.sources) &&
        aFallback.body.sources.length === 0 &&
        aFallback.body.gaps.length > 0,
    );

    const aCitEmpty = await ask({ question: "What are citizens saying about Nakuru?" });
    check(
      "assistant: empty citizen scope → explicit gap, nothing invented",
      aCitEmpty.status === 201 &&
        aCitEmpty.body.intent === "citizen-feedback" &&
        aCitEmpty.body.gaps.length > 0 &&
        /no published citizen submissions/i.test(aCitEmpty.body.gaps.join(" ")) &&
        aCitEmpty.body.sources.length === 0,
    );

    const aBad = await fetch(`${BASE}/assistant/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    check("assistant: empty question rejected with 400", aBad.status === 400);
  }

  // --- Citizen Voice (public UGC): multipart post + feed + comments + chat + media ---
  {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const fd = new FormData();
    fd.set("kind", "service_proof");
    fd.set("scope", "county");
    fd.set("countyCode", "32");
    fd.set("title", "Smoke borehole proof");
    fd.set("body", "Automated smoke fixture — proves the UGC pipeline end to end.");
    fd.set("author", "SmokeBot");
    fd.append("media", new Blob([png], { type: "image/png" }), "proof.png");
    const created = await fetch(`${BASE}/voice/posts`, { method: "POST", headers: CITIZEN, body: fd });
    const createdBody = await created.json();
    check(
      "voice proof post with media → 201",
      created.status === 201 && Array.isArray(createdBody.media) && createdBody.media.length === 1,
    );

    const anonFd = new FormData();
    anonFd.set("kind", "complaint");
    anonFd.set("scope", "national");
    anonFd.set("title", "No session");
    anonFd.set("body", "Must be rejected without a verified sign-in.");
    const anonPost = await fetch(`${BASE}/voice/posts`, { method: "POST", body: anonFd });
    check("voice write without a sign-in session → 401", anonPost.status === 401);

    const feed = await fetch(`${BASE}/voice/posts?kind=service_proof&county=Nakuru`);
    const feedBody = await feed.json();
    check(
      "voice feed serves the post with attribution",
      feed.status === 200 && Array.isArray(feedBody.items) && feedBody.items.some((p) => p.id === createdBody.id),
    );

    const rfd = new FormData();
    rfd.set("kind", "review");
    rfd.set("scope", "county");
    rfd.set("countyCode", "32");
    rfd.set("rating", "5");
    rfd.set("title", "Smoke review of the clinic");
    rfd.set("body", "Automated review fixture with a five-star rating.");
    rfd.set("author", "SmokeBot");
    const review = await fetch(`${BASE}/voice/posts`, { method: "POST", headers: CITIZEN, body: rfd });
    const reviewBody = await review.json();
    check(
      "voice review carries a 1–5 rating → 201",
      review.status === 201 && reviewBody.kind === "review" && reviewBody.rating === 5,
    );
    check("voice author comes from the verified account", reviewBody.author === "SmokeBot Citizen");

    const rFeedRes = await fetch(`${BASE}/voice/posts?kind=review&county=Nakuru`);
    const rFeed = await rFeedRes.json();
    check(
      "review filter serves only the rated review",
      rFeedRes.status === 200 && rFeed.items.length === 1 && rFeed.items[0].rating === 5 && rFeed.items[0].id === reviewBody.id,
    );

    const badRfd = new FormData();
    badRfd.set("kind", "complaint");
    badRfd.set("scope", "national");
    badRfd.set("rating", "3");
    badRfd.set("title", "Rating on a complaint");
    badRfd.set("body", "Ratings belong on reviews only.");
    const badRating = await fetch(`${BASE}/voice/posts`, { method: "POST", headers: CITIZEN, body: badRfd });
    check("voice: ratings apply to reviews only → 400", badRating.status === 400);

    const citRes = await fetch(`${BASE}/assistant/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What are citizens saying about Nakuru?" }),
    });
    const citBody = await citRes.json();
    const citText = `${citBody.short} ${citBody.detailed} ${(citBody.points ?? []).join(" ")}`;
    check(
      "assistant summarises the real submissions with counts and rating",
      citRes.status === 201 &&
        citBody.intent === "citizen-feedback" &&
        citBody.gaps.length === 0 &&
        citText.includes("Smoke review of the clinic") &&
        citText.includes("Automated review fixture") &&
        citText.includes("1 review") &&
        /5\.0 out of 5/.test(citText) &&
        citBody.sources.length === 0,
    );

    const comment = await fetch(`${BASE}/voice/posts/${createdBody.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...CITIZEN },
      body: JSON.stringify({ author: "SmokeBot", body: "Comment fixture." }),
    });
    check("voice comment → 201", comment.status === 201);

    const media = await fetch(`http://127.0.0.1:${PORT}${createdBody.media[0].url}`);
    check(
      "voice media serves uploaded bytes",
      media.status === 200 && (media.headers.get("content-type") ?? "").includes("image/png"),
    );

    const chatPost = await fetch(`${BASE}/voice/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...CITIZEN },
      body: JSON.stringify({ channel: "national", author: "SmokeBot", body: "Chat fixture." }),
    });
    const chatList = await (await fetch(`${BASE}/voice/chat?channel=national`)).json();
    check(
      "voice chat round-trip",
      chatPost.status === 201 && Array.isArray(chatList) && chatList.some((m) => m.body === "Chat fixture."),
    );
  }

  // --- Structured Ratings & Reviews: Postgres moderation + published-only aggregates ---
  {
    const reviewForm = new FormData();
    reviewForm.set("scope", "national");
    reviewForm.set("title", "Smoke structured review");
    reviewForm.set("body", "A written review used to verify the separate moderated review pipeline.");
    reviewForm.set("serviceQuality", "4");
    reviewForm.set("transparency", "2");
    const submitted = await fetch(`${BASE}/reviews`, { method: "POST", headers: CITIZEN, body: reviewForm });
    const submittedBody = await submitted.json();
    check(
      "structured review starts pending with dimension scores",
      submitted.status === 201 && submittedBody.status === "pending" && submittedBody.ratings.serviceQuality === 4 && submittedBody.ratings.transparency === 2,
    );

    const pendingFeed = await (await fetch(`${BASE}/reviews`)).json();
    check("pending structured review is absent from public feed", pendingFeed.total === 0);

    const published = await fetch(`${BASE}/reviews/admin/reviews/${submittedBody.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: "published" }),
    });
    check("admin publishes structured review", published.status === 200);

    const aggregate = await (await fetch(`${BASE}/reviews/aggregate`)).json();
    check(
      "published aggregate includes supplied dimensions only",
      aggregate.reviewCount === 1 && aggregate.dimensions.serviceQuality.average === 4 && aggregate.dimensions.responsiveness.count === 0,
    );

    const hidden = await fetch(`${BASE}/reviews/admin/reviews/${submittedBody.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ status: "hidden" }),
    });
    const hiddenAggregate = await (await fetch(`${BASE}/reviews/aggregate`)).json();
    check("hidden structured review leaves public aggregate", hidden.status === 200 && hiddenAggregate.reviewCount === 0);
  }

  // --- Source archive: PDFs + videos (an empty archive in CI is a valid state) ---
  {
    const listRes = await fetch(`${BASE}/sources/media`);
    const listBody = await listRes.json();
    check(
      "sources media list answers 200 with files array",
      listRes.status === 200 && typeof listBody.count === "number" && Array.isArray(listBody.files),
    );
    // legacy alias from the PDF-only era must keep answering too
    const alias = await fetch(`${BASE}/sources/pdfs`);
    check("legacy /sources/pdfs alias still works", alias.status === 200);
    const missing = await fetch(`${BASE}/sources/media/not-archived`);
    check("unknown archived source → 404", missing.status === 404);
  }
} catch (err) {
  console.error("smoke test error:", err.message ?? err);
  results.push(["uncaught exception", false]);
} finally {
  child.kill("SIGTERM");
  await new Promise((resolve) => authMock.close(resolve));
  rmSync(tmp, { recursive: true, force: true });
}

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
