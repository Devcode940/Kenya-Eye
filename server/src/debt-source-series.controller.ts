import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Source-specific debt/fiscal observations and pairwise reconciliations.
 *
 * GET /api/debt-source-series
 *   ?series=...&kind=...&asOf=YYYY-MM-DD&period=...&group=...
 * GET /api/debt-source-series/reconciliations
 *   ?status=match|material difference|one source only|not comparable&topic=...&asOf=...
 *
 * Observation amounts remain in their published unit. Reconciliation sides are
 * resolved from observation IDs and retain their original source provenance;
 * no value is averaged or selected as canonical.
 */
const KINDS = new Set([
  "stock",
  "creditor",
  "domestic-holder",
  "domestic-instrument",
  "fiscal-revenue",
  "fiscal-expenditure",
  "fiscal-financing",
  "share",
  "holder-share",
]);
const STATUSES = new Set(["match", "material difference", "one source only", "not comparable"]);

type DebtSourceKind =
  | "stock"
  | "creditor"
  | "domestic-holder"
  | "domestic-instrument"
  | "fiscal-revenue"
  | "fiscal-expenditure"
  | "fiscal-financing"
  | "share"
  | "holder-share";
type DebtSourceUnit = "Ksh billions" | "Ksh millions" | "USD billions" | "USD millions" | "percent";
type ReconciliationStatus = "match" | "material difference" | "one source only" | "not comparable";

export interface DebtSourceRecord {
  id: string;
  series: string;
  kind: DebtSourceKind;
  group: string | null;
  label: string;
  asOf: string | null;
  period: string | null;
  amount: number | null;
  unit: DebtSourceUnit;
  sharePct: number | null;
  basis: string;
  provisional: boolean;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
  extract: string;
}

export interface DebtSourceSide {
  observationId: string;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
  asOf: string | null;
  amount: number | null;
  unit: DebtSourceUnit;
  provisional: boolean;
  basis: string;
}

export interface DebtReconciliationRow {
  id: string;
  topic: string;
  asOf: string | null;
  status: ReconciliationStatus;
  basisNote: string;
  materialityThresholdKshBillions: number;
  differenceKshBillions: number | null;
  absoluteDifferenceKshBillions: number | null;
  left: DebtSourceSide | null;
  right: DebtSourceSide | null;
  lastUpdated: string;
}

interface DebtSourceDbRow {
  id: string;
  series: string;
  kind: string;
  section: string | null;
  label: string;
  as_of: string | null;
  period: string | null;
  amount: number | null;
  unit: string;
  share_pct: number | null;
  basis: string;
  provisional: number;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
  extract_path: string;
}

interface DebtReconciliationDbRow {
  id: string;
  topic: string;
  as_of: string | null;
  status: string;
  basis_note: string;
  materiality_threshold_ksh_b: number;
  difference_ksh_b: number | null;
  absolute_difference_ksh_b: number | null;
  left_observation_id: string | null;
  right_observation_id: string | null;
  last_updated: string;
}

const OBSERVATION_COLUMNS = `id, series, kind, section, label, as_of, period, amount, unit,
  share_pct, basis, provisional, source, source_url, source_report_date, last_updated, extract_path`;

function mapObservation(r: DebtSourceDbRow): DebtSourceRecord {
  return {
    id: r.id,
    series: r.series,
    kind: r.kind as DebtSourceKind,
    group: r.section,
    label: r.label,
    asOf: r.as_of,
    period: r.period,
    amount: r.amount,
    unit: r.unit as DebtSourceUnit,
    sharePct: r.share_pct,
    basis: r.basis,
    provisional: Boolean(r.provisional),
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
    extract: r.extract_path,
  };
}

function sideFor(record: DebtSourceRecord): DebtSourceSide {
  return {
    observationId: record.id,
    source: record.source,
    sourceUrl: record.sourceUrl,
    sourceReportDate: record.sourceReportDate,
    lastUpdated: record.lastUpdated,
    asOf: record.asOf,
    amount: record.amount,
    unit: record.unit,
    provisional: record.provisional,
    basis: record.basis,
  };
}

