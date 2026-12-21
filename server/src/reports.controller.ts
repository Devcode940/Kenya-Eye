import { Controller, Get } from "@nestjs/common";
import { DatabaseService } from "./database.service";

// Curated portal index for every FY since devolution. Links point at the official
// OAG / CoB report pages.
const REPORTS_BY_FY = [
  { fy: "2013/14", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports", note: "First year of devolution. OAG county audit fiduciary risks report tabled in Parliament 14 Nov 2018." },
  { fy: "2014/15", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2015/16", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2016/17", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2017/18", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2018/19", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2019/20", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2020/21", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports" },
  { fy: "2021/22", oag: "https://www.oagkenya.go.ke/2021-2022-county-government-audit-reports/", cob: "https://cob.go.ke/reports" },
  { fy: "2022/23", oag: "https://www.oagkenya.go.ke/2022-2023-county-government-audit-reports/", cob: "https://cob.go.ke/reports" },
  { fy: "2023/24", oag: "https://www.oagkenya.go.ke/2023-2024-county-government-audit-reports/", cob: "https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports" },
  { fy: "2024/25", oag: "https://www.oagkenya.go.ke/", cob: "https://cob.go.ke/reports/consolidated-county-budget-implementation-review-reports" },
];

@Controller()
export class ReportsController {
  constructor(private readonly db: DatabaseService) {}

  @Get("devolution")
  devolution() {
    return this.db.query("SELECT * FROM devolution_history ORDER BY fiscal_year");
  }

  @Get("reports")
  async reports() {
    return {
      reports: REPORTS_BY_FY,
      devolution: await this.db.query("SELECT * FROM devolution_history ORDER BY fiscal_year"),
    };
  }
}
