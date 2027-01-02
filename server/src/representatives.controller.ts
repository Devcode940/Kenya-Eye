import { Controller, Get, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { DatabaseService, type SqlParam } from "./database.service";
import {
  MAX_PAGE_SIZE,
  RepresentativesQueryDto,
  pageValues,
  queryPage,
  resolveCountyFilter,
  setPaginationHeaders,
} from "./api-query";

@Controller("representatives")
export class RepresentativesController {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Current representatives only. Historical officeholders live in their own
   * table and are never joined into this read model.
   *
   * The array response is retained for existing clients. `limit`/`offset`
   * bound the rows, and X-Total-Count/X-Limit/X-Offset expose the page metadata.
   */
  @Get()
  async list(@Query() dto: RepresentativesQueryDto, @Res({ passthrough: true }) res: Response) {
    const countyCode = await resolveCountyFilter(this.db, dto);
    const { limit, offset } = pageValues(dto, MAX_PAGE_SIZE);
    if (countyCode === null) {
      setPaginationHeaders(res, 0, limit, offset);
      return [];
    }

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
    if (dto.type === "senators") where.push("title LIKE 'Senator%'");
    if (dto.type === "mps") where.push("title LIKE 'MP%'");
    if (dto.type === "mcas") where.push("(title LIKE 'MCA%' OR title LIKE '%Member of County Assembly%')");
    if (dto.type === "governors") where.push("title LIKE 'Governor%'");
    if (dto.type === "women-reps") where.push("title LIKE 'Woman%'");

    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const page = await queryPage<Record<string, unknown>>(
      this.db,
      `SELECT * FROM representatives ${whereSql} ORDER BY full_name, id`,
      `SELECT COUNT(*) AS n FROM representatives ${whereSql}`,
      params,
      limit,
      offset,
    );
    setPaginationHeaders(res, page.total, limit, offset);
    return page.items.map((row) => ({
      ...row,
      term_start: row.term_start === "N/A" ? null : row.term_start,
      term_end: row.term_end === "N/A" ? null : row.term_end,
    }));
  }
}
