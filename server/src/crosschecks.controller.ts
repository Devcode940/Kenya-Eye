import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Verified-data layer — cross-checks: pairwise comparisons of one figure as
 * published by two sources. `confirming` (gap ≤ 1.0%), `discrepancy`
 * (gap > 1.0%), `different-basis` (not comparable — gapPct null, basisNote
 * explains). Both sides carry value/unit/source/sourceUrl/reportDate/tier —
 * primary Kenyan vs secondary international (World Bank / IMF) — and no side
 * is silently preferred.
 *
 * Ingested at build time by ingestion/verification/fetch_crosschecks.mjs into
 * kenya-county-data/data/crosschecks/crosschecks.json (source of truth) and
 * seeded into the crosschecks table — thin read model:
 *
 *   GET /api/crosschecks
 *   GET /api/crosschecks?status=confirming|discrepancy|different-basis
 *   GET /api/crosschecks?topic=External%20debt
 *   GET /api/crosschecks?tier=primary|secondary   (matches either side)
 *
 * Filters combine with AND; an unknown status/tier value yields [].
 */
const STATUSES = new Set(["confirming", "discrepancy", "different-basis"]);
const TIERS = new Set(["primary", "secondary"]);

export interface CrossCheckSide {
  value: number;
  unit: string;
  source: string;
  sourceUrl: string;
  reportDate: string;
  tier: "primary" | "secondary";
}

export interface CrossCheckRow {
  id: string;
  topic: string;
  figure: string;
  status: "confirming" | "discrepancy" | "different-basis";
  basisNote: string;
  sideA: CrossCheckSide;
  sideB: CrossCheckSide;
  gapPct: number | null;
  lastUpdated: string;
}

interface CrossCheckDbRow {
  id: string;
  topic: string;
  figure: string;
  status: string;
  basis_note: string;
  unit_a: string;
  value_a: number;
  source_a: string;
  source_url_a: string;
  report_date_a: string;
  tier_a: string;
  unit_b: string;
  value_b: number;
  source_b: string;
  source_url_b: string;
  report_date_b: string;
  tier_b: string;
  gap_pct: number | null;
  last_updated: string;
}

function mapRow(r: CrossCheckDbRow): CrossCheckRow {
  return {
    id: r.id,
    topic: r.topic,
    figure: r.figure,
    status: r.status as CrossCheckRow["status"],
    basisNote: r.basis_note,
    sideA: {
      value: r.value_a,
      unit: r.unit_a,
      source: r.source_a,
      sourceUrl: r.source_url_a,
      reportDate: r.report_date_a,
      tier: r.tier_a as CrossCheckSide["tier"],
    },
    sideB: {
      value: r.value_b,
      unit: r.unit_b,
      source: r.source_b,
      sourceUrl: r.source_url_b,
      reportDate: r.report_date_b,
      tier: r.tier_b as CrossCheckSide["tier"],
    },
    gapPct: r.gap_pct,
    lastUpdated: r.last_updated,
  };
}

@Controller("crosschecks")
export class CrossChecksController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("status") status: string | undefined,
    @Query("topic") topic: string | undefined,
    @Query("tier") tier: string | undefined,
  ): Promise<CrossCheckRow[]> {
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
    if (tier !== undefined && tier !== "") {
      if (!TIERS.has(tier)) return [];
      params.push(tier);
      where.push(`(tier_a = $${params.length} OR tier_b = $${params.length})`);
    }

    const rows = await this.db.query<CrossCheckDbRow>(
      `SELECT id, topic, figure, status, basis_note,
              unit_a, value_a, source_a, source_url_a, report_date_a, tier_a,
              unit_b, value_b, source_b, source_url_b, report_date_b, tier_b,
              gap_pct, last_updated
         FROM crosschecks
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY CASE status WHEN 'discrepancy' THEN 0 WHEN 'different-basis' THEN 1 ELSE 2 END,
                 id`,
      params,
    );
    return rows.map(mapRow);
  }
}
