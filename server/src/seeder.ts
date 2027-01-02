// Reconciles the database from the structured JSON dataset (kenya-county-data/data/**)
// on every API boot. Used identically by the sqlite,
// pglite and pg drivers — kenya-county-data/data/** remains the source of truth.
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import type { DbDriver, SqlParam } from "./database.service";

export interface SeedOptions {
  /** Absolute path to kenya-county-data/ */
  dataDir: string;
  dialect: "sqlite" | "postgres";
}

/**
 * Import the curated CECM roster independently from the first-run county seed.
 * This keeps existing databases current when the source-backed roster changes.
 */
async function seedCecmRecords(driver: DbDriver, dataDir: string, dialect: "sqlite" | "postgres"): Promise<void> {
  const file = join(dataDir, "data", "cecm", "cecm.json");
  if (!existsSync(file)) return;

  const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { records?: unknown }).records)) {
    throw new Error("Invalid CECM dataset: expected a records array");
  }

  // Validate the entire source before issuing any writes. This prevents a bad
  // late record from leaving a partially synchronized roster in the database.
  const records = (parsed as { records: unknown[] }).records;
  const seenIds = new Set<string>();
  const isIsoDate = (value: unknown): value is string =>
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;

  const validated = records.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(`Invalid CECM record at index ${index}`);
    }
    const r = raw as Record<string, unknown>;
    const required = ["id", "county", "name", "portfolio", "source", "sourceUrl"];
    for (const field of required) {
      if (typeof r[field] !== "string" || !(r[field] as string).trim()) {
        throw new Error(`Invalid CECM record at index ${index}: ${field} must be a non-empty string`);
      }
    }
    const id = (r.id as string).trim();
    if (seenIds.has(id)) throw new Error(`Invalid CECM dataset: duplicate id "${id}"`);
    seenIds.add(id);

    let sourceUrl: URL;
    try {
      sourceUrl = new URL((r.sourceUrl as string).trim());
    } catch {
      throw new Error(`Invalid CECM record at index ${index}: sourceUrl must be a valid URL`);
    }
    if (sourceUrl.protocol !== "https:" || !sourceUrl.hostname || sourceUrl.username || sourceUrl.password) {
      throw new Error(`Invalid CECM record at index ${index}: sourceUrl must be a credential-free HTTPS URL`);
    }
    if (!isIsoDate(r.lastUpdated)) {
      throw new Error(`Invalid CECM record at index ${index}: lastUpdated must be a real YYYY-MM-DD date`);
    }
    if (r.appointmentDate !== null && r.appointmentDate !== undefined && !isIsoDate(r.appointmentDate)) {
      throw new Error(`Invalid CECM record at index ${index}: appointmentDate must be a real YYYY-MM-DD date or null`);
    }

    return {
      id,
      county: (r.county as string).trim(),
      name: (r.name as string).trim(),
      portfolio: (r.portfolio as string).trim(),
      appointmentDate: (r.appointmentDate as string | null | undefined) ?? null,
      source: (r.source as string).trim(),
      sourceUrl: sourceUrl.toString(),
      lastUpdated: r.lastUpdated,
    };
  });

  const sql = dialect === "postgres"
    ? `INSERT INTO cecm_records (id,county,name,portfolio,appointment_date,source,source_url,last_updated)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET county=EXCLUDED.county,name=EXCLUDED.name,
       portfolio=EXCLUDED.portfolio,appointment_date=EXCLUDED.appointment_date,
       source=EXCLUDED.source,source_url=EXCLUDED.source_url,last_updated=EXCLUDED.last_updated`
    : `INSERT INTO cecm_records (id,county,name,portfolio,appointment_date,source,source_url,last_updated)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(id) DO UPDATE SET county=excluded.county,name=excluded.name,
       portfolio=excluded.portfolio,appointment_date=excluded.appointment_date,
       source=excluded.source,source_url=excluded.source_url,last_updated=excluded.last_updated`;

  const cecmIds = validated.map((r) => r.id);
  if (cecmIds.length) {
    const placeholders = cecmIds.map((_, i) => `$${i + 1}`).join(",");
    await driver.execute(`DELETE FROM cecm_records WHERE id NOT IN (${placeholders})`, cecmIds);
  }
  for (const r of validated) {
    await driver.execute(sql, [
      r.id, r.county, r.name, r.portfolio, r.appointmentDate,
      r.source, r.sourceUrl, r.lastUpdated,
    ]);
  }
}

