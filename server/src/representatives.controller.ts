import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

@Controller("representatives")
export class RepresentativesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  list(@Query("q") q?: string, @Query("type") type?: string) {
    const where: string[] = [];
    const params: string[] = [];
    if (q) {
      const like = `%${q}%`;
      params.push(like, like, like, like);
      where.push(`(full_name LIKE $1 OR title LIKE $2 OR party LIKE $3 OR jurisdiction LIKE $4)`);
    }
    if (type === "senators") where.push("title LIKE 'Senator%'");
    if (type === "mps") where.push("title LIKE 'MP%'");
    if (type === "mcas") where.push("(title LIKE 'MCA%' OR title LIKE '%Member of County Assembly%')");
    if (type === "governors") where.push("title LIKE 'Governor%'");
    if (type === "women-reps") where.push("title LIKE 'Woman%'");
    return this.db.query(
      `SELECT * FROM representatives
        ${where.length ? "WHERE " + where.join(" AND ") : ""}
        ORDER BY full_name
        LIMIT 500`,
      params,
    );
  }
}
