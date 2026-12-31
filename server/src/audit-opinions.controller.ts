import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Auditor-General audit opinions — per-entity county and national consolidated
 * opinions, plus published audited-entity distributions (national MDA universe,
 * county executives/assemblies, county revenue funds, historical distributions).
 *
 * The dataset is ingested at build time by ingestion/audit/fetch_audit_opinions.mjs
 * into kenya-county-data/data/audit/audit-opinions.json (source of truth) and seeded
 * into the audit_opinions table — this controller is a thin read model:
 *
 *   GET /api/audit-opinions
 *   GET /api/audit-opinions?level=national|county
 *   GET /api/audit-opinions?fy=2023/24
 *   GET /api/audit-opinions?opinion=Unmodified|Qualified|Adverse|Disclaimer|Not Audited
 *   GET /api/audit-opinions?entity=Nairobi
 *
 * Entity records carry an opinion with null counts; aggregate records carry counts
 * with a null opinion. Filters combine with AND; an unknown level/opinion value
 * yields []. Query params are URL-encoded (e.g. fy=2023%2F24).
 */
const LEVELS = new Set(["national", "county"]);
const OPINIONS = new Set(["Unmodified", "Qualified", "Adverse", "Disclaimer", "Not Audited"]);

export interface AuditOpinionRow {
  id: string;
  level: "national" | "county";
  entity: string | null;
  fiscalYear: string;
  opinion: string | null;
  auditedN: number | null;
  unmodifiedN: number | null;
  qualifiedN: number | null;
  adverseN: number | null;
  disclaimerN: number | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string | null;
  lastUpdated: string;
}

interface AuditOpinionDbRow {
  id: string;
  level: string;
  entity: string | null;
  fiscal_year: string;
  opinion: string | null;
  audited_n: number | null;
  unmodified_n: number | null;
  qualified_n: number | null;
  adverse_n: number | null;
  disclaimer_n: number | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

function mapRow(r: AuditOpinionDbRow): AuditOpinionRow {
  return {
    id: r.id,
    level: r.level as AuditOpinionRow["level"],
    entity: r.entity,
    fiscalYear: r.fiscal_year,
    opinion: r.opinion,
    auditedN: r.audited_n,
    unmodifiedN: r.unmodified_n,
    qualifiedN: r.qualified_n,
    adverseN: r.adverse_n,
    disclaimerN: r.disclaimer_n,
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
  };
}

@Controller("audit-opinions")
export class AuditOpinionsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("level") level: string | undefined,
    @Query("fy") fy: string | undefined,
    @Query("opinion") opinion: string | undefined,
    @Query("entity") entity: string | undefined,
  ): Promise<AuditOpinionRow[]> {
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
    if (opinion !== undefined) {
      if (!OPINIONS.has(opinion)) return [];
      params.push(opinion);
      where.push(`opinion = $${params.length}`);
    }
    if (entity !== undefined && entity !== "") {
      params.push(`%${entity}%`);
      where.push(`entity LIKE $${params.length}`);
    }

    const rows = await this.db.query<AuditOpinionDbRow>(
      `SELECT id, level, entity, fiscal_year, opinion, audited_n, unmodified_n,
              qualified_n, adverse_n, disclaimer_n, source, source_url,
              source_report_date, last_updated
         FROM audit_opinions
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
