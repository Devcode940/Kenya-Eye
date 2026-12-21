import { Controller, Get, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { metricsHandler } from "./observability";

/**
 * Prometheus scrape endpoint → GET /api/metrics.
 * Public by default (scrape from the private network); set KYG_METRICS_TOKEN
 * to require `Authorization: Bearer <token>`. Probes are excluded from the
 * access log and HTTP counters inside the middleware.
 */
@Controller("metrics")
export class MetricsController {
  @Get()
  scrape(@Req() req: Request, @Res() res: Response): void {
    metricsHandler(req, res);
  }
}
