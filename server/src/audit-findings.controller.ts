import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Summarized Auditor-General report findings — concise summaries of official
 * OAG report findings per county and at national/report level, with key issues
 * quoted from cited report extracts (direct or relayed, with evidence tier recorded). fiscalYear is
 * null where the source does not state it; opinion types are not carried here
 * (they live in the audit-opinions dataset and are joined only at display).
 *
 * Ingested at build time by ingestion/audit/fetch_audit_findings.mjs into
 * kenya-county-data/data/audit/audit-findings.json (source of truth) and
 * seeded into the audit_findings table — thin read model:
 *
 *   GET /api/audit-findings
 *   GET /api/audit-findings?level=county|national
 *   GET /api/audit-findings?entity=Nakuru
 *   GET /api/audit-findings?fy=2023%2F24
 *
 * Filters combine with AND; an unknown level value yields [].
 */
const LEVELS = new Set(["national", "county"]);

export interface AuditFindingRow {
  id: string;
  level: "national" | "county";
  entity: string | null;
  fiscalYear: string | null;
  summary: string;
  keyIssues: string[];
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

interface AuditFindingDbRow {
  id: string;
  level: string;
  entity: string | null;
  fiscal_year: string | null;
  summary: string;
  key_issues: string;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

function mapRow(r: AuditFindingDbRow): AuditFindingRow {
  let keyIssues: string[] = [];
  try {
    const parsed: unknown = JSON.parse(r.key_issues);
    if (Array.isArray(parsed)) keyIssues = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    keyIssues = [];
  }
  return {
    id: r.id,
    level: r.level as AuditFindingRow["level"],
    entity: r.entity,
    fiscalYear: r.fiscal_year,
    summary: r.summary,
    keyIssues,
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
  };
}

@Controller("audit-findings")
export class AuditFindingsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("level") level: string | undefined,
    @Query("entity") entity: string | undefined,
    @Query("fy") fy: string | undefined,
  ): Promise<AuditFindingRow[]> {
    const where: string[] = [];
    const params: string[] = [];

    if (level !== undefined && level !== "") {
      if (!LEVELS.has(level)) return [];
      params.push(level);
      where.push(`level = $${params.length}`);
    }
    if (entity !== undefined && entity !== "") {
      params.push(entity);
      where.push(`entity = $${params.length}`);
    }
    if (fy !== undefined && fy !== "") {
      params.push(fy);
      where.push(`fiscal_year = $${params.length}`);
    }

    const rows = await this.db.query<AuditFindingDbRow>(
      `SELECT id, level, entity, fiscal_year, summary, key_issues,
              source, source_url, source_report_date, last_updated
         FROM audit_findings
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY CASE level WHEN 'county' THEN 0 ELSE 1 END,
                 entity,
                 (fiscal_year IS NULL), fiscal_year DESC,
                 id`,
      params,
    );
    return rows.map(mapRow);
  }
}
