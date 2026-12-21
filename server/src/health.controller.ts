import { Controller, Get } from "@nestjs/common";
import { DatabaseService } from "./database.service";

@Controller("health")
export class HealthController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async health() {
    const row = await this.db.queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM counties");
    return {
      ok: true,
      db: this.db.description,
      dialect: this.db.dialect,
      time: new Date().toISOString(),
      counties: row?.n ?? 0,
    };
  }
}
