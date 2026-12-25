import { Module, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { DatabaseService } from "./database.service";
import { accessLogMetricsMiddleware, initMetrics, traceContextMiddleware } from "./observability";
import { HealthController } from "./health.controller";
import { CountiesController } from "./counties.controller";
import { FinanceController } from "./finance.controller";
import { ReportsController } from "./reports.controller";
import { RepresentativesController } from "./representatives.controller";
import { SearchController } from "./search.controller";
import { FeedbackController } from "./feedback.controller";
import { WhistleblowerController } from "./whistleblower.controller";
import { AlertsController } from "./alerts.controller";
import { PublicStatsController } from "./public-stats.controller";
import { AuthController } from "./auth/auth.controller";
import { MetricsController } from "./metrics.controller";
import { HansardController } from "./hansard.controller";
import { BudgetAbsorptionController } from "./budget-absorption.controller";
import { TenderAnomaliesController } from "./tender-anomalies.controller";
import { CecmController } from "./cecm.controller";
import { CitizenVoiceController } from "./citizen-voice.controller";
import { SourcesController } from "./sources.controller";
import { PublicDebtController } from "./public-debt.controller";
import { RatingsController } from "./ratings.controller";
import { AuditOpinionsController } from "./audit-opinions.controller";
import { PendingBillsController } from "./pending-bills.controller";
import { AuditFindingsController } from "./audit-findings.controller";
import { VerifiedSourcesController } from "./verified-sources.controller";
import { CrossChecksController } from "./crosschecks.controller";
import { GazetteNoticesController } from "./gazette.controller";
import { AssistantController } from "./assistant.controller";

@Module({
  imports: [
    JwtModule.register({ signOptions: { expiresIn: "12h" } }),
    // Generous global ceiling; sensitive write/auth routes tighten it via @Throttle.
    // Note: req.ip is 127.0.0.1 behind the Vite dev proxy — use a real reverse proxy (or
    // app.set('trust proxy', 1)) in production for accurate per-client buckets.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
  ],
  controllers: [
    HealthController,
    CountiesController,
    FinanceController,
    ReportsController,
    RepresentativesController,
    SearchController,
    FeedbackController,
    WhistleblowerController,
    AlertsController,
    PublicStatsController,
    AuthController,
    MetricsController,
    HansardController,
    BudgetAbsorptionController,
    TenderAnomaliesController,
    CecmController,
    CitizenVoiceController,
    SourcesController,
    PublicDebtController,
    RatingsController,
    AuditOpinionsController,
    PendingBillsController,
    AuditFindingsController,
    VerifiedSourcesController,
    CrossChecksController,
    GazetteNoticesController,
    AssistantController,
  ],
  providers: [DatabaseService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  /** Trace context + JSON access log + Prometheus HTTP metrics on every request. */
  configure(consumer: MiddlewareConsumer): void {
    initMetrics();
    consumer.apply(traceContextMiddleware, accessLogMetricsMiddleware).forRoutes("*");
  }
}