export async function seedIfEmpty(driver: DbDriver, opts: SeedOptions): Promise<void> {
  // Migrations run before seeding. Keep this independent of the first-run seed
  // guard so updated CECM records reach databases that already contain counties.
  await seedCecmRecords(driver, opts.dataDir, opts.dialect);

  // Migrations run before this function. Reconcile generated read models whenever
  // source content changes; the revision ledger makes this safe for existing databases.
  const { dataDir, dialect } = opts;

  const load = (rel: string) => JSON.parse(readFileSync(join(dataDir, "data", rel), "utf8"));
  const master = load("counties/county_master.json");
  const reps = load("counties/representatives.json");
  const fin = load("finance/finance.json");
  const seedFiles = [
    "counties/county_master.json", "counties/representatives.json", "finance/finance.json",
    "demographics/demographics.json", "health/health.json", "education/education.json",
    "agriculture/agriculture.json", "infrastructure/infrastructure.json", "projects/projects.json",
    "procurement/procurement.json", "environment/environment.json", "governance/governance.json",
    "elections/elections_2022.json", "absorption/absorption.json", "tender-anomalies/tender-anomalies.json",
    "debt/public-debt.json", "audit/audit-opinions.json", "audit/audit-findings.json", "pending-bills/pending-bills.json",
    "verified-sources/verified-sources.json", "crosschecks/crosschecks.json", "gazette/gazette.json",
  ];
  const revision = createHash("sha256")
    .update(seedFiles.filter((rel) => existsSync(join(dataDir, "data", rel))).map((rel) => rel + "\\n" + readFileSync(join(dataDir, "data", rel), "utf8")).join("\\n"))
    .digest("hex");
  const priorSeed = await driver.query<{ revision: string }>("SELECT revision FROM data_seed_versions WHERE dataset = $1", ["read-models"]);
  if (priorSeed[0]?.revision === revision) return;

  const domainFiles: Record<string, string> = {
    domain_health: "health/health.json",
    domain_education: "education/education.json",
    domain_agriculture: "agriculture/agriculture.json",
    domain_infrastructure: "infrastructure/infrastructure.json",
    domain_projects: "projects/projects.json",
    domain_procurement: "procurement/procurement.json",
    domain_environment: "environment/environment.json",
    domain_demographics: "demographics/demographics.json",
    domain_finance: "finance/finance.json",
    domain_governance: "governance/governance.json",
    domain_elections: "elections/elections_2022.json",
  };
  // These tables are complete source-backed read models. Clear and reseed them
  // when the source revision changes so removed rows do not survive as stale rows.
  const snapshotTables = [
    "finance_snapshots", "national_finance", "devolution_history", "budget_absorption",
    "public_debt", "audit_opinions", "audit_findings", "pending_bills",
    "tender_anomalies", "crosschecks", "verified_sources", "gazette_notices",
    ...Object.keys(domainFiles),
  ];
  for (const table of snapshotTables) await driver.execute(`DELETE FROM ${table}`, []);
  const representativeIds = (reps.representatives as Array<{ id: string }>).map((r) => r.id);
  if (representativeIds.length) {
    const placeholders = representativeIds.map((_, i) => `$${i + 1}`).join(",");
    await driver.execute(`DELETE FROM representatives WHERE id NOT IN (${placeholders})`, representativeIds);
  }

  const normalizeCountyName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const codeByName = new Map<string, number>();
  for (const county of master.counties as Array<{ name: string; code: number }>) {
    codeByName.set(county.name, county.code);
    codeByName.set(normalizeCountyName(county.name), county.code);
  }
  const now = new Date().toISOString();

  for (const c of master.counties) {
    const sql =
      dialect === "postgres"
        ? `INSERT INTO counties (code,name,region,county_seat,centroid_lat,centroid_lon,population_2019,land_area_sq_km,density_per_sq_km)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name,region=EXCLUDED.region,county_seat=EXCLUDED.county_seat,centroid_lat=EXCLUDED.centroid_lat,centroid_lon=EXCLUDED.centroid_lon,population_2019=EXCLUDED.population_2019,land_area_sq_km=EXCLUDED.land_area_sq_km,density_per_sq_km=EXCLUDED.density_per_sq_km`
        : "INSERT OR REPLACE INTO counties (code,name,region,county_seat,centroid_lat,centroid_lon,population_2019,land_area_sq_km,density_per_sq_km) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)";
    await driver.execute(sql, [
      c.code,
      c.name,
      c.region,
      c.countySeat,
      c.centroid?.[0] ?? null,
      c.centroid?.[1] ?? null,
      c.population2019,
      c.landAreaSqKm,
      c.densityPerSqKm,
    ]);
  }

  for (const r of reps.representatives) {
    const sql =
      dialect === "postgres"
        ? `INSERT INTO representatives (id,full_name,title,party,coalition,level,jurisdiction,county_code,term_start,term_end,effective_date,verified,bio,bio_source,email,phone,twitter,website,source_url,identity_review_status,identity_review_note)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
           ON CONFLICT (id) DO UPDATE SET full_name=EXCLUDED.full_name,title=EXCLUDED.title,party=EXCLUDED.party,coalition=EXCLUDED.coalition,level=EXCLUDED.level,jurisdiction=EXCLUDED.jurisdiction,county_code=EXCLUDED.county_code,term_start=EXCLUDED.term_start,term_end=EXCLUDED.term_end,effective_date=EXCLUDED.effective_date,verified=EXCLUDED.verified,bio=EXCLUDED.bio,bio_source=EXCLUDED.bio_source,email=EXCLUDED.email,phone=EXCLUDED.phone,twitter=EXCLUDED.twitter,website=EXCLUDED.website,source_url=EXCLUDED.source_url,identity_review_status=EXCLUDED.identity_review_status,identity_review_note=EXCLUDED.identity_review_note`
        : "INSERT OR REPLACE INTO representatives (id,full_name,title,party,coalition,level,jurisdiction,county_code,term_start,term_end,effective_date,verified,bio,bio_source,email,phone,twitter,website,source_url,identity_review_status,identity_review_note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)";
    await driver.execute(sql, [
      r.id, r.name, r.title, r.party ?? "", r.coalition, r.level, r.jurisdiction, r.countyCode ?? null,
      r.termStart ?? "N/A", r.termEnd ?? "N/A", r.effectiveDate ?? null, r.verified ? 1 : 0, r.bio ?? null, r.bioSource ?? null,
      r.email ?? null, r.phone ?? null, r.twitter ?? null, r.website ?? null, r.sourceUrl ?? null, r.identityReviewStatus ?? null, r.identityReviewNote ?? null,
    ]);
  }

  for (const r of fin.counties) {
    const sql =
      dialect === "postgres"
        ? `INSERT INTO finance_snapshots (county_code,fiscal_year,level,approved_budget_m,equitable_share_m,osr_target_m,osr_collected_m,actual_expenditure_m,recurrent_expenditure_m,development_expenditure_m,overall_absorption_pct,recurrent_absorption_pct,development_absorption_pct,audit_opinion,pending_bills_m,compliance_score,notes,source,source_url)
           VALUES ($1,$2,'county',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (county_code, fiscal_year) DO UPDATE SET approved_budget_m=EXCLUDED.approved_budget_m,equitable_share_m=EXCLUDED.equitable_share_m,osr_target_m=EXCLUDED.osr_target_m,osr_collected_m=EXCLUDED.osr_collected_m,actual_expenditure_m=EXCLUDED.actual_expenditure_m,recurrent_expenditure_m=EXCLUDED.recurrent_expenditure_m,development_expenditure_m=EXCLUDED.development_expenditure_m,overall_absorption_pct=EXCLUDED.overall_absorption_pct,recurrent_absorption_pct=EXCLUDED.recurrent_absorption_pct,development_absorption_pct=EXCLUDED.development_absorption_pct,audit_opinion=EXCLUDED.audit_opinion,pending_bills_m=EXCLUDED.pending_bills_m,compliance_score=EXCLUDED.compliance_score,notes=EXCLUDED.notes,source=EXCLUDED.source,source_url=EXCLUDED.source_url`
        : "INSERT OR REPLACE INTO finance_snapshots (county_code,fiscal_year,level,approved_budget_m,equitable_share_m,osr_target_m,osr_collected_m,actual_expenditure_m,recurrent_expenditure_m,development_expenditure_m,overall_absorption_pct,recurrent_absorption_pct,development_absorption_pct,audit_opinion,pending_bills_m,compliance_score,notes,source,source_url) VALUES ($1,$2,'county',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)";
    await driver.execute(sql, [
      codeByName.get(r.countyName) ?? null, r.fiscalYear, r.approvedBudget, r.equitableShare, r.osrTarget,
      r.ownSourceRevenue ?? null, r.actualExpenditure ?? null, r.recurrentExpenditure ?? null, r.developmentExpenditure ?? null,
      r.overallAbsorption ?? null, r.recurrentAbsorption ?? null, r.developmentAbsorption ?? null,
      r.auditOpinion, r.pendingBills ?? null, r.complianceScore ?? null, r.notes ?? null, r.source, r.sourceUrl ?? null,
    ]);
  }

  for (const n of fin.national) {
    const sql =
      dialect === "postgres"
        ? `INSERT INTO national_finance (fiscal_year,approved_budget_m,actual_expenditure_m,recurrent_expenditure_m,development_expenditure_m,overall_absorption_pct,recurrent_absorption_pct,development_absorption_pct,pending_bills_m,total_debt_m,audit_opinion,notes,source,source_url)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (fiscal_year) DO UPDATE SET approved_budget_m=EXCLUDED.approved_budget_m,actual_expenditure_m=EXCLUDED.actual_expenditure_m,recurrent_expenditure_m=EXCLUDED.recurrent_expenditure_m,development_expenditure_m=EXCLUDED.development_expenditure_m,overall_absorption_pct=EXCLUDED.overall_absorption_pct,recurrent_absorption_pct=EXCLUDED.recurrent_absorption_pct,development_absorption_pct=EXCLUDED.development_absorption_pct,pending_bills_m=EXCLUDED.pending_bills_m,total_debt_m=EXCLUDED.total_debt_m,audit_opinion=EXCLUDED.audit_opinion,notes=EXCLUDED.notes,source=EXCLUDED.source,source_url=EXCLUDED.source_url`
        : "INSERT OR REPLACE INTO national_finance (fiscal_year,approved_budget_m,actual_expenditure_m,recurrent_expenditure_m,development_expenditure_m,overall_absorption_pct,recurrent_absorption_pct,development_absorption_pct,pending_bills_m,total_debt_m,audit_opinion,notes,source,source_url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)";
    await driver.execute(sql, [
      n.fiscalYear, n.approvedBudget, n.actualExpenditure, n.recurrentExpenditure, n.developmentExpenditure,
      n.overallAbsorption, n.recurrentAbsorption, n.developmentAbsorption, n.pendingBills, n.totalDebt,
      n.auditOpinion, n.notes ?? null, n.source, n.sourceUrl ?? null,
    ]);
  }

  for (const d of fin.devolution ?? []) {
    const sql =
      dialect === "postgres"
        ? `INSERT INTO devolution_history (fiscal_year,equitable_share_b,county_budget_b,expenditure_b,overall_absorption_pct,development_absorption_pct,osr_collected_b,osr_target_b,audit_unmodified,audit_qualified,audit_adverse,audit_disclaimer,source,source_url)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (fiscal_year) DO UPDATE SET equitable_share_b=EXCLUDED.equitable_share_b,county_budget_b=EXCLUDED.county_budget_b,expenditure_b=EXCLUDED.expenditure_b,overall_absorption_pct=EXCLUDED.overall_absorption_pct,development_absorption_pct=EXCLUDED.development_absorption_pct,osr_collected_b=EXCLUDED.osr_collected_b,osr_target_b=EXCLUDED.osr_target_b,audit_unmodified=EXCLUDED.audit_unmodified,audit_qualified=EXCLUDED.audit_qualified,audit_adverse=EXCLUDED.audit_adverse,audit_disclaimer=EXCLUDED.audit_disclaimer,source=EXCLUDED.source,source_url=EXCLUDED.source_url`
        : "INSERT OR REPLACE INTO devolution_history (fiscal_year,equitable_share_b,county_budget_b,expenditure_b,overall_absorption_pct,development_absorption_pct,osr_collected_b,osr_target_b,audit_unmodified,audit_qualified,audit_adverse,audit_disclaimer,source,source_url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)";
    await driver.execute(sql, [
      d.fiscalYear, d.equitableShareB, d.countyBudgetB, d.expenditureB, d.overallAbsorptionPct,
      d.developmentAbsorptionPct, d.osrCollectedB, d.osrTargetB, d.auditUnmodified, d.auditQualified,
      d.auditAdverse, d.auditDisclaimer, d.source, d.sourceUrl ?? null,
    ]);
  }

  // Budget absorption records (CoB National + County BIRR) — generated dataset.
  if (existsSync(join(dataDir, "data", "absorption", "absorption.json"))) {
    const abs = load("absorption/absorption.json");
    for (const r of abs.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO budget_absorption (id,level,entity,fiscal_year,reporting_period,approved_budget_m,actual_expenditure_m,overall_absorption_pct,recurrent_absorption_pct,development_absorption_pct,source,source_url,source_report_date,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO UPDATE SET level=EXCLUDED.level,entity=EXCLUDED.entity,fiscal_year=EXCLUDED.fiscal_year,reporting_period=EXCLUDED.reporting_period,approved_budget_m=EXCLUDED.approved_budget_m,actual_expenditure_m=EXCLUDED.actual_expenditure_m,overall_absorption_pct=EXCLUDED.overall_absorption_pct,recurrent_absorption_pct=EXCLUDED.recurrent_absorption_pct,development_absorption_pct=EXCLUDED.development_absorption_pct,source=EXCLUDED.source,source_url=EXCLUDED.source_url,source_report_date=EXCLUDED.source_report_date,last_updated=EXCLUDED.last_updated`
          : `INSERT OR REPLACE INTO budget_absorption (id,level,entity,fiscal_year,reporting_period,approved_budget_m,actual_expenditure_m,overall_absorption_pct,recurrent_absorption_pct,development_absorption_pct,source,source_url,source_report_date,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`;
      await driver.execute(sql, [
        r.id as string, r.level as string, (r.entity as string | null) ?? null, r.fiscalYear as string,
        r.reportingPeriod as string, r.approvedBudget as number, r.actualExpenditure as number,
        r.overallAbsorption as number, (r.recurrentAbsorption as number | null) ?? null,
        (r.developmentAbsorption as number | null) ?? null, r.source as string, r.sourceUrl as string,
        r.sourceReportDate as string, r.lastUpdated as string,
      ]);
    }
  }

  // Tender anomaly records (OAG / EACC-ODPP / PPARB / PPRA cited findings) — generated dataset.
  if (existsSync(join(dataDir, "data", "tender-anomalies", "tender-anomalies.json"))) {
    const ta = load("tender-anomalies/tender-anomalies.json");
    for (const r of ta.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO tender_anomalies (id,entity,tender_reference,anomaly_type,amount_kes,status,reporting_date,source,source_url,last_updated,original_publisher,source_tier,evidence_mode,retrieval_method,document_version,retrieved_at,amount_basis,amount_qualifier,period_start,period_end)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (id) DO UPDATE SET entity=EXCLUDED.entity,tender_reference=EXCLUDED.tender_reference,anomaly_type=EXCLUDED.anomaly_type,amount_kes=EXCLUDED.amount_kes,status=EXCLUDED.status,reporting_date=EXCLUDED.reporting_date,source=EXCLUDED.source,source_url=EXCLUDED.source_url,last_updated=EXCLUDED.last_updated,original_publisher=EXCLUDED.original_publisher,source_tier=EXCLUDED.source_tier,evidence_mode=EXCLUDED.evidence_mode,retrieval_method=EXCLUDED.retrieval_method,document_version=EXCLUDED.document_version,retrieved_at=EXCLUDED.retrieved_at,amount_basis=EXCLUDED.amount_basis,amount_qualifier=EXCLUDED.amount_qualifier,period_start=EXCLUDED.period_start,period_end=EXCLUDED.period_end`
          : `INSERT OR REPLACE INTO tender_anomalies (id,entity,tender_reference,anomaly_type,amount_kes,status,reporting_date,source,source_url,last_updated,original_publisher,source_tier,evidence_mode,retrieval_method,document_version,retrieved_at,amount_basis,amount_qualifier,period_start,period_end)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`;
      await driver.execute(sql, [
        r.id as string, r.entity as string, (r.tenderReference as string | null) ?? null,
        r.anomalyType as string, (r.amountKes as number | null) ?? null, r.status as string,
        r.reportingDate as string, r.source as string, r.sourceUrl as string, r.lastUpdated as string, r.originalPublisher as string, r.sourceTier as string, r.evidenceMode as string, r.retrievalMethod as string, r.documentVersion as string, (r.retrievedAt as string | null) ?? null, r.amountBasis as string, r.amountQualifier as string, (r.periodStart as string | null) ?? null, (r.periodEnd as string | null) ?? null,
      ]);
    }
  }

  // Public debt records (National Treasury bulletin / CBK) — generated dataset.
  if (existsSync(join(dataDir, "data", "debt", "public-debt.json"))) {
    const pd = load("debt/public-debt.json");
    for (const r of pd.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO public_debt (id,kind,section,label,as_of,amount_b,share_pct,source,source_url,source_report_date,last_updated,original_publisher,source_tier,evidence_mode,retrieval_method,document_version,retrieved_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (id) DO NOTHING`
          : `INSERT OR REPLACE INTO public_debt (id,kind,section,label,as_of,amount_b,share_pct,source,source_url,source_report_date,last_updated,original_publisher,source_tier,evidence_mode,retrieval_method,document_version,retrieved_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`;
      await driver.execute(sql, [
        r.id as string, r.kind as string, (r.group as string | null) ?? null, (r.label as string | null) ?? null,
        r.asOf as string, r.amountB as number, (r.sharePct as number | null) ?? null, r.source as string,
        r.sourceUrl as string, (r.sourceReportDate as string | null) ?? null, r.lastUpdated as string,
        (r.originalPublisher as string | null) ?? null, (r.sourceTier as string | null) ?? null,
        (r.evidenceMode as string | null) ?? null, (r.retrievalMethod as string | null) ?? null,
        (r.documentVersion as string | null) ?? null, (r.retrievedAt as string | null) ?? null,
      ]);
    }
  }

  // Audit opinion records (OAG) — generated dataset.
  if (existsSync(join(dataDir, "data", "audit", "audit-opinions.json"))) {
    const ao = load("audit/audit-opinions.json");
    for (const r of ao.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO audit_opinions (id,level,entity,fiscal_year,opinion,audited_n,unmodified_n,qualified_n,adverse_n,disclaimer_n,source,source_url,source_report_date,source_date_status,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (id) DO UPDATE SET level=EXCLUDED.level,entity=EXCLUDED.entity,fiscal_year=EXCLUDED.fiscal_year,opinion=EXCLUDED.opinion,audited_n=EXCLUDED.audited_n,unmodified_n=EXCLUDED.unmodified_n,qualified_n=EXCLUDED.qualified_n,adverse_n=EXCLUDED.adverse_n,disclaimer_n=EXCLUDED.disclaimer_n,source=EXCLUDED.source,source_url=EXCLUDED.source_url,source_report_date=EXCLUDED.source_report_date,source_date_status=EXCLUDED.source_date_status,last_updated=EXCLUDED.last_updated`
          : `INSERT OR REPLACE INTO audit_opinions (id,level,entity,fiscal_year,opinion,audited_n,unmodified_n,qualified_n,adverse_n,disclaimer_n,source,source_url,source_report_date,source_date_status,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`;
      await driver.execute(sql, [
        r.id as string, r.level as string, (r.entity as string | null) ?? null, r.fiscalYear as string,
        (r.opinion as string | null) ?? null, (r.auditedN as number | null) ?? null,
        (r.unmodifiedN as number | null) ?? null, (r.qualifiedN as number | null) ?? null,
        (r.adverseN as number | null) ?? null, (r.disclaimerN as number | null) ?? null,
        r.source as string, r.sourceUrl as string, (r.sourceReportDate as string | null) ?? null, r.sourceDateStatus as string, r.lastUpdated as string,
      ]);
    }
  }

  // Pending bills records (CoB / OAG) — generated dataset.
  if (existsSync(join(dataDir, "data", "pending-bills", "pending-bills.json"))) {
    const pb = load("pending-bills/pending-bills.json");
    for (const r of pb.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO pending_bills (id,level,entity,fiscal_year,as_of,amount_m,state_corporations_m,mdas_m,executive_m,assembly_m,donor_funded_m,source,source_url,source_report_date,source_date_status,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO UPDATE SET level=EXCLUDED.level,entity=EXCLUDED.entity,fiscal_year=EXCLUDED.fiscal_year,as_of=EXCLUDED.as_of,amount_m=EXCLUDED.amount_m,state_corporations_m=EXCLUDED.state_corporations_m,mdas_m=EXCLUDED.mdas_m,executive_m=EXCLUDED.executive_m,assembly_m=EXCLUDED.assembly_m,donor_funded_m=EXCLUDED.donor_funded_m,source=EXCLUDED.source,source_url=EXCLUDED.source_url,source_report_date=EXCLUDED.source_report_date,source_date_status=EXCLUDED.source_date_status,last_updated=EXCLUDED.last_updated`
          : `INSERT OR REPLACE INTO pending_bills (id,level,entity,fiscal_year,as_of,amount_m,state_corporations_m,mdas_m,executive_m,assembly_m,donor_funded_m,source,source_url,source_report_date,source_date_status,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`;
      await driver.execute(sql, [
        r.id as string, r.level as string, (r.entity as string | null) ?? null, r.fiscalYear as string,
        r.asOf as string, r.amountM as number, (r.stateCorporationsM as number | null) ?? null,
        (r.mdasM as number | null) ?? null, (r.executiveM as number | null) ?? null,
        (r.assemblyM as number | null) ?? null, (r.donorFundedM as number | null) ?? null,
        r.source as string, r.sourceUrl as string, (r.sourceReportDate as string | null) ?? null, r.sourceDateStatus as string, r.lastUpdated as string,
      ]);
    }
  }

  if (existsSync(join(dataDir, "data", "audit", "audit-findings.json"))) {
    const af = load("audit/audit-findings.json");
    for (const r of af.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO audit_findings (id,level,entity,fiscal_year,summary,key_issues,source,source_url,source_report_date,last_updated,original_publisher,source_tier,evidence_mode,retrieval_method,document_version,retrieved_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) ON CONFLICT (id) DO UPDATE SET level=EXCLUDED.level,entity=EXCLUDED.entity,fiscal_year=EXCLUDED.fiscal_year,summary=EXCLUDED.summary,key_issues=EXCLUDED.key_issues,source=EXCLUDED.source,source_url=EXCLUDED.source_url,source_report_date=EXCLUDED.source_report_date,last_updated=EXCLUDED.last_updated,original_publisher=EXCLUDED.original_publisher,source_tier=EXCLUDED.source_tier,evidence_mode=EXCLUDED.evidence_mode,retrieval_method=EXCLUDED.retrieval_method,document_version=EXCLUDED.document_version,retrieved_at=EXCLUDED.retrieved_at`
          : `INSERT OR REPLACE INTO audit_findings (id,level,entity,fiscal_year,summary,key_issues,source,source_url,source_report_date,last_updated,original_publisher,source_tier,evidence_mode,retrieval_method,document_version,retrieved_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
      await driver.execute(sql, [
        r.id as string, r.level as string, (r.entity as string | null) ?? null,
        (r.fiscalYear as string | null) ?? null, r.summary as string,
        JSON.stringify(r.keyIssues as string[]), r.source as string,
        r.sourceUrl as string, (r.sourceReportDate as string | null) ?? null, r.lastUpdated as string,
        (r.originalPublisher as string | null) ?? null, (r.sourceTier as string | null) ?? null,
        (r.evidenceMode as string | null) ?? null, (r.retrievalMethod as string | null) ?? null,
        (r.documentVersion as string | null) ?? null, (r.retrievedAt as string | null) ?? null,
      ]);
    }
  }

  if (existsSync(join(dataDir, "data", "verified-sources", "verified-sources.json"))) {
    const vs = load("verified-sources/verified-sources.json");
    for (const r of vs.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO verified_sources (id,category,publisher,tier,official_url,retrieval,original_publisher,retrieval_method,evidence_mode,document_version,retrieved_at,status,used_in,notes,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
             ON CONFLICT (id) DO UPDATE SET category=EXCLUDED.category,publisher=EXCLUDED.publisher,tier=EXCLUDED.tier,official_url=EXCLUDED.official_url,retrieval=EXCLUDED.retrieval,original_publisher=EXCLUDED.original_publisher,retrieval_method=EXCLUDED.retrieval_method,evidence_mode=EXCLUDED.evidence_mode,document_version=EXCLUDED.document_version,retrieved_at=EXCLUDED.retrieved_at,status=EXCLUDED.status,used_in=EXCLUDED.used_in,notes=EXCLUDED.notes,last_updated=EXCLUDED.last_updated`
          : `INSERT OR REPLACE INTO verified_sources (id,category,publisher,tier,official_url,retrieval,original_publisher,retrieval_method,evidence_mode,document_version,retrieved_at,status,used_in,notes,last_updated)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
      await driver.execute(sql, [
        r.id as string, r.category as string, r.publisher as string, r.tier as string,
        r.officialUrl as string, r.retrieval as string, r.originalPublisher as string, r.retrievalMethod as string, r.evidenceMode as string, (r.documentVersion as string | null) ?? null, (r.retrievedAt as string | null) ?? null, r.status as string,
        JSON.stringify(r.usedIn as string[]), r.notes as string, r.lastUpdated as string,
      ]);
    }
  }

  if (existsSync(join(dataDir, "data", "crosschecks", "crosschecks.json"))) {
    const xc = load("crosschecks/crosschecks.json");
    for (const r of xc.records as Array<Record<string, unknown>>) {
      const a = r.sideA as Record<string, unknown>;
      const b = r.sideB as Record<string, unknown>;
      const sql =
        dialect === "postgres"
          ? `INSERT INTO crosschecks (id,topic,figure,status,basis_note,unit_a,value_a,source_a,source_url_a,report_date_a,tier_a,original_publisher_a,retrieval_method_a,evidence_mode_a,document_version_a,retrieved_at_a,unit_b,value_b,source_b,source_url_b,report_date_b,tier_b,original_publisher_b,retrieval_method_b,evidence_mode_b,document_version_b,retrieved_at_b,gap_pct,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)
             ON CONFLICT (id) DO UPDATE SET topic=EXCLUDED.topic,figure=EXCLUDED.figure,status=EXCLUDED.status,basis_note=EXCLUDED.basis_note,unit_a=EXCLUDED.unit_a,value_a=EXCLUDED.value_a,source_a=EXCLUDED.source_a,source_url_a=EXCLUDED.source_url_a,report_date_a=EXCLUDED.report_date_a,tier_a=EXCLUDED.tier_a,original_publisher_a=EXCLUDED.original_publisher_a,retrieval_method_a=EXCLUDED.retrieval_method_a,evidence_mode_a=EXCLUDED.evidence_mode_a,document_version_a=EXCLUDED.document_version_a,retrieved_at_a=EXCLUDED.retrieved_at_a,unit_b=EXCLUDED.unit_b,value_b=EXCLUDED.value_b,source_b=EXCLUDED.source_b,source_url_b=EXCLUDED.source_url_b,report_date_b=EXCLUDED.report_date_b,tier_b=EXCLUDED.tier_b,original_publisher_b=EXCLUDED.original_publisher_b,retrieval_method_b=EXCLUDED.retrieval_method_b,evidence_mode_b=EXCLUDED.evidence_mode_b,document_version_b=EXCLUDED.document_version_b,retrieved_at_b=EXCLUDED.retrieved_at_b,gap_pct=EXCLUDED.gap_pct,last_updated=EXCLUDED.last_updated`
          : `INSERT OR REPLACE INTO crosschecks (id,topic,figure,status,basis_note,unit_a,value_a,source_a,source_url_a,report_date_a,tier_a,original_publisher_a,retrieval_method_a,evidence_mode_a,document_version_a,retrieved_at_a,unit_b,value_b,source_b,source_url_b,report_date_b,tier_b,original_publisher_b,retrieval_method_b,evidence_mode_b,document_version_b,retrieved_at_b,gap_pct,last_updated)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
      await driver.execute(sql, [
        r.id as string, r.topic as string, r.figure as string, r.status as string,
        r.basisNote as string, a.unit as string, a.value as number, a.source as string,
        a.sourceUrl as string, a.reportDate as string, a.tier as string,
        a.originalPublisher as string, a.retrievalMethod as string, a.evidenceMode as string, a.documentVersion as string, (a.retrievedAt as string | null) ?? null,
        b.unit as string, b.value as number, b.source as string,
        b.sourceUrl as string, b.reportDate as string, b.tier as string,
        b.originalPublisher as string, b.retrievalMethod as string, b.evidenceMode as string, b.documentVersion as string, (b.retrievedAt as string | null) ?? null,
        (r.gapPct as number | null) ?? null, r.lastUpdated as string,
      ]);
    }
  }

  if (existsSync(join(dataDir, "data", "gazette", "gazette.json"))) {
    const gz = load("gazette/gazette.json");
    for (const r of gz.records as Array<Record<string, unknown>>) {
      const sql =
        dialect === "postgres"
          ? `INSERT INTO gazette_notices (id,appointee,position,instrument,notice_number,appointment_date,gazette_date,term,source,source_url,source_report_date,last_updated)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (id) DO NOTHING`
          : `INSERT OR REPLACE INTO gazette_notices (id,appointee,position,instrument,notice_number,appointment_date,gazette_date,term,source,source_url,source_report_date,last_updated)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`;
      await driver.execute(sql, [
        r.id as string, r.appointee as string, r.position as string, r.instrument as string,
        (r.noticeNumber as string | null) ?? null, (r.appointmentDate as string | null) ?? null,
        r.gazetteDate as string, (r.term as string | null) ?? null,
        r.source as string, r.sourceUrl as string, r.sourceReportDate as string, r.lastUpdated as string,
      ]);
    }
  }

  const dbBool = (value: unknown): SqlParam => value == null ? null : dialect === "postgres" ? (value ? "true" : "false") : value ? 1 : 0;

  const domainBuilders: Record<string, (d: Record<string, unknown>, c: number | null) => { cols: string[]; vals: SqlParam[] }> = {
    domain_health: (d, c) => ({
      cols: ["county_code", "referral_hospital", "total_facilities", "hospital_beds", "health_workers", "under5_mortality", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.referralHospital as string ?? null, d.totalFacilities as number ?? null, d.hospitalBeds as number ?? null, d.healthWorkers as number ?? null, d.under5Mortality as number ?? null, "KHIS/MoH", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_education: (d, c) => ({
      cols: ["county_code", "primary_schools", "secondary_schools", "enrolment_primary", "enrolment_secondary", "literacy_rate_pct", "kcse_mean_grade", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.primarySchools as number ?? null, d.secondarySchools as number ?? null, d.enrolmentPrimary as number ?? null, d.enrolmentSecondary as number ?? null, d.literacyRatePct as number ?? null, d.kcseMeanGrade as string ?? null, "KNBS/KNEC", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_agriculture: (d, c) => ({
      cols: ["county_code", "main_crops", "livestock_head", "agriculture_gva_share_pct", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.mainCrops as string ?? null, d.livestockHead as number ?? null, d.agricultureGvaSharePct as number ?? null, "KNBS Economic Survey", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_infrastructure: (d, c) => ({
      cols: ["county_code", "paved_road_km", "electrification_pct", "water_coverage_pct", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.pavedRoadKm as number ?? null, d.electrificationPct as number ?? null, d.waterCoveragePct as number ?? null, "KeRRA/KPLC/CIDP", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_projects: (d, c) => ({
      cols: ["county_code", "active_projects", "stalled_projects", "development_absorption_pct", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.activeProjects as number ?? null, d.stalledProjects as number ?? null, d.developmentAbsorptionPct as number ?? null, "CoB CG-BIRR", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_procurement: (d, c) => ({
      cols: ["county_code", "tenders_awarded", "tender_value_kshs_m", "single_sourced_pct", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.tendersAwarded as number ?? null, d.tenderValueKshsM as number ?? null, d.singleSourcedPct as number ?? null, "PPRA", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_environment: (d, c) => ({
      cols: ["county_code", "forest_cover_pct", "protected_area_sq_km", "source", "updated_at", "data_available", "partial_fields_json", "note", "source_url"],
      vals: [c, d.forestCoverPct as number ?? null, d.protectedAreaSqKm as number ?? null, "KNBS/NEMA", now, dbBool(d.dataAvailable), JSON.stringify(d.partialFields ?? []), JSON.stringify(d.note ?? d.__metaNote ?? null), d.sourceUrl as string ?? null],
    }),
    domain_demographics: (d, c) => ({ cols: ["county_code", "payload_json", "source", "source_url", "updated_at"], vals: [c, JSON.stringify(d.payload), d.__source as string ?? null, d.__sourceUrl as string ?? null, now] }),
    domain_finance: (d, c) => ({ cols: ["county_code", "payload_json", "source", "source_url", "updated_at"], vals: [c, JSON.stringify(d.payload), d.__source as string ?? null, d.__sourceUrl as string ?? null, now] }),
    domain_governance: (d, c) => ({ cols: ["county_code", "payload_json", "source", "source_url", "updated_at"], vals: [c, JSON.stringify(d.payload), d.__source as string ?? null, d.__sourceUrl as string ?? null, now] }),
    domain_elections: (d, c) => ({ cols: ["county_code", "payload_json", "source", "source_url", "updated_at"], vals: [c, JSON.stringify(d.payload), d.__source as string ?? null, d.__sourceUrl as string ?? null, now] }),
  };

  for (const [table, rel] of Object.entries(domainFiles)) {
    if (!existsSync(join(dataDir, "data", rel))) continue;
    const file = load(rel);
    let countyRows = file.counties as Record<string, Record<string, unknown>> | Array<Record<string, unknown>>;
    if (table === "domain_finance" && Array.isArray(countyRows)) {
      const currentRows = countyRows.filter((row) => row.fiscalYear === "2023/24");
      const byName = new Map(currentRows.map((row) => [normalizeCountyName(String(row.countyName)), row]));
      countyRows = Object.fromEntries((master.counties as Array<{ name: string }>).map((county) => {
        const found = byName.get(normalizeCountyName(county.name));
        if (!found) return [county.name, { countyName: county.name, fiscalYear: "2023/24", dataAvailable: false, partialFields: ["approvedBudget", "actualExpenditure", "overallAbsorption", "developmentAbsorption", "pendingBills"], approvedBudget: null, actualExpenditure: null, overallAbsorption: null, developmentAbsorption: null, pendingBills: null }];
        const partialFields = ["approvedBudget", "actualExpenditure", "overallAbsorption", "developmentAbsorption", "pendingBills"].filter((key) => found[key] == null);
        return [county.name, { ...found, dataAvailable: true, partialFields }];
      }));
    }
    for (const [countyName, raw] of Object.entries(countyRows as Record<string, Record<string, unknown>>)) {
      const builder = domainBuilders[table];
      const d = ["domain_demographics", "domain_finance", "domain_governance", "domain_elections"].includes(table)
        ? { payload: { ...raw, datasetNote: file._meta?.note ?? file._meta?.notes ?? null }, __source: file._meta?.source ?? null, __sourceUrl: table === "domain_demographics" ? file._meta?.url ?? null : raw.sourceUrl ?? null }
        : { ...raw, __metaNote: file._meta?.note ?? file._meta?.notes ?? null };
      const { cols, vals } = builder(d, codeByName.get(countyName) ?? codeByName.get(normalizeCountyName(countyName)) ?? null);
      const placeholders = cols.map((_, i) => "$" + (i + 1)).join(",");
      const updates = cols.slice(1).map((column) => `${column}=EXCLUDED.${column}`).join(",");
      const sql =
        dialect === "postgres"
          ? `INSERT INTO ${table} (${cols.join(",")}) VALUES (${placeholders}) ON CONFLICT (county_code) DO UPDATE SET ${updates}`
          : `INSERT OR REPLACE INTO ${table} (${cols.join(",")}) VALUES (${placeholders})`;
      await driver.execute(sql, vals);
    }
  }

  const seedSql = dialect === "postgres"
    ? "INSERT INTO data_seed_versions (dataset,revision,applied_at) VALUES ($1,$2,$3) ON CONFLICT (dataset) DO UPDATE SET revision=EXCLUDED.revision,applied_at=EXCLUDED.applied_at"
    : "INSERT OR REPLACE INTO data_seed_versions (dataset,revision,applied_at) VALUES ($1,$2,$3)";
  await driver.execute(seedSql, ["read-models", revision, new Date().toISOString()]);
}

interface HistoricalOfficeholderRecord {
  id: string;
  name: string;
  title: string;
  party?: string;
  coalition: string;
  level: string;
  jurisdiction: string;
  countyCode?: number | null;
  termStart: string;
  termEnd: string;
  bio?: string | null;
  bioSource: string;
  sourceUrl: string;
  verified: boolean;
  isFormer: boolean;
}

/** Load and validate the small, curated history dataset. This runs independently
 * of seedIfEmpty so upgrades to an existing database also receive history. */
export async function seedHistoricalOfficeholders(driver: DbDriver, opts: SeedOptions): Promise<void> {
  const file = join(opts.dataDir, "data", "counties", "historical-officeholders.json");
  if (!existsSync(file)) return;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as { records?: unknown };
  if (!Array.isArray(parsed.records)) throw new Error("historical-officeholders.json must contain a records array");

  const records: HistoricalOfficeholderRecord[] = [];
  const ids = new Set<string>();
  for (const value of parsed.records) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("historical officeholder records must be objects");
    }
    const r = value as Record<string, unknown>;
    if (typeof r.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(r.id) || ids.has(r.id)) {
      throw new Error(`invalid or duplicate historical officeholder id: ${String(r.id)}`);
    }
    for (const key of ["name", "title", "coalition", "level", "jurisdiction", "termStart", "termEnd", "bioSource", "sourceUrl"]) {
      if (typeof r[key] !== "string" || !(r[key] as string).trim()) {
        throw new Error(`historical officeholder ${r.id} requires ${key}`);
      }
    }
    if (!/^\d{4}(?:-\d{2}-\d{2})?$/.test(r.termStart as string) ||
        !/^\d{4}(?:-\d{2}-\d{2})?$/.test(r.termEnd as string)) {
      throw new Error(`historical officeholder ${r.id} has an invalid term date`);
    }
    if (r.verified !== false || r.isFormer !== true) {
      throw new Error(`historical officeholder ${r.id} must use verified:false and isFormer:true`);
    }
    if (r.countyCode !== null && r.countyCode !== undefined &&
        (typeof r.countyCode !== "number" || !Number.isInteger(r.countyCode) || r.countyCode < 1 || r.countyCode > 47)) {
      throw new Error(`historical officeholder ${r.id} has an invalid countyCode`);
    }
    try {
      const source = new URL(r.sourceUrl as string);
      if (source.protocol !== "https:") throw new Error("not https");
    } catch {
      throw new Error(`historical officeholder ${r.id} requires an https sourceUrl`);
    }
    ids.add(r.id);
    records.push(r as unknown as HistoricalOfficeholderRecord);
  }

  // IDs are stable public identifiers. A historical ID must never silently
  // become a second current representative with the same identifier.
  const current = await driver.query<{ id: string }>("SELECT id FROM representatives");
  const currentIds = new Set(current.map((row) => row.id));
  const overlap = records.find((record) => currentIds.has(record.id));
  if (overlap) throw new Error(`historical officeholder id overlaps a current representative: ${overlap.id}`);

  for (const r of records) {
    const columns = "id,full_name,title,party,coalition,level,jurisdiction,county_code,term_start,term_end,verified,bio,bio_source,source_url,is_former";
    const values = [r.id, r.name, r.title, r.party ?? "", r.coalition, r.level, r.jurisdiction, r.countyCode ?? null,
      r.termStart, r.termEnd, r.verified ? 1 : 0, r.bio ?? null, r.bioSource, r.sourceUrl, r.isFormer ? 1 : 0];
    const sql = opts.dialect === "postgres"
      ? `INSERT INTO historical_officeholders (${columns}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (id) DO UPDATE SET full_name=EXCLUDED.full_name,title=EXCLUDED.title,party=EXCLUDED.party,
         coalition=EXCLUDED.coalition,level=EXCLUDED.level,jurisdiction=EXCLUDED.jurisdiction,county_code=EXCLUDED.county_code,
         term_start=EXCLUDED.term_start,term_end=EXCLUDED.term_end,verified=EXCLUDED.verified,bio=EXCLUDED.bio,
         bio_source=EXCLUDED.bio_source,source_url=EXCLUDED.source_url,is_former=EXCLUDED.is_former`
      : `INSERT OR REPLACE INTO historical_officeholders (${columns}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`;
    await driver.execute(sql, values);
  }
}

interface DebtSourceSeedRecord {
  id: string;
  series: string;
  kind: string;
  group: string | null;
  label: string;
  asOf: string | null;
  period: string | null;
  amount: number | null;
  unit: string;
  sharePct: number | null;
  basis: string;
  provisional: boolean;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
  extract: string;
}

interface DebtReconciliationSeedRecord {
  id: string;
  topic: string;
  asOf: string | null;
  status: string;
  basisNote: string;
  materialityThresholdKshBillions: number;
  differenceKshBillions: number | null;
  absoluteDifferenceKshBillions: number | null;
  left: { observationId: string } | null;
  right: { observationId: string } | null;
  lastUpdated: string;
}

/** Seed/upgrade the source-specific debt register independently of the main
 * county seed. Existing databases therefore receive migration 0019's rows even
 * when counties are already present. */
export async function seedDebtSourceSeries(driver: DbDriver, opts: SeedOptions): Promise<void> {
  const file = join(opts.dataDir, "data", "debt", "source-series.json");
  if (!existsSync(file)) return;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as {
    records?: DebtSourceSeedRecord[];
    reconciliations?: DebtReconciliationSeedRecord[];
  };
  if (!Array.isArray(parsed.records) || !Array.isArray(parsed.reconciliations)) {
    throw new Error("source-series.json must contain records and reconciliations arrays");
  }
  const ids = new Set<string>();
  for (const r of parsed.records) {
    if (!r.id || ids.has(r.id) || !r.series || !r.unit || !r.sourceUrl?.startsWith("https://")) {
      throw new Error(`invalid or duplicate debt source observation: ${String(r.id)}`);
    }
    ids.add(r.id);
  }
  const observationColumns = "id,series,kind,section,label,as_of,period,amount,unit,share_pct,basis,provisional,source,source_url,source_report_date,last_updated,extract_path";
  const observationValues = (r: DebtSourceSeedRecord) => [
    r.id, r.series, r.kind, r.group ?? null, r.label, r.asOf ?? null, r.period ?? null,
    r.amount ?? null, r.unit, r.sharePct ?? null, r.basis, r.provisional ? 1 : 0,
    r.source, r.sourceUrl, r.sourceReportDate, r.lastUpdated, r.extract,
  ];
  for (const r of parsed.records) {
    const values = observationValues(r);
    const sql = opts.dialect === "postgres"
      ? `INSERT INTO debt_source_observations (${observationColumns}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (id) DO UPDATE SET series=EXCLUDED.series,kind=EXCLUDED.kind,section=EXCLUDED.section,
         label=EXCLUDED.label,as_of=EXCLUDED.as_of,period=EXCLUDED.period,amount=EXCLUDED.amount,unit=EXCLUDED.unit,
         share_pct=EXCLUDED.share_pct,basis=EXCLUDED.basis,provisional=EXCLUDED.provisional,source=EXCLUDED.source,
         source_url=EXCLUDED.source_url,source_report_date=EXCLUDED.source_report_date,last_updated=EXCLUDED.last_updated,
         extract_path=EXCLUDED.extract_path`
      : `INSERT OR REPLACE INTO debt_source_observations (${observationColumns}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
    await driver.execute(sql, values);
  }
  const reconciliationColumns = "id,topic,as_of,status,basis_note,materiality_threshold_ksh_b,difference_ksh_b,absolute_difference_ksh_b,left_observation_id,right_observation_id,last_updated";
  for (const r of parsed.reconciliations) {
    if (!r.id || (r.left && !ids.has(r.left.observationId)) || (r.right && !ids.has(r.right.observationId))) {
      throw new Error(`invalid debt reconciliation or missing observation: ${String(r.id)}`);
    }
    const values = [
      r.id, r.topic, r.asOf ?? null, r.status, r.basisNote, r.materialityThresholdKshBillions,
      r.differenceKshBillions ?? null, r.absoluteDifferenceKshBillions ?? null,
      r.left?.observationId ?? null, r.right?.observationId ?? null, r.lastUpdated,
    ];
    const sql = opts.dialect === "postgres"
      ? `INSERT INTO debt_reconciliations (${reconciliationColumns}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET topic=EXCLUDED.topic,as_of=EXCLUDED.as_of,status=EXCLUDED.status,
         basis_note=EXCLUDED.basis_note,materiality_threshold_ksh_b=EXCLUDED.materiality_threshold_ksh_b,
         difference_ksh_b=EXCLUDED.difference_ksh_b,absolute_difference_ksh_b=EXCLUDED.absolute_difference_ksh_b,
         left_observation_id=EXCLUDED.left_observation_id,right_observation_id=EXCLUDED.right_observation_id,
         last_updated=EXCLUDED.last_updated`
      : `INSERT OR REPLACE INTO debt_reconciliations (${reconciliationColumns}) VALUES (?,?,?,?,?,?,?,?,?,?,?)`;
    await driver.execute(sql, values);
  }
}
