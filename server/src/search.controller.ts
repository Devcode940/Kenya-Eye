import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService, type SqlParam } from "./database.service";
import {
  DEFAULT_PAGE_SIZE,
  SearchQueryDto,
  pageValues,
  queryPage,
  resolveCountyFilter,
} from "./api-query";

@Controller("search")
export class SearchController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async search(@Query() dto: SearchQueryDto) {
    const countyCode = await resolveCountyFilter(this.db, dto);
    const { limit, offset } = pageValues(dto, DEFAULT_PAGE_SIZE);
    const q = dto.q?.trim().toLowerCase() ?? "";
    const like = `%${q}%`;

    const filters = (searchExpression: string, codeExpression: string) => {
      const params: SqlParam[] = [];
      const clauses: string[] = [];
      if (q) {
        params.push(like);
        clauses.push(`LOWER(${searchExpression}) LIKE $${params.length}`);
      }
      if (countyCode !== undefined && countyCode !== null) {
        params.push(countyCode);
        clauses.push(`${codeExpression} = $${params.length}`);
      }
      return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
    };

    if (countyCode === null) {
      return {
        counties: [],
        people: [],
        finance: [],
        pagination: {
          limit,
          offset,
          counties: { total: 0 },
          people: { total: 0 },
          finance: { total: 0 },
        },
      };
    }

    const countyFilters = filters("COALESCE(name, '') || COALESCE(region, '') || COALESCE(county_seat, '')", "code");
    const peopleFilters = filters(
      "COALESCE(full_name, '') || COALESCE(title, '') || COALESCE(party, '') || COALESCE(jurisdiction, '')",
      "county_code",
    );
    const financeFilters = filters("COALESCE(c.name, '')", "f.county_code");

    const counties = await queryPage<Record<string, unknown>>(
      this.db,
      `SELECT * FROM counties ${countyFilters.where} ORDER BY code`,
      `SELECT COUNT(*) AS n FROM counties ${countyFilters.where}`,
      countyFilters.params,
      limit,
      offset,
    );
    const people = await queryPage<Record<string, unknown>>(
      this.db,
      `SELECT * FROM representatives ${peopleFilters.where} ORDER BY full_name, id`,
      `SELECT COUNT(*) AS n FROM representatives ${peopleFilters.where}`,
      peopleFilters.params,
      limit,
      offset,
    );
    const finance = await queryPage<Record<string, unknown>>(
      this.db,
      `SELECT f.*, c.name AS county_name
         FROM finance_snapshots f
         LEFT JOIN counties c ON c.code = f.county_code
         ${financeFilters.where}
        ORDER BY f.fiscal_year, c.name, f.id`,
      `SELECT COUNT(*) AS n
         FROM finance_snapshots f
         LEFT JOIN counties c ON c.code = f.county_code
         ${financeFilters.where}`,
      financeFilters.params,
      limit,
      offset,
    );

    // Keep the original counties/people/finance arrays intact. Pagination
    // metadata is additive, and historical officeholders are deliberately not
    // queried here.
    return {
      counties: counties.items,
      people: people.items,
      finance: finance.items,
      pagination: {
        limit,
        offset,
        counties: { total: counties.total },
        people: { total: people.total },
        finance: { total: finance.total },
      },
    };
  }
}
