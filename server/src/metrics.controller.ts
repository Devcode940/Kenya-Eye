import { Controller, Get, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { metricsHandler } from "./observability";

/**
 * Prometheus scrape endpoint → GET /api/metrics.
 * Development may scrape without a token. Production fails closed unless
 * KYG_METRICS_TOKEN is configured; comparisons are constant-time. Probes are
 * excluded from the access log and HTTP counters inside the middleware.
 */
@Controller("metrics")
export class MetricsController {
  @Get()
  scrape(@Req() req: Request, @Res() res: Response): void {
    metricsHandler(req, res);
  }
}
