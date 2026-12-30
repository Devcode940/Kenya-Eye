import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Request, Response } from "express";
import { DatabaseService } from "./database.service";
import { AdminAuthGuard } from "./auth/admin-auth.guard";
import { CitizenAuthGuard } from "./auth/citizen-auth.guard";
import { SupporterAuthGuard, SupporterOnlyGuard, type SupporterRequest } from "./supporter/supporter-auth.guard";
import { SupporterMediaInterceptor } from "./supporter/supporter-media.interceptor";
import {
  MEDIA_NAME_RE,
  mediaLimits,
  UPLOAD_DIR,
  presentMedia,
  sniffMedia,
  storageConfig,
  storageDelete,
  type Sniffed,
} from "./voice-media";

/** Public API dimension ids; database columns use the snake_case values below. */
export const REVIEW_DIMENSIONS = [
  { id: "serviceQuality", column: "service_quality" },
  { id: "transparency", column: "transparency" },
  { id: "responsiveness", column: "responsiveness" },
  { id: "valueForMoney", column: "value_for_money" },
] as const;

export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number]["id"];
export type ReviewStatus = "pending" | "published" | "hidden";

export class CreateReviewDto {
  @IsIn(["national", "county"])
  scope!: "national" | "county";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(47)
  countyCode?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  county?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(140)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  body!: string;

  /** Optional display-name hint for local/demo clients; verified account attribution wins. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  author?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  serviceQuality?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  transparency?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  responsiveness?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  valueForMoney?: number;
}

export class UpdateReviewStatusDto {
  @IsIn(["pending", "published", "hidden"])
  status!: ReviewStatus;
}

interface ReviewRow {
  id: string;
  scope: string;
  county_code: number | null;
  county_name: string | null;
  title: string;
  body: string;
  author: string;
  status: string;
  created_at: string;
  updated_at: string;
  moderated_at: string | null;
  moderated_by: string | null;
  citizen_id: string | null;
}

interface RatingRow {
  review_id: string;
  dimension: string;
  score: number;
}

interface ReviewMediaRow {
  id: string;
  review_id: string;
  kind: string;
  file_name: string;
  mime: string;
  bytes: number;
}

interface AggregateRow {
  dimension: string;
  count: number | string;
  average: number | string | null;
}

function presentReviewMedia(media: ReviewMediaRow, admin = false, owner = false) {
  return {
    ...presentMedia(media),
    // Review media is status-checked by the app, including when Supabase Storage
    // is configured; a hidden review's object URL must not become public by association.
    url: owner
      ? `/api/reviews/mine/media/${media.file_name}`
      : `/api/reviews${admin ? "/admin" : ""}/media/${media.file_name}`,
  };
}

const REVIEW_SELECT = `
  SELECT r.id, r.scope, r.county_code, c.name AS county_name, r.title, r.body,
         r.author, r.status, r.created_at, r.updated_at, r.moderated_at, r.moderated_by, r.citizen_id
    FROM service_reviews r
    LEFT JOIN counties c ON c.code = r.county_code`;

function emptyAggregate() {
  return {
    reviewCount: 0,
    ratingCount: 0,
    overallAverage: null,
    dimensions: Object.fromEntries(REVIEW_DIMENSIONS.map((d) => [d.id, { average: null, count: 0 }])),
  };
}

function emptyPage() {
  return { items: [], total: 0, limit: 30, offset: 0 };
}

function parseIntParam(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw == null || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function presentRatings(rows: RatingRow[]) {
  const ratings: Record<ReviewDimension, number | null> = {
    serviceQuality: null,
    transparency: null,
    responsiveness: null,
    valueForMoney: null,
  };
  for (const row of rows) {
    const dimension = REVIEW_DIMENSIONS.find((d) => d.column === row.dimension);
    if (dimension) ratings[dimension.id] = row.score;
  }
  const values = Object.values(ratings).filter((score): score is number => score != null);
  return {
    ratings,
    averageRating: values.length > 0 ? Math.round((values.reduce((sum, score) => sum + score, 0) / values.length) * 100) / 100 : null,
    ratingCount: values.length,
  };
}

function presentReview(row: ReviewRow, ratingRows: RatingRow[], media: ReviewMediaRow[], admin = false, owner = false) {
  return {
    id: row.id,
    scope: row.scope,
    countyCode: row.county_code,
    countyName: row.county_name,
    title: row.title,
    body: row.body,
    author: row.author,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...presentRatings(ratingRows),
    media: media.map((item) => presentReviewMedia(item, admin, owner)),
  };
}

/**
 * Structured Ratings & Reviews — deliberately separate from Citizen Voice.
 *
 * Public reads expose published rows only. Authenticated citizens create pending
 * reviews with a written title/body and at least one optional 1–5 dimension score.
 * Admins alone can publish, hide, or return a review to pending. Public aggregates
 * are calculated from published rows only and retain a count for every dimension.
 */
@Controller("reviews")
export class ReviewsController {
  constructor(private readonly db: DatabaseService) {}

