import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Pending bills and outstanding payables — Controller of Budget national/county
 * pending bills, county CG-BIRR trade payables, per-county published figures, and
 * the Auditor-General outstanding-bills statement (a different measure — the API
 * mirrors the dataset source column; do not sum records across sources).
 *
 * The dataset is ingested at build time by ingestion/pending-bills/fetch_pending_bills.mjs
 * into kenya-county-data/data/pending-bills/pending-bills.json (source of truth) and
 * seeded into the pending_bills table — this controller is a thin read model:
 *
 *   GET /api/pending-bills
 *   GET /api/pending-bills?level=national|county
 *   GET /api/pending-bills?fy=2023/24
 *   GET /api/pending-bills?asOf=2024-06-30
 *   GET /api/pending-bills?entity=Nairobi
 *
 * Filters combine with AND; an unknown level value yields []. Amounts are Ksh millions
 * as published. Query params are URL-encoded (e.g. fy=2023%2F24).
 */
const LEVELS = new Set(["national", "county"]);

export interface PendingBillRow {
  id: string;
  level: "national" | "county";
  entity: string | null;
  fiscalYear: string;
  asOf: string;
  amountM: number;
  stateCorporationsM: number | null;
  mdasM: number | null;
  executiveM: number | null;
  assemblyM: number | null;
  donorFundedM: number | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string | null;
  lastUpdated: string;
}

interface PendingBillDbRow {
  id: string;
  level: string;
  entity: string | null;
  fiscal_year: string;
  as_of: string;
  amount_m: number;
  state_corporations_m: number | null;
  mdas_m: number | null;
  executive_m: number | null;
  assembly_m: number | null;
  donor_funded_m: number | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

function mapRow(r: PendingBillDbRow): PendingBillRow {
  return {
    id: r.id,
    level: r.level as PendingBillRow["level"],
    entity: r.entity,
    fiscalYear: r.fiscal_year,
    asOf: r.as_of,
    amountM: r.amount_m,
    stateCorporationsM: r.state_corporations_m,
    mdasM: r.mdas_m,
    executiveM: r.executive_m,
    assemblyM: r.assembly_m,
    donorFundedM: r.donor_funded_m,
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
  };
}

@Controller("pending-bills")
export class PendingBillsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("level") level: string | undefined,
    @Query("fy") fy: string | undefined,
    @Query("asOf") asOf: string | undefined,
    @Query("entity") entity: string | undefined,
  ): Promise<PendingBillRow[]> {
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
    if (asOf !== undefined && asOf !== "") {
      params.push(asOf);
      where.push(`as_of = $${params.length}`);
    }
    if (entity !== undefined && entity !== "") {
      params.push(`%${entity}%`);
      where.push(`entity LIKE $${params.length}`);
    }

    const rows = await this.db.query<PendingBillDbRow>(
      `SELECT id, level, entity, fiscal_year, as_of, amount_m, state_corporations_m,
              mdas_m, executive_m, assembly_m, donor_funded_m, source, source_url,
              source_report_date, last_updated
         FROM pending_bills
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY as_of DESC,
                 CASE level WHEN 'national' THEN 0 ELSE 1 END,
                 CASE WHEN entity IS NULL THEN 0 ELSE 1 END,
                 entity, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
