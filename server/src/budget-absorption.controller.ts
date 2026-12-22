import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Budget absorption records from the Controller of Budget (CoB) National and
 * County Governments Budget Implementation Review Reports (BIRR).
 *
 * The dataset is ingested at build time by ingestion/treasury/fetch_cob_absorption.mjs
 * into kenya-county-data/data/absorption/absorption.json (source of truth) and
 * seeded into the budget_absorption table — this controller is a thin read model:
 *
 *   GET /api/budget-absorption
 *   GET /api/budget-absorption?level=national|county
 *   GET /api/budget-absorption?fy=2023/24
 *   GET /api/budget-absorption?period=quarter|half-year|annual
 *   GET /api/budget-absorption?county=Nairobi
 *
 * Filters combine with AND; an unknown level/period value yields [] (same
 * no-match behaviour as ?fy= on /api/finance). Amounts are Kshs millions.
 */
const LEVELS = new Set(["national", "county"]);
const PERIODS = new Set(["quarter", "half-year", "annual"]);

export interface BudgetAbsorptionRow {
  id: string;
  level: "national" | "county";
  /** County name for per-county rows; null for national / all-counties aggregates. */
  entity: string | null;
  fiscalYear: string;
  reportingPeriod: "quarter" | "half-year" | "annual";
  approvedBudget: number;
  actualExpenditure: number;
  overallAbsorption: number;
  recurrentAbsorption: number | null;
  developmentAbsorption: number | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

interface BudgetAbsorptionDbRow {
  id: string;
  level: string;
  entity: string | null;
  fiscal_year: string;
  reporting_period: string;
  approved_budget_m: number;
  actual_expenditure_m: number;
  overall_absorption_pct: number;
  recurrent_absorption_pct: number | null;
  development_absorption_pct: number | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

function mapRow(r: BudgetAbsorptionDbRow): BudgetAbsorptionRow {
  return {
    id: r.id,
    level: r.level as BudgetAbsorptionRow["level"],
    entity: r.entity,
    fiscalYear: r.fiscal_year,
    reportingPeriod: r.reporting_period as BudgetAbsorptionRow["reportingPeriod"],
    approvedBudget: r.approved_budget_m,
    actualExpenditure: r.actual_expenditure_m,
    overallAbsorption: r.overall_absorption_pct,
    recurrentAbsorption: r.recurrent_absorption_pct,
    developmentAbsorption: r.development_absorption_pct,
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
  };
}

@Controller("budget-absorption")
export class BudgetAbsorptionController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("level") level: string | undefined,
    @Query("fy") fy: string | undefined,
    @Query("period") period: string | undefined,
    @Query("county") county: string | undefined,
  ): Promise<BudgetAbsorptionRow[]> {
    const where: string[] = [];
    const params: (string | number | null)[] = [];

    if (level !== undefined) {
      if (!LEVELS.has(level)) return [];
      params.push(level);
      where.push(`level = $${params.length}`);
    }
    if (fy !== undefined && fy !== "") {
      params.push(fy);
      where.push(`fiscal_year = $${params.length}`);
    }
    if (period !== undefined) {
      if (!PERIODS.has(period)) return [];
      params.push(period);
      where.push(`reporting_period = $${params.length}`);
    }
    if (county !== undefined && county !== "") {
      params.push(`%${county}%`);
      where.push(`entity LIKE $${params.length}`);
    }

    const rows = await this.db.query<BudgetAbsorptionDbRow>(
      `SELECT id, level, entity, fiscal_year, reporting_period,
              approved_budget_m, actual_expenditure_m, overall_absorption_pct,
              recurrent_absorption_pct, development_absorption_pct,
              source, source_url, source_report_date, last_updated
         FROM budget_absorption
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY fiscal_year DESC,
                 CASE level WHEN 'national' THEN 0 ELSE 1 END,
                 CASE WHEN entity IS NULL THEN 0 ELSE 1 END,
                 entity, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
