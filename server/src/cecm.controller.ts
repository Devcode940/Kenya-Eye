import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Sourced CECM roster: County Executive Committee Members as published by
 * official county government listings. Ingested at build time by
 * ingestion/cecm/fetch_cecm.mjs (with exact-substring assertions against the
 * verbatim extracts in ingestion/cecm/sources) into
 * kenya-county-data/data/cecm/cecm.json — the source of truth — and seeded
 * into the cecm_records table. This controller is a thin read model:
 *
 *   GET /api/v1/cecm
 *   GET /api/v1/cecm?county=Kisumu
 *   GET /api/v1/cecm?q=finance
 *   GET /api/v1/cecm?county=Nakuru&q=health
 *
 * Filters combine with AND; an unmatched county yields [] (same no-match
 * behaviour as ?entity= on /api/v1/tender-anomalies). appointmentDate is null
 * unless the cited source states an appointment or last-reassignment date.
 */
export interface CecmRow {
  id: string;
  county: string;
  name: string;
  portfolio: string;
  appointmentDate: string | null;
  source: string;
  sourceUrl: string;
  lastUpdated: string;
}

interface CecmDbRow {
  id: string;
  county: string;
  name: string;
  portfolio: string;
  appointment_date: string | null;
  source: string;
  source_url: string;
  last_updated: string;
}

function mapRow(r: CecmDbRow): CecmRow {
  return {
    id: r.id,
    county: r.county,
    name: r.name,
    portfolio: r.portfolio,
    appointmentDate: r.appointment_date,
    source: r.source,
    sourceUrl: r.source_url,
    lastUpdated: r.last_updated,
  };
}

@Controller("cecm")
export class CecmController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("county") county: string | undefined,
    @Query("q") q: string | undefined,
  ): Promise<CecmRow[]> {
    const where: string[] = [];
    const params: (string | number | null)[] = [];

    if (county !== undefined && county !== "") {
      params.push(county);
      where.push(`county = $${params.length}`);
    }
    if (q !== undefined && q !== "") {
      // One distinct parameter per predicate: the sqlite driver rewrites each
      // $n into its own placeholder, so a repeated $n would leave the second
      // and third predicates unbound.
      const needle = `%${q.toLowerCase()}%`;
      params.push(needle);
      const byName = `$${params.length}`;
      params.push(needle);
      const byPortfolio = `$${params.length}`;
      params.push(needle);
      const byCounty = `$${params.length}`;
      where.push(`(LOWER(name) LIKE ${byName} OR LOWER(portfolio) LIKE ${byPortfolio} OR LOWER(county) LIKE ${byCounty})`);
    }

    const rows = await this.db.query<CecmDbRow>(
      `SELECT id, county, name, portfolio, appointment_date, source, source_url, last_updated
         FROM cecm_records
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY county, name, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