  /** Public media is available only while its review is published. */
  @Get("media/:file")
  async servePublicMedia(@Param("file") file: string, @Req() req: Request, @Res() res: Response) {
    return this.serveMedia(file, req, res, true);
  }

  /** Admins can preview pending/hidden media without making it public. */
  @Get("admin/media/:file")
  @UseGuards(AdminAuthGuard)
  async serveAdminMedia(@Param("file") file: string, @Req() req: Request, @Res() res: Response) {
    return this.serveMedia(file, req, res, false);
  }

  /** Supporters can preview their own pending/hidden review media privately. */
  @Get("mine/media/:file")
  @UseGuards(CitizenAuthGuard, SupporterAuthGuard, SupporterOnlyGuard)
  async serveOwnMedia(@Param("file") file: string, @Req() req: SupporterRequest, @Res() res: Response) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    return this.serveMedia(file, req, res, false, req.citizen.id);
  }

  @Get("aggregate")
  async aggregate(@Query("scope") scope?: string, @Query("county") county?: string) {
    const where = ["r.status = 'published'"];
    const params: (string | number)[] = [];
    if (scope !== undefined && scope !== "" && scope !== "national" && scope !== "county") return emptyAggregate();
    if (scope === "national") where.push("r.scope = 'national'", "r.county_code IS NULL");
    if (scope === "county") where.push("r.scope = 'county'", "r.county_code IS NOT NULL");
    if (county !== undefined && county !== "") {
      const code = await this.db.resolveCountyCode(null, county);
      if (code == null) return emptyAggregate();
      params.push(code);
      where.push(`r.county_code = $${params.length}`);
    }
    const whereSql = `WHERE ${where.join(" AND ")}`;

    const reviewCount = await this.db.queryOne<{ n: number | string }>(
      `SELECT COUNT(*) AS n FROM service_reviews r ${whereSql}`,
      params,
    );
    const overall = await this.db.queryOne<{ rating_count: number | string; average: number | string | null }>(
      `SELECT COUNT(rr.score) AS rating_count, AVG(rr.score) AS average
         FROM service_review_ratings rr
         JOIN service_reviews r ON r.id = rr.review_id
        ${whereSql}`,
      params,
    );
    const rows = await this.db.query<AggregateRow>(
      `SELECT rr.dimension, COUNT(*) AS count, AVG(rr.score) AS average
         FROM service_review_ratings rr
         JOIN service_reviews r ON r.id = rr.review_id
        ${whereSql}
        GROUP BY rr.dimension`,
      params,
    );
    const dimensions = Object.fromEntries(
      REVIEW_DIMENSIONS.map((d) => {
        const row = rows.find((r) => r.dimension === d.column);
        return [
          d.id,
          {
            average: row?.average == null ? null : Math.round(Number(row.average) * 100) / 100,
            count: Number(row?.count ?? 0),
          },
        ];
      }),
    ) as Record<ReviewDimension, { average: number | null; count: number }>;
    return {
      reviewCount: Number(reviewCount?.n ?? 0),
      ratingCount: Number(overall?.rating_count ?? 0),
      overallAverage: overall?.average == null ? null : Math.round(Number(overall.average) * 100) / 100,
      dimensions,
    };
  }

