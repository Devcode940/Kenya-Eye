import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService, type SqlParam } from "./database.service";
import {
  HistoricalOfficeholdersQueryDto,
  pageValues,
  queryPage,
  resolveCountyFilter,
} from "./api-query";

interface HistoricalOfficeholderRow {
  id: string;
  full_name: string;
  title: string;
  party: string | null;
  coalition: string;
  level: string;
  jurisdiction: string;
  county_code: number | null;
  term_start: string;
  term_end: string;
  verified: number;
  bio: string | null;
  bio_source: string;
  source_url: string;
  is_former: number;
}

/** Present the dedicated history read model without exposing it as a current
 * representative. Source URLs and former-status metadata are explicit API
 * fields rather than implicit database row conventions. */
function present(row: HistoricalOfficeholderRow) {
  return {
    id: row.id,
    name: row.full_name,
    title: row.title,
    party: row.party ?? "",
    coalition: row.coalition,
    level: row.level,
    jurisdiction: row.jurisdiction,
    countyCode: row.county_code,
    termStart: row.term_start,
    termEnd: row.term_end,
    verified: Boolean(row.verified),
    bio: row.bio,
    bioSource: row.bio_source,
    sourceUrl: row.source_url,
    isFormer: Boolean(row.is_former),
  };
}

@Controller("historical-officeholders")
export class HistoricalOfficeholdersController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(@Query() dto: HistoricalOfficeholdersQueryDto) {
    const countyCode = await resolveCountyFilter(this.db, dto);
    const { limit, offset } = pageValues(dto);
    if (countyCode === null) return { items: [], total: 0, limit, offset };

    const where: string[] = [];
    const params: SqlParam[] = [];
    const q = dto.q?.trim().toLowerCase();
    if (q) {
      const needle = `%${q}%`;
      const clauses: string[] = [];
      for (const column of ["full_name", "title", "party", "jurisdiction"]) {
        params.push(needle);
        clauses.push(`LOWER(COALESCE(${column}, '')) LIKE $${params.length}`);
      }
      where.push(`(${clauses.join(" OR ")})`);
    }
    if (countyCode !== undefined) {
      params.push(countyCode);
      where.push(`county_code = $${params.length}`);
    }
    if (dto.level) {
      params.push(dto.level);
      where.push(`level = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const page = await queryPage<HistoricalOfficeholderRow>(
      this.db,
      `SELECT * FROM historical_officeholders ${whereSql} ORDER BY full_name, id`,
      `SELECT COUNT(*) AS n FROM historical_officeholders ${whereSql}`,
      params,
      limit,
      offset,
    );
    return { ...page, items: page.items.map(present) };
  }
}
