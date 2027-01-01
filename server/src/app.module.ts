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
import { XPostsController } from "./x-posts.controller";
import { HistoricalOfficeholdersController } from "./historical-officeholders.controller";
import { SearchController } from "./search.controller";
import { FeedbackController } from "./feedback.controller";
import { WhistleblowerController } from "./whistleblower.controller";
import { AlertsController } from "./alerts.controller";
import { PublicStatsController } from "./public-stats.controller";
import { AuthController } from "./auth/auth.controller";
import { MetricsController } from "./metrics.controller";
import { HansardController } from "./hansard.controller";
import { CbkController } from "./cbk.controller";
import { GovDashController } from "./govdash.controller";
import { BudgetAbsorptionController } from "./budget-absorption.controller";
import { TenderAnomaliesController } from "./tender-anomalies.controller";
import { CecmController } from "./cecm.controller";
import { CitizenVoiceController } from "./citizen-voice.controller";
import { ReviewsController } from "./reviews.controller";
import { SourcesController } from "./sources.controller";
import { PublicDebtController } from "./public-debt.controller";
import { DebtSourceSeriesController } from "./debt-source-series.controller";
import { RatingsController } from "./ratings.controller";
import { AuditOpinionsController } from "./audit-opinions.controller";
import { PendingBillsController } from "./pending-bills.controller";
import { AuditFindingsController } from "./audit-findings.controller";
import { VerifiedSourcesController } from "./verified-sources.controller";
import { CrossChecksController } from "./crosschecks.controller";
import { GazetteNoticesController } from "./gazette.controller";
import { AssistantController } from "./assistant.controller";
import { SupporterController } from "./supporter/supporter.controller";
import { DarajaGateway } from "./supporter/daraja.gateway";
import { PaystackGateway } from "./supporter/paystack.gateway";
import { SupporterService } from "./supporter/supporter.service";
import { SupporterAuthGuard, SupporterOnlyGuard } from "./supporter/supporter-auth.guard";
import { SupporterAiGuard } from "./supporter/supporter-ai.guard";
import { SupporterMediaInterceptor } from "./supporter/supporter-media.interceptor";

@Module({
  imports: [
    JwtModule.register({ signOptions: { expiresIn: "12h" } }),
    // Generous global ceiling; sensitive routes tighten it via @Throttle.
    // app-factory configures Express trust proxy hops from KYG_TRUST_PROXY_HOPS.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
  ],
  controllers: [
    HealthController,
    CountiesController,
    FinanceController,
    ReportsController,
    RepresentativesController,
    XPostsController,
    HistoricalOfficeholdersController,
    SearchController,
    FeedbackController,
    WhistleblowerController,
    AlertsController,
    PublicStatsController,
    AuthController,
    MetricsController,
    HansardController,
    CbkController,
    GovDashController,
    BudgetAbsorptionController,
    TenderAnomaliesController,
    CecmController,
    CitizenVoiceController,
    ReviewsController,
    SourcesController,
    PublicDebtController,
    DebtSourceSeriesController,
    RatingsController,
    AuditOpinionsController,
    PendingBillsController,
    AuditFindingsController,
    VerifiedSourcesController,
    CrossChecksController,
    GazetteNoticesController,
    AssistantController,
    SupporterController,
  ],
  providers: [
    DatabaseService,
    DarajaGateway,
    PaystackGateway,
    SupporterService,
    SupporterAuthGuard,
    SupporterOnlyGuard,
    SupporterAiGuard,
    SupporterMediaInterceptor,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  /** Trace context + JSON access log + Prometheus HTTP metrics on every request. */
  configure(consumer: MiddlewareConsumer): void {
    initMetrics();
    consumer.apply(traceContextMiddleware, accessLogMetricsMiddleware).forRoutes("*");
  }
}
