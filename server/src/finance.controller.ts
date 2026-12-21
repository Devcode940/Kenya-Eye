import { Controller, Get, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { DatabaseService } from "./database.service";

interface FinanceRow {
  county_name: string | null;
  fiscal_year: string;
  approved_budget_m: number | null;
  overall_absorption_pct: number | null;
  audit_opinion: string | null;
  compliance_score: number | null;
  pending_bills_m: number | null;
  [key: string]: unknown;
}

@Controller("finance")
export class FinanceController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async finance(
    @Query("county") county: string | undefined,
    @Query("fy") fy: string | undefined,
    @Query("format") format: string | undefined,
    @Res() res: Response,
  ) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (county) {
      params.push(`%${county}%`);
      where.push(`c.name LIKE $${params.length}`);
    }
    if (fy) {
      params.push(fy);
      where.push(`f.fiscal_year = $${params.length}`);
    }
    const rows = await this.db.query<FinanceRow>(
      `SELECT f.*, c.name AS county_name
         FROM finance_snapshots f
         LEFT JOIN counties c ON c.code = f.county_code
        ${where.length ? "WHERE " + where.join(" AND ") : ""}
        ORDER BY county_name`,
      params,
    );

    if (format === "csv") {
      const csv = [
        "county,fy,approvedBudget,absorption,audit,compliance,pendingBills",
        ...rows.map((r) =>
          [
            r.county_name ?? "",
            r.fiscal_year,
            r.approved_budget_m,
            r.overall_absorption_pct,
            r.audit_opinion,
            r.compliance_score,
            r.pending_bills_m,
          ].join(","),
        ),
      ].join("\n");
      res.setHeader("content-type", "text/csv; charset=utf-8").send(csv);
      return;
    }

    res.json({
      national: await this.db.query("SELECT * FROM national_finance ORDER BY fiscal_year"),
      devolution: await this.db.query("SELECT * FROM devolution_history ORDER BY fiscal_year"),
      counties: rows,
    });
  }
}
