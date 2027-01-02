import { Controller, Get, NotFoundException, Param, ParseIntPipe, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { DatabaseService, type SqlParam } from "./database.service";
import {
  MAX_PAGE_SIZE,
  PaginationQueryDto,
  pageValues,
  queryPage,
  resolveCountyFilter,
  setPaginationHeaders,
} from "./api-query";

const COUNTY_DOMAINS = new Set(["health", "education", "agriculture", "infrastructure", "projects", "procurement", "environment", "demographics", "finance", "governance", "elections"]);

function parseJsonArray(value: unknown): unknown[] {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

@Controller("counties")
export class CountiesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(@Query() dto: PaginationQueryDto, @Res({ passthrough: true }) res: Response) {
    const countyCode = await resolveCountyFilter(this.db, dto);
    const { limit, offset } = pageValues(dto, MAX_PAGE_SIZE);
    if (countyCode === null) {
      setPaginationHeaders(res, 0, limit, offset);
      return [];
    }
    const params: SqlParam[] = [];
    const where = countyCode === undefined ? "" : "WHERE code = $1";
    if (countyCode !== undefined) params.push(countyCode);
    const page = await queryPage<Record<string, unknown>>(
      this.db,
      `SELECT * FROM counties ${where} ORDER BY code`,
      `SELECT COUNT(*) AS n FROM counties ${where}`,
      params,
      limit,
      offset,
    );
    setPaginationHeaders(res, page.total, limit, offset);
    return page.items;
  }

  @Get(":code")
  async get(
    @Param("code", ParseIntPipe) code: number,
    @Query() dto: PaginationQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (code < 1 || code > 47) throw new NotFoundException("county not found");
    const county = await this.db.queryOne("SELECT * FROM counties WHERE code = $1", [code]);
    if (!county) throw new NotFoundException("county not found");
    const { limit, offset } = pageValues(dto, MAX_PAGE_SIZE);
    const page = await queryPage<Record<string, unknown>>(
      this.db,
      "SELECT * FROM representatives WHERE county_code = $1 ORDER BY title, full_name, id",
      "SELECT COUNT(*) AS n FROM representatives WHERE county_code = $1",
      [code],
      limit,
      offset,
    );
    setPaginationHeaders(res, page.total, limit, offset);
    return { ...county, representatives: page.items };
  }

  @Get(":code/:domain")
  async domain(@Param("code", ParseIntPipe) code: number, @Param("domain") domain: string) {
    if (code < 1 || code > 47) throw new NotFoundException("county not found");
    if (!COUNTY_DOMAINS.has(domain)) throw new NotFoundException("unknown domain");
    const table = `domain_${domain}`;
    const exists =
      this.db.dialect === "sqlite"
        ? await this.db.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = $1", [table])
        : await this.db.queryOne("SELECT table_name AS name FROM information_schema.tables WHERE table_name = $1", [table]);
    if (!exists) throw new NotFoundException("unknown domain");
    const raw = (await this.db.queryOne<Record<string, unknown>>(`SELECT * FROM ${table} WHERE county_code = $1`, [code])) ?? null;
    if (!raw) throw new NotFoundException("domain data not available for this county");
    if (raw && ["demographics", "finance", "governance", "elections"].includes(domain)) {
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(String(raw.payload_json ?? "null")) as Record<string, unknown>;
      } catch {
        throw new NotFoundException("domain payload is invalid");
      }
      return {
        county_code: code,
        domain,
        row: payload,
        source: raw.source ?? null,
        source_url: raw.source_url ?? null,
        updated_at: raw.updated_at ?? null,
      };
    }
    if (raw && "partial_fields_json" in raw) {
      const partialFields = parseJsonArray(raw.partial_fields_json);
      let note: unknown = raw.note ?? null;
      try {
        note = JSON.parse(String(raw.note ?? "null"));
      } catch {
        // Preserve legacy plain-text notes as-is.
      }
      return {
        county_code: code,
        domain,
        row: { ...raw, partial_fields: partialFields, note, source_url: raw.source_url ?? null },
      };
    }
    return { county_code: code, domain, row: raw };
  }
}
