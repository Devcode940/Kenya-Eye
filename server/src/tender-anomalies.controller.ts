import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Tender anomalies / procurement red flags: entity-level records citing
 * Auditor-General, EACC/ODPP, PPARB and PPRA findings.
 *
 * The dataset is ingested at build time by
 * ingestion/tender-anomalies/fetch_tender_anomalies.mjs into
 * kenya-county-data/data/tender-anomalies/tender-anomalies.json (source of
 * truth) and seeded into the tender_anomalies table — this controller is a
 * thin read model:
 *
 *   GET /api/tender-anomalies
 *   GET /api/tender-anomalies?type=conflict_of_interest
 *   GET /api/tender-anomalies?status=charged
 *   GET /api/tender-anomalies?q=Nakuru
 *   GET /api/tender-anomalies?entity=County
 *
 * Filters combine with AND; an unknown type/status value yields [] (same
 * no-match behaviour as ?level= on /api/budget-absorption). Amounts are Kshs.
 */
const ANOMALY_TYPES = new Set([
  "conflict_of_interest",
  "restricted_procurement_abuse",
  "contract_variation",
  "missing_documentation",
  "shell_related_companies",
  "advance_payment_incomplete_work",
  "tender_splitting",
  "failure_to_declare_interest",
  "other",
]);
const STATUSES = new Set(["under_investigation", "charged", "resolved", "flagged_in_audit"]);

export interface TenderAnomalyRow {
  id: string;
  entity: string;
  tenderReference: string | null;
  anomalyType: string;
  amountKes: number | null;
  status: string;
  reportingDate: string;
  source: string;
  sourceUrl: string;
  lastUpdated: string;
}

interface TenderAnomalyDbRow {
  id: string;
  entity: string;
  tender_reference: string | null;
  anomaly_type: string;
  amount_kes: number | null;
  status: string;
  reporting_date: string;
  source: string;
  source_url: string;
  last_updated: string;
}

function mapRow(r: TenderAnomalyDbRow): TenderAnomalyRow {
  return {
    id: r.id,
    entity: r.entity,
    tenderReference: r.tender_reference,
    anomalyType: r.anomaly_type,
    amountKes: r.amount_kes,
    status: r.status,
    reportingDate: r.reporting_date,
    source: r.source,
    sourceUrl: r.source_url,
    lastUpdated: r.last_updated,
  };
}

@Controller("tender-anomalies")
export class TenderAnomaliesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("type") type: string | undefined,
    @Query("status") status: string | undefined,
    @Query("q") q: string | undefined,
    @Query("entity") entity: string | undefined,
  ): Promise<TenderAnomalyRow[]> {
    const where: string[] = [];
    const params: (string | number | null)[] = [];

    if (type !== undefined) {
      if (!ANOMALY_TYPES.has(type)) return [];
      params.push(type);
      where.push(`anomaly_type = $${params.length}`);
    }
    if (status !== undefined) {
      if (!STATUSES.has(status)) return [];
      params.push(status);
      where.push(`status = $${params.length}`);
    }
    if (entity !== undefined && entity !== "") {
      params.push(`%${entity}%`);
      where.push(`entity LIKE $${params.length}`);
    }
    if (q !== undefined && q !== "") {
      params.push(`%${q.toLowerCase()}%`);
      const n = `$${params.length}`;
      where.push(`(LOWER(entity) LIKE ${n} OR LOWER(COALESCE(tender_reference, '')) LIKE ${n} OR LOWER(source) LIKE ${n})`);
    }

    const rows = await this.db.query<TenderAnomalyDbRow>(
      `SELECT id, entity, tender_reference, anomaly_type, amount_kes, status,
              reporting_date, source, source_url, last_updated
         FROM tender_anomalies
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY reporting_date DESC, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
