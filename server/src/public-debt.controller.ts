import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Public debt and borrowing records — National Treasury Public Debt Bulletin stock
 * (total/domestic/external), external creditors and guarantees, domestic holders and
 * domestic instruments, plus CBK year-end anchors.
 *
 * The dataset is ingested at build time by ingestion/debt/fetch_public_debt.mjs into
 * kenya-county-data/data/debt/public-debt.json (source of truth) and seeded into the
 * public_debt table — this controller is a thin read model:
 *
 *   GET /api/public-debt
 *   GET /api/public-debt?kind=stock|creditor|domestic-holder|domestic-instrument
 *   GET /api/public-debt?asOf=2026-08-31
 *   GET /api/public-debt?group=bilateral
 *
 * Filters combine with AND; an unknown kind value yields [] (same no-match behaviour
 * as ?level= on /api/budget-absorption). Amounts are Ksh billions as published.
 */
const KINDS = new Set(["stock", "creditor", "domestic-holder", "domestic-instrument"]);

export interface PublicDebtRow {
  id: string;
  kind: "stock" | "creditor" | "domestic-holder" | "domestic-instrument";
  group: string | null;
  label: string | null;
  asOf: string;
  amountB: number;
  sharePct: number | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

interface PublicDebtDbRow {
  id: string;
  kind: string;
  section: string | null;
  label: string | null;
  as_of: string;
  amount_b: number;
  share_pct: number | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

function mapRow(r: PublicDebtDbRow): PublicDebtRow {
  return {
    id: r.id,
    kind: r.kind as PublicDebtRow["kind"],
    group: r.section,
    label: r.label,
    asOf: r.as_of,
    amountB: r.amount_b,
    sharePct: r.share_pct,
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
  };
}

@Controller("public-debt")
export class PublicDebtController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("kind") kind: string | undefined,
    @Query("asOf") asOf: string | undefined,
    @Query("group") group: string | undefined,
  ): Promise<PublicDebtRow[]> {
    const where: string[] = [];
    const params: (string | number | null)[] = [];

    if (kind !== undefined) {
      if (!KINDS.has(kind)) return [];
      params.push(kind);
      where.push(`kind = $${params.length}`);
    }
    if (asOf !== undefined && asOf !== "") {
      params.push(asOf);
      where.push(`as_of = $${params.length}`);
    }
    if (group !== undefined && group !== "") {
      params.push(group);
      where.push(`section = $${params.length}`);
    }

    const rows = await this.db.query<PublicDebtDbRow>(
      `SELECT id, kind, section, label, as_of, amount_b, share_pct,
              source, source_url, source_report_date, last_updated
         FROM public_debt
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY as_of DESC,
                 CASE kind WHEN 'stock' THEN 0 WHEN 'creditor' THEN 1 WHEN 'domestic-holder' THEN 2 ELSE 3 END,
                 section, label, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