@Controller("debt-source-series")
export class DebtSourceSeriesController {
  constructor(private readonly db: DatabaseService) {}

  @Get("reconciliations")
  async reconciliations(
    @Query("status") status: string | undefined,
    @Query("topic") topic: string | undefined,
    @Query("asOf") asOf: string | undefined,
  ): Promise<DebtReconciliationRow[]> {
    const where: string[] = [];
    const params: string[] = [];
    if (status !== undefined && status !== "") {
      if (!STATUSES.has(status)) return [];
      params.push(status);
      where.push(`status = $${params.length}`);
    }
    if (topic !== undefined && topic !== "") {
      params.push(`%${topic}%`);
      where.push(`topic LIKE $${params.length}`);
    }
    if (asOf !== undefined && asOf !== "") {
      params.push(asOf);
      where.push(`as_of = $${params.length}`);
    }
    const rows = await this.db.query<DebtReconciliationDbRow>(
      `SELECT id, topic, as_of, status, basis_note, materiality_threshold_ksh_b,
              difference_ksh_b, absolute_difference_ksh_b, left_observation_id,
              right_observation_id, last_updated
         FROM debt_reconciliations
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY as_of DESC, id`,
      params,
    );
    const ids = [...new Set(rows.flatMap((row) => [row.left_observation_id, row.right_observation_id]).filter((id): id is string => Boolean(id)))];
    const observations = new Map<string, DebtSourceRecord>();
    if (ids.length > 0) {
      const placeholders = ids.map((_, index) => `$${index + 1}`).join(",");
      const observationRows = await this.db.query<DebtSourceDbRow>(
        `SELECT ${OBSERVATION_COLUMNS} FROM debt_source_observations WHERE id IN (${placeholders})`,
        ids,
      );
      for (const row of observationRows) {
        const record = mapObservation(row);
        observations.set(record.id, record);
      }
    }
    const side = (id: string | null): DebtSourceSide | null => {
      if (!id) return null;
      const record = observations.get(id);
      if (!record) throw new Error(`debt reconciliation references missing observation ${id}`);
      return sideFor(record);
    };
    return rows.map((row) => ({
      id: row.id,
      topic: row.topic,
      asOf: row.as_of,
      status: row.status as ReconciliationStatus,
      basisNote: row.basis_note,
      materialityThresholdKshBillions: row.materiality_threshold_ksh_b,
      differenceKshBillions: row.difference_ksh_b,
      absoluteDifferenceKshBillions: row.absolute_difference_ksh_b,
      left: side(row.left_observation_id),
      right: side(row.right_observation_id),
      lastUpdated: row.last_updated,
    }));
  }

  @Get()
  async list(
    @Query("series") series: string | undefined,
    @Query("kind") kind: string | undefined,
    @Query("asOf") asOf: string | undefined,
    @Query("period") period: string | undefined,
    @Query("group") group: string | undefined,
  ): Promise<DebtSourceRecord[]> {
    const where: string[] = [];
    const params: string[] = [];
    if (series !== undefined && series !== "") {
      params.push(series);
      where.push(`series = $${params.length}`);
    }
    if (kind !== undefined && kind !== "") {
      if (!KINDS.has(kind)) return [];
      params.push(kind);
      where.push(`kind = $${params.length}`);
    }
    if (asOf !== undefined && asOf !== "") {
      params.push(asOf);
      where.push(`as_of = $${params.length}`);
    }
    if (period !== undefined && period !== "") {
      params.push(period);
      where.push(`period = $${params.length}`);
    }
    if (group !== undefined && group !== "") {
      params.push(group);
      where.push(`section = $${params.length}`);
    }
    const rows = await this.db.query<DebtSourceDbRow>(
      `SELECT ${OBSERVATION_COLUMNS}
         FROM debt_source_observations
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY as_of DESC, series, kind, section, label, id`,
      params,
    );
    return rows.map(mapObservation);
  }
}
