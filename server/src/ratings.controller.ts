import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from "class-validator";
import { createHmac, randomUUID } from "node:crypto";
import { DatabaseService } from "./database.service";
import { AdminAuthGuard } from "./auth/admin-auth.guard";
import { CitizenAuthGuard, type CitizenRequest } from "./auth/citizen-auth.guard";
import { SupporterAuthGuard, SupporterOnlyGuard, type SupporterRequest } from "./supporter/supporter-auth.guard";

export const RATING_DIMENSIONS = [
  "budgetTransparency",
  "projectDelivery",
  "serviceDelivery",
  "responsiveness",
] as const;
type RatingDimension = (typeof RATING_DIMENSIONS)[number];
type RatingScope = "national" | "county";
type RatingStatus = "pending" | "published" | "rejected";

const SCORE_COLUMNS: Record<RatingDimension, string> = {
  budgetTransparency: "budget_transparency",
  projectDelivery: "project_delivery",
  serviceDelivery: "service_delivery",
  responsiveness: "responsiveness",
};

function currentPeriod(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-Q${Math.floor(now.getUTCMonth() / 3) + 1}`;
}

function targetKey(scope: RatingScope, countyCode: number | null): string {
  return scope === "national" ? "national" : `county:${countyCode}`;
}

function ratingSecret(): string {
  const secret = process.env.KYG_RATING_HASH_SECRET?.trim();
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new ServiceUnavailableException("Ratings are not configured: KYG_RATING_HASH_SECRET must contain at least 32 bytes.");
  }
  return secret;
}

export class CreateRatingDto {
  @IsIn(["national", "county"])
  scope!: RatingScope;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(47)
  countyCode?: number;

  @IsString()
  @Matches(/^\d{4}-Q[1-4]$/)
  period!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  budgetTransparency!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  projectDelivery!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  serviceDelivery!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  responsiveness!: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  review?: string;
}

export class ModerateRatingDto {
  @IsIn(["published", "rejected"])
  status!: "published" | "rejected";

  @IsOptional()
  @IsString()
  @MaxLength(500)
  moderationNote?: string;
}

interface RatingRow {
  id: string;
  scope: RatingScope;
  county_code: number | null;
  period: string;
  budget_transparency: number;
  project_delivery: number;
  service_delivery: number;
  responsiveness: number;
  review: string | null;
  moderation_status: RatingStatus;
  created_at: string;
  moderated_at?: string | null;
  moderation_note?: string | null;
}

function presentRating(row: RatingRow) {
  return {
    id: row.id,
    scope: row.scope,
    countyCode: row.county_code,
    period: row.period,
    scores: {
      budgetTransparency: Number(row.budget_transparency),
      projectDelivery: Number(row.project_delivery),
      serviceDelivery: Number(row.service_delivery),
      responsiveness: Number(row.responsiveness),
    },
    review: row.review,
    status: row.moderation_status,
    createdAt: row.created_at,
    ...(row.moderated_at ? { moderatedAt: row.moderated_at } : {}),
    ...(row.moderation_note ? { moderationNote: row.moderation_note } : {}),
  };
}

@Controller("ratings")
export class RatingsController {
  constructor(private readonly db: DatabaseService) {}

  @Post()
  @HttpCode(201)
  @UseGuards(CitizenAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async create(@Body() dto: CreateRatingDto, @Req() req: CitizenRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    const citizenId = req.citizen.id;
    let countyCode: number | null = null;
    if (dto.scope === "county") {
      if (dto.countyCode == null) throw new BadRequestException("countyCode is required for county ratings");
      countyCode = await this.db.resolveCountyCode(dto.countyCode, null);
      if (countyCode == null) throw new BadRequestException("unknown countyCode");
    } else if (dto.countyCode != null) {
      throw new BadRequestException("countyCode must be omitted for national ratings");
    }

    const key = targetKey(dto.scope, countyCode);
    const reviewerHash = createHmac("sha256", ratingSecret()).update(req.citizen.id, "utf8").digest("hex");
    const existing = await this.db.queryOne<{ id: string }>(
      "SELECT id FROM rating_submissions WHERE target_key = $1 AND reviewer_hash = $2 AND period = $3",
      [key, reviewerHash, dto.period],
    );
    if (existing) throw new ConflictException("a rating has already been submitted for this target and period");

    const id = randomUUID();
    const now = new Date().toISOString();
    try {
      await this.db.execute(
        `INSERT INTO rating_submissions
          (id, target_key, scope, county_code, period, budget_transparency, project_delivery,
           service_delivery, responsiveness, review, reviewer_hash, citizen_id, moderation_status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',$13)`,
        [
          id, key, dto.scope, countyCode, dto.period, dto.budgetTransparency, dto.projectDelivery,
          dto.serviceDelivery, dto.responsiveness, dto.review?.trim() || null, reviewerHash, citizenId, now,
        ],
      );
    } catch (error) {
      // The unique index is the race-safe authority when two requests arrive
      // simultaneously for the same verified user/target/period.
      const duplicate = await this.db.queryOne<{ id: string }>(
        "SELECT id FROM rating_submissions WHERE target_key = $1 AND reviewer_hash = $2 AND period = $3",
        [key, reviewerHash, dto.period],
      );
      if (duplicate) throw new ConflictException("a rating has already been submitted for this target and period");
      throw error;
    }
    return { id, scope: dto.scope, countyCode, period: dto.period, status: "pending" as const };
  }

  /** Supporter-only private history, including non-public moderation states. */
  @Get("mine")
  @UseGuards(CitizenAuthGuard, SupporterAuthGuard, SupporterOnlyGuard)
  async myRatings(@Req() req: SupporterRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    const rows = await this.db.query<RatingRow>(
      "SELECT * FROM rating_submissions WHERE citizen_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100",
      [req.citizen.id],
    );
    return rows.map(presentRating);
  }

  @Get("aggregates")
  async aggregate(
    @Query("scope") scopeRaw = "national",
    @Query("countyCode") countyRaw?: string,
    @Query("period") periodRaw?: string,
  ) {
    const { key, period } = await this.resolveTarget(scopeRaw, countyRaw, periodRaw);
    const totalRow = await this.db.queryOne<{ total: number | string }>(
      "SELECT COUNT(*) AS total FROM rating_submissions WHERE target_key = $1 AND period = $2 AND moderation_status = 'published'",
      [key, period],
    );
    const dimensions = {} as Record<RatingDimension, { average: number | null; count: number; distribution: Record<1 | 2 | 3 | 4 | 5, number> }>;
    for (const dimension of RATING_DIMENSIONS) {
      const column = SCORE_COLUMNS[dimension];
      const rows = await this.db.query<{ score: number | string; count: number | string }>(
        `SELECT ${column} AS score, COUNT(*) AS count
           FROM rating_submissions
          WHERE target_key = $1 AND period = $2 AND moderation_status = 'published'
          GROUP BY ${column}`,
        [key, period],
      );
      const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } as Record<1 | 2 | 3 | 4 | 5, number>;
      let count = 0;
      let weighted = 0;
      for (const row of rows) {
        const score = Number(row.score) as 1 | 2 | 3 | 4 | 5;
        const n = Number(row.count);
        distribution[score] = n;
        count += n;
        weighted += score * n;
      }
      dimensions[dimension] = { average: count ? Math.round((weighted / count) * 100) / 100 : null, count, distribution };
    }
    return { scope: scopeRaw, targetKey: key, period, totalReviews: Number(totalRow?.total ?? 0), dimensions };
  }

  @Get("reviews")
  async reviews(
    @Query("scope") scopeRaw = "national",
    @Query("countyCode") countyRaw?: string,
    @Query("period") periodRaw?: string,
    @Query("limit") limitRaw?: string,
  ) {
    const { key, period } = await this.resolveTarget(scopeRaw, countyRaw, periodRaw);
    const parsed = Number.parseInt(limitRaw ?? "20", 10);
    const limit = Number.isFinite(parsed) ? Math.max(1, Math.min(50, parsed)) : 20;
    const rows = await this.db.query<RatingRow>(
      `SELECT id, scope, county_code, period, budget_transparency, project_delivery,
              service_delivery, responsiveness, review, moderation_status, created_at
         FROM rating_submissions
        WHERE target_key = $1 AND period = $2 AND moderation_status = 'published'
        ORDER BY created_at DESC, id DESC
        LIMIT $3`,
      [key, period, limit],
    );
    return rows.map(presentRating);
  }

  @Get("admin")
  @UseGuards(AdminAuthGuard)
  async adminList(@Query("status") statusRaw = "pending", @Query("limit") limitRaw?: string) {
    if (!["pending", "published", "rejected"].includes(statusRaw)) throw new BadRequestException("invalid moderation status");
    const parsed = Number.parseInt(limitRaw ?? "100", 10);
    const limit = Number.isFinite(parsed) ? Math.max(1, Math.min(200, parsed)) : 100;
    const rows = await this.db.query<RatingRow>(
      `SELECT id, scope, county_code, period, budget_transparency, project_delivery,
              service_delivery, responsiveness, review, moderation_status, created_at, moderated_at, moderation_note
         FROM rating_submissions
        WHERE moderation_status = $1
        ORDER BY created_at ASC, id ASC
        LIMIT $2`,
      [statusRaw, limit],
    );
    return rows.map(presentRating);
  }

  @Patch("admin/:id")
  @UseGuards(AdminAuthGuard)
  async moderate(@Param("id") id: string, @Body() dto: ModerateRatingDto) {
    const existing = await this.db.queryOne<{ id: string }>("SELECT id FROM rating_submissions WHERE id = $1", [id]);
    if (!existing) throw new NotFoundException("rating not found");
    const moderatedAt = new Date().toISOString();
    await this.db.execute(
      "UPDATE rating_submissions SET moderation_status = $1, moderated_at = $2, moderation_note = $3 WHERE id = $4",
      [dto.status, moderatedAt, dto.moderationNote?.trim() || null, id],
    );
    const row = await this.db.queryOne<RatingRow>(
      `SELECT id, scope, county_code, period, budget_transparency, project_delivery,
              service_delivery, responsiveness, review, moderation_status, created_at, moderated_at, moderation_note
         FROM rating_submissions WHERE id = $1`,
      [id],
    );
    return row ? presentRating(row) : { id, status: dto.status };
  }

  private async resolveTarget(scopeRaw: string, countyRaw?: string, periodRaw?: string) {
    if (scopeRaw !== "national" && scopeRaw !== "county") throw new BadRequestException("scope must be national or county");
    const period = periodRaw?.trim() || currentPeriod();
    if (!/^\d{4}-Q[1-4]$/.test(period)) throw new BadRequestException("period must use YYYY-Q1 through YYYY-Q4");
    let countyCode: number | null = null;
    if (scopeRaw === "county") {
      const parsed = Number.parseInt(countyRaw ?? "", 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 47) throw new BadRequestException("countyCode 1-47 is required");
      countyCode = await this.db.resolveCountyCode(parsed, null);
      if (countyCode == null) throw new BadRequestException("unknown countyCode");
    } else if (countyRaw != null && countyRaw !== "") {
      throw new BadRequestException("countyCode is only valid for county scope");
    }
    return { key: targetKey(scopeRaw, countyCode), period };
  }
}
