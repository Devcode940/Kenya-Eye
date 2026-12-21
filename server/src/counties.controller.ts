import { Controller, Get, NotFoundException, Param, ParseIntPipe } from "@nestjs/common";
import { DatabaseService } from "./database.service";

const DOMAIN_TABLE = /^[a-z_]+$/;

@Controller("counties")
export class CountiesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  list() {
    return this.db.query("SELECT * FROM counties ORDER BY code");
  }

  @Get(":code")
  async get(@Param("code", ParseIntPipe) code: number) {
    const county = await this.db.queryOne("SELECT * FROM counties WHERE code = $1", [code]);
    if (!county) throw new NotFoundException("county not found");
    return {
      ...county,
      representatives: await this.db.query(
        "SELECT * FROM representatives WHERE county_code = $1 ORDER BY title, full_name",
        [code],
      ),
    };
  }

  @Get(":code/:domain")
  async domain(@Param("code", ParseIntPipe) code: number, @Param("domain") domain: string) {
    if (!DOMAIN_TABLE.test(domain)) throw new NotFoundException("unknown domain");
    const table = `domain_${domain}`;
    const exists =
      this.db.dialect === "sqlite"
        ? await this.db.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = $1", [table])
        : await this.db.queryOne("SELECT table_name AS name FROM information_schema.tables WHERE table_name = $1", [table]);
    if (!exists) throw new NotFoundException("unknown domain");
    return {
      county_code: code,
      domain,
      row: (await this.db.queryOne(`SELECT * FROM ${table} WHERE county_code = $1`, [code])) ?? null,
    };
  }
}
