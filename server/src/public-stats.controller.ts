// Public, non-PII counts for the dashboard's stats pages — so the public UI
// never needs admin credentials. Admin-only detail lists live behind AdminAuthGuard.
import { Controller, Get } from "@nestjs/common";
import { DatabaseService } from "./database.service";

@Controller("public-stats")
export class PublicStatsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async stats() {
    const count = async (sql: string) =>
      Number((await this.db.queryOne<{ n: number | string }>(sql))?.n ?? 0);
    return {
      counties: await count("SELECT COUNT(*) AS n FROM counties"),
      // Current representatives only; historical officeholders are deliberately
      // stored in a separate read model and must not inflate this public count.
      representatives: await count("SELECT COUNT(*) AS n FROM representatives"),
      feedback: await count("SELECT COUNT(*) AS n FROM feedback"),
      whistleblower: await count("SELECT COUNT(*) AS n FROM whistleblower_envelopes"),
      alerts: await count("SELECT COUNT(*) AS n FROM finance_alerts"),
      generatedAt: new Date().toISOString(),
    };
  }
}
