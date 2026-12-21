// Public, non-PII counts for the dashboard's stats pages — so the public UI
// never needs admin credentials. Admin-only detail lists live behind AdminAuthGuard.
import { Controller, Get } from "@nestjs/common";
import { DatabaseService } from "./database.service";

@Controller("public-stats")
export class PublicStatsController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async stats() {
    const count = async (sql: string) => (await this.db.queryOne<{ n: number }>(sql))?.n ?? 0;
    return {
      counties: await count("SELECT COUNT(*) AS n FROM counties"),
      representatives: await count("SELECT COUNT(*) AS n FROM representatives"),
      feedback: await count("SELECT COUNT(*) AS n FROM feedback"),
      whistleblower: await count("SELECT COUNT(*) AS n FROM whistleblower_envelopes"),
      alerts: await count("SELECT COUNT(*) AS n FROM finance_alerts"),
      generatedAt: new Date().toISOString(),
    };
  }
}