  /** Admin moderation list; static route is declared before the public :id route. */
  @Get("admin/reviews")
  @UseGuards(AdminAuthGuard)
  async adminReviews(@Query("status") status?: string) {
    const where: string[] = ["1=1"];
    const params: (string | number)[] = [];
    if (status !== undefined && status !== "") {
      if (status !== "pending" && status !== "published" && status !== "hidden") return [];
      params.push(status);
      where.push(`r.status = $${params.length}`);
    }
    const rows = await this.db.query<ReviewRow>(
      `${REVIEW_SELECT} WHERE ${where.join(" AND ")} ORDER BY r.created_at DESC, r.id DESC LIMIT 200`,
      params,
    );
    return this.presentRows(rows, true);
  }

  @Patch("admin/reviews/:id")
  @UseGuards(AdminAuthGuard)
  async setStatus(
    @Param("id") id: string,
    @Body() dto: UpdateReviewStatusDto,
    @Req() req: Request & { admin?: { role?: string } },
  ) {
    const row = await this.db.queryOne<{ id: string }>("SELECT id FROM service_reviews WHERE id = $1", [id]);
    if (!row) throw new NotFoundException("review not found");
    const now = new Date().toISOString();
    await this.db.execute(
      `UPDATE service_reviews
          SET status = $1, updated_at = $2, moderated_at = $3, moderated_by = $4
        WHERE id = $5`,
      [dto.status, now, now, req.admin?.role ?? "admin", id],
    );
    return { id, status: dto.status, updatedAt: now };
  }

