import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Verified-data layer — Kenya Gazette appointment notices asserted verbatim
 * from Kenya Law official gazette PDFs. Only notices whose full text was
 * retrieved are ingested; each record keeps its instrument, notice number
 * (null when not stated in the source) and full provenance.
 *
 * Ingested at build time by ingestion/verification/fetch_gazette.mjs into
 * kenya-county-data/data/gazette/gazette.json (source of truth) and seeded
 * into the gazette_notices table — thin read model:
 *
 *   GET /api/gazette-notices
 *   GET /api/gazette-notices?from=2025-01-01
 *   GET /api/gazette-notices?to=2026-12-31
 *   GET /api/gazette-notices?q=Maina        (appointee / position / instrument)
 *
 * Filters combine with AND; a bad date filter yields [].
 */
export interface GazetteNoticeRow {
  id: string;
  appointee: string;
  position: string;
  instrument: string;
  noticeNumber: string | null;
  appointmentDate: string | null;
  gazetteDate: string;
  term: string | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

interface GazetteNoticeDbRow {
  id: string;
  appointee: string;
  position: string;
  instrument: string;
  notice_number: string | null;
  appointment_date: string | null;
  gazette_date: string;
  term: string | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function mapRow(r: GazetteNoticeDbRow): GazetteNoticeRow {
  return {
    id: r.id,
    appointee: r.appointee,
    position: r.position,
    instrument: r.instrument,
    noticeNumber: r.notice_number,
    appointmentDate: r.appointment_date,
    gazetteDate: r.gazette_date,
    term: r.term,
    source: r.source,
    sourceUrl: r.source_url,
    sourceReportDate: r.source_report_date,
    lastUpdated: r.last_updated,
  };
}

@Controller("gazette-notices")
export class GazetteNoticesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("from") from: string | undefined,
    @Query("to") to: string | undefined,
    @Query("q") q: string | undefined,
  ): Promise<GazetteNoticeRow[]> {
    const where: string[] = [];
    const params: string[] = [];

    if (from !== undefined && from !== "") {
      if (!DATE_RE.test(from)) return [];
      params.push(from);
      where.push(`gazette_date >= $${params.length}`);
    }
    if (to !== undefined && to !== "") {
      if (!DATE_RE.test(to)) return [];
      params.push(to);
      where.push(`gazette_date <= $${params.length}`);
    }
    if (q !== undefined && q !== "") {
      params.push(`%${q}%`);
      where.push(`(appointee LIKE $${params.length} OR position LIKE $${params.length} OR instrument LIKE $${params.length})`);
    }

    const rows = await this.db.query<GazetteNoticeDbRow>(
      `SELECT id, appointee, position, instrument, notice_number, appointment_date,
              gazette_date, term, source, source_url, source_report_date, last_updated
         FROM gazette_notices
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY gazette_date DESC, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
