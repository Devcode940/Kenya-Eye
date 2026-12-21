import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

@Controller("search")
export class SearchController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async search(@Query("q") q = "") {
    const like = `%${q.trim().toLowerCase()}%`;
    return {
      counties: await this.db.query(
        "SELECT * FROM counties WHERE lower(name || region || county_seat) LIKE $1 ORDER BY code",
        [like],
      ),
      people: await this.db.query(
        "SELECT * FROM representatives WHERE lower(full_name || title || party || jurisdiction) LIKE $1 ORDER BY full_name LIMIT 50",
        [like],
      ),
      finance: await this.db.query(
        `SELECT f.*, c.name AS county_name
           FROM finance_snapshots f
           LEFT JOIN counties c ON c.code = f.county_code
          WHERE lower(c.name) LIKE $1`,
        [like],
      ),
    };
  }
}