  /** Authenticated multipart creation. Every review starts pending moderation. */
  @Post()
  @HttpCode(201)
  @UseGuards(CitizenAuthGuard, SupporterAuthGuard)
  @UseInterceptors(SupporterMediaInterceptor)
  async createReview(
    @Body() dto: CreateReviewDto,
    @Req() req: SupporterRequest,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    const citizenId = req.citizen?.id;
    if (!citizenId) throw new BadRequestException("verified citizen identity is required");
    const title = dto.title.trim();
    const body = dto.body.trim();
    if (!title || !body) throw new BadRequestException("review title and written review are required");
    const scores = REVIEW_DIMENSIONS.map((dimension) => ({
      dimension,
      score: dto[dimension.id],
    })).filter((entry): entry is { dimension: (typeof REVIEW_DIMENSIONS)[number]; score: number } => entry.score != null);
    if (scores.length === 0) throw new BadRequestException("at least one dimension rating from 1 to 5 is required");

    let countyCode: number | null = null;
    if (dto.scope === "county") {
      countyCode = await this.db.resolveCountyCode(dto.countyCode ?? null, dto.county ?? null);
      if (countyCode == null) throw new BadRequestException("county scope requires a valid countyCode or county name");
    } else if (dto.countyCode != null || dto.county) {
      throw new BadRequestException("national reviews cannot include a county");
    }

    const uploaded: Express.Multer.File[] = Array.isArray(files) ? files : [];
    const limits = mediaLimits(req.supporter?.active === true);
    if (uploaded.length > limits.files) throw new BadRequestException(`at most ${limits.files} media files per review`);
    const aggregateBytes = uploaded.reduce((sum, file) => sum + (Buffer.isBuffer(file.buffer) ? file.buffer.length : 0), 0);
    if (aggregateBytes > limits.totalBytes) {
      throw new BadRequestException(`combined media size must not exceed ${limits.totalBytes / (1024 * 1024)} MiB`);
    }
    const planned: { file: Express.Multer.File; sniff: Sniffed; fileName: string }[] = [];
    for (const file of uploaded) {
      if (!file.buffer || file.buffer.length === 0) throw new BadRequestException("empty media file");
      const sniff = sniffMedia(file.buffer);
      if (!sniff) throw new BadRequestException("unsupported media — accepted: JPEG, PNG, WebP images; MP4, WebM videos");
      const declared = (file.mimetype ?? "").toLowerCase();
      if (declared !== sniff.mime) {
        throw new BadRequestException(`media type mismatch: file declared ${declared || "missing"} but content is ${sniff.mime}`);
      }
      planned.push({ file, sniff, fileName: `${randomUUID()}.${sniff.ext}` });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const author = req.citizen?.name || "Anonymous";
    const written: string[] = [];
    const stored: string[] = [];
    const storage = storageConfig();
    try {
      if (planned.length > 0) {
        mkdirSync(UPLOAD_DIR, { recursive: true });
        for (const p of planned) {
          writeFileSync(join(UPLOAD_DIR, p.fileName), p.file.buffer);
          written.push(p.fileName);
        }
        if (storage) {
          for (const p of planned) {
            const put = await fetch(`${storage.url}/storage/v1/object/${storage.bucket}/${p.fileName}`, {
              method: "PUT",
              headers: {
                Authorization: `Bearer ${storage.key}`,
                apikey: storage.key,
                "Content-Type": p.sniff.mime,
                "x-upsert": "false",
              },
              body: p.file.buffer,
              signal: AbortSignal.timeout(20_000),
            });
            if (!put.ok) throw new Error(`storage upload failed (${put.status})`);
            stored.push(p.fileName);
          }
        }
      }
      await this.db.execute(
        `INSERT INTO service_reviews
          (id, scope, county_code, title, body, author, citizen_id, status, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9)`,
        [id, dto.scope, countyCode, title, body, author, citizenId, now, now],
      );
      for (const entry of scores) {
        await this.db.execute(
          "INSERT INTO service_review_ratings (review_id, dimension, score) VALUES ($1,$2,$3)",
          [id, entry.dimension.column, entry.score],
        );
      }
      for (const p of planned) {
        await this.db.execute(
          `INSERT INTO service_review_media (id, review_id, kind, file_name, mime, bytes, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [randomUUID(), id, p.sniff.kind, p.fileName, p.sniff.mime, p.file.buffer.length, now],
        );
      }
    } catch (err) {
      for (const name of written) {
        try {
          unlinkSync(join(UPLOAD_DIR, name));
        } catch {
          /* already gone */
        }
      }
      if (storage) for (const name of stored) await storageDelete(storage, name);
      try {
        await this.db.execute("DELETE FROM service_review_media WHERE review_id = $1", [id]);
        await this.db.execute("DELETE FROM service_review_ratings WHERE review_id = $1", [id]);
        await this.db.execute("DELETE FROM service_reviews WHERE id = $1", [id]);
      } catch {
        /* nothing committed */
      }
      throw err;
    }

    const row = await this.db.queryOne<ReviewRow>(`${REVIEW_SELECT} WHERE r.id = $1`, [id]);
    if (!row) throw new Error("review was created but could not be read back");
    const [presented] = await this.presentRows([row], false, req.supporter?.active === true);
    return presented;
  }

  /** Supporter-only private history; moderation state is never auto-published. */
  @Get("mine")
  @UseGuards(CitizenAuthGuard, SupporterAuthGuard, SupporterOnlyGuard)
  async myReviews(@Req() req: SupporterRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    const rows = await this.db.query<ReviewRow>(
      `${REVIEW_SELECT} WHERE r.citizen_id = $1 ORDER BY r.created_at DESC, r.id DESC LIMIT 100`,
      [req.citizen.id],
    );
    return this.presentRows(rows, false, true);
  }

  @Get()
  async listReviews(
    @Query("scope") scope?: string,
    @Query("county") county?: string,
    @Query("q") q?: string,
    @Query("limit") limitRaw?: string,
    @Query("offset") offsetRaw?: string,
  ) {
    const where = ["r.status = 'published'"];
    const params: (string | number)[] = [];
    if (scope !== undefined && scope !== "" && scope !== "national" && scope !== "county") return emptyPage();
    if (scope === "national") where.push("r.scope = 'national'", "r.county_code IS NULL");
    if (scope === "county") where.push("r.scope = 'county'", "r.county_code IS NOT NULL");
    if (county !== undefined && county !== "") {
      const code = await this.db.resolveCountyCode(null, county);
      if (code == null) return emptyPage();
      params.push(code);
      where.push(`r.county_code = $${params.length}`);
    }
    const needle = q?.trim().toLowerCase();
    if (needle) {
      params.push(`%${needle}%`);
      const byTitle = `$${params.length}`;
      params.push(`%${needle}%`);
      const byBody = `$${params.length}`;
      params.push(`%${needle}%`);
      const byAuthor = `$${params.length}`;
      where.push(`(LOWER(r.title) LIKE ${byTitle} OR LOWER(r.body) LIKE ${byBody} OR LOWER(r.author) LIKE ${byAuthor})`);
    }
    const limit = parseIntParam(limitRaw, 30, 1, 100);
    const offset = parseIntParam(offsetRaw, 0, 0, 100000);
    const whereSql = `WHERE ${where.join(" AND ")}`;
    const total = await this.db.queryOne<{ n: number | string }>(
      `SELECT COUNT(*) AS n FROM service_reviews r ${whereSql}`,
      params,
    );
    const rows = await this.db.query<ReviewRow>(
      `${REVIEW_SELECT} ${whereSql} ORDER BY r.created_at DESC, r.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return {
      items: await this.presentRows(rows),
      total: Number(total?.n ?? 0),
      limit,
      offset,
    };
  }

  @Get(":id")
  async getReview(@Param("id") id: string) {
    const row = await this.db.queryOne<ReviewRow>(`${REVIEW_SELECT} WHERE r.id = $1 AND r.status = 'published'`, [id]);
    if (!row) throw new NotFoundException("review not found");
    const [presented] = await this.presentRows([row]);
    return presented;
  }

  private async serveMedia(file: string, req: Request, res: Response, publishedOnly: boolean, ownerCitizenId?: string) {
    const name = basename(file ?? "");
    if (!MEDIA_NAME_RE.test(name)) throw new NotFoundException("media not found");
    const row = await this.db.queryOne<{ status: string; citizen_id: string | null }>(
      `SELECT r.status, r.citizen_id
         FROM service_review_media m
         JOIN service_reviews r ON r.id = m.review_id
        WHERE m.file_name = $1`,
      [name],
    );
    if (!row || (publishedOnly && row.status !== "published") ||
        (ownerCitizenId != null && row.citizen_id !== ownerCitizenId)) {
      throw new NotFoundException("media not found");
    }
    const cacheControl = publishedOnly ? "public, max-age=604800, immutable" : "private, no-store";
    const path = join(UPLOAD_DIR, name);
    if (existsSync(path)) {
      res.setHeader("Cache-Control", cacheControl);
      res.sendFile(path, (err) => {
        if (err && !res.headersSent) res.status(404).json({ message: "media not found" });
      });
      return;
    }

    const storage = storageConfig();
    if (!storage) throw new NotFoundException("media not found");
    const headers: Record<string, string> = {
      Authorization: `Bearer ${storage.key}`,
      apikey: storage.key,
    };
    if (req.headers.range) headers.Range = req.headers.range;
    const upstream = await fetch(`${storage.url}/storage/v1/object/${storage.bucket}/${name}`, {
      headers,
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    if (!upstream || !upstream.ok) throw new NotFoundException("media not found");
    res.status(upstream.status);
    res.setHeader("Cache-Control", cacheControl);
    const contentType = upstream.headers.get("content-type");
    if (contentType) res.setHeader("Content-Type", contentType);
    for (const header of ["content-range", "accept-ranges"] as const) {
      const value = upstream.headers.get(header);
      if (value) res.setHeader(header, value);
    }
    res.send(Buffer.from(await upstream.arrayBuffer()));
  }

  private async presentRows(rows: ReviewRow[], admin = false, owner = false) {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(",");
    const [ratingRows, mediaRows] = await Promise.all([
      this.db.query<RatingRow>(
        `SELECT review_id, dimension, score FROM service_review_ratings WHERE review_id IN (${placeholders}) ORDER BY dimension`,
        ids,
      ),
      this.db.query<ReviewMediaRow>(
        `SELECT * FROM service_review_media WHERE review_id IN (${placeholders}) ORDER BY created_at, id`,
        ids,
      ),
    ]);
    return rows.map((row) =>
      presentReview(
        row,
        ratingRows.filter((r) => r.review_id === row.id),
        mediaRows.filter((m) => m.review_id === row.id),
        admin && row.status !== "published",
        owner,
      ),
    );
  }
}
