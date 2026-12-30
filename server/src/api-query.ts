import { BadRequestException } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import type { DatabaseService, SqlParam } from "./database.service";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 500;
export const MAX_OFFSET = 100_000;
export const MAX_SEARCH_LENGTH = 200;

/** County filters accepted by the public read endpoints. `county` also accepts
 * a county name for consistency with the other public APIs. */
export class ReadQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(47)
  countyCode?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  county?: string;
}

/** Shared, bounded pagination parameters for public read endpoints. */
export class PaginationQueryDto extends ReadQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_OFFSET)
  offset?: number;
}

export class SearchQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_SEARCH_LENGTH)
  q?: string;
}

export class RepresentativesQueryDto extends SearchQueryDto {
  @IsOptional()
  @IsIn(["", "all", "senators", "mps", "mcas", "governors", "women-reps"])
  type?: string;
}

export class HistoricalOfficeholdersQueryDto extends SearchQueryDto {
  @IsOptional()
  @IsIn(["National", "County", "Constituency", "Ward"])
  level?: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export function pageValues(dto: PaginationQueryDto, defaultLimit = DEFAULT_PAGE_SIZE) {
  return { limit: dto.limit ?? defaultLimit, offset: dto.offset ?? 0 };
}

/** Resolve a county code/name once, returning null for an unknown county. */
export async function resolveCountyFilter(
  db: DatabaseService,
  dto: ReadQueryDto,
): Promise<number | null | undefined> {
  if (dto.countyCode !== undefined) return dto.countyCode;
  const raw = dto.county?.trim();
  if (!raw) return undefined;
  if (/^\d+$/.test(raw)) {
    const code = Number(raw);
    if (code < 1 || code > 47) {
      throw new BadRequestException("county code must be between 1 and 47");
    }
    return code;
  }
  const row = await db.queryOne<{ code: number }>(
    "SELECT code FROM counties WHERE lower(name) = lower($1)",
    [raw],
  );
  return row?.code ?? null;
}

/** Run a count and a bounded SELECT with the same filters and parameters. */
export async function queryPage<T>(
  db: DatabaseService,
  selectSql: string,
  countSql: string,
  params: SqlParam[],
  limit: number,
  offset: number,
): Promise<Page<T>> {
  const totalRow = await db.queryOne<{ n: number | string }>(countSql, params);
  const rows = await db.query<T>(
    `${selectSql} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );
  return {
    items: rows,
    total: Number(totalRow?.n ?? 0),
    limit,
    offset,
  };
}

export function setPaginationHeaders(
  res: { setHeader(name: string, value: string | number): unknown },
  total: number,
  limit: number,
  offset: number,
): void {
  res.setHeader("X-Total-Count", total);
  res.setHeader("X-Limit", limit);
  res.setHeader("X-Offset", offset);
}
