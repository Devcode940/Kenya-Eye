import { Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { randomUUID } from "node:crypto";
import { Throttle } from "@nestjs/throttler";
import { DatabaseService } from "./database.service";
import { AdminAuthGuard } from "./auth/admin-auth.guard";

export class CreateFeedbackDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  /** County name — resolved to a code, or pass countyCode directly. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  county?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(47)
  countyCode?: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  topic?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(4000)
  message!: string;
}

export const FEEDBACK_STATUSES = ["Received", "Under review", "Responded", "Closed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export class UpdateFeedbackStatusDto {
  @IsIn(FEEDBACK_STATUSES as unknown as string[])
  status!: FeedbackStatus;
}

interface FeedbackRow {
  id: string;
  name: string | null;
  county_name: string | null;
  topic: string;
  message: string;
  status: string;
  created_at: string;
  history: string;
}

function parseHistory(raw: string | null | undefined) {
  try {
    const parsed = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function present(row: FeedbackRow) {
  return { ...row, history: parseHistory(row.history) };
}

const FEEDBACK_SELECT = `SELECT f.id, f.name, c.name AS county_name, f.topic, f.message, f.status, f.created_at, f.history
   FROM feedback f LEFT JOIN counties c ON c.code = f.county_code`;

@Controller("feedback")
export class FeedbackController {
  constructor(private readonly db: DatabaseService) {}

  /** Admin triage list — requires the admin bearer token. */
  @Get()
  @UseGuards(AdminAuthGuard)
  async list() {
    const rows = await this.db.query<FeedbackRow>(`${FEEDBACK_SELECT} ORDER BY f.created_at DESC LIMIT 100`);
    return rows.map(present);
  }

  /** Public — anyone may file feedback. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  @HttpCode(201)
  async create(@Body() dto: CreateFeedbackDto) {
    const id = randomUUID();
    const now = new Date().toISOString();
    const countyCode = await this.db.resolveCountyCode(dto.countyCode ?? null, dto.county ?? null);
    await this.db.execute(
      "INSERT INTO feedback (id, name, county_code, topic, message, status, created_at, history) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        id,
        dto.name ?? "Anonymous",
        countyCode,
        dto.topic ?? "General",
        dto.message,
        "Received",
        now,
        JSON.stringify([{ status: "Received", at: now }]),
      ],
    );
    return { id, status: "Received" as const };
  }

  /** Admin — update triage status. */
  @Patch(":id")
  @UseGuards(AdminAuthGuard)
  async updateStatus(@Param("id") id: string, @Body() dto: UpdateFeedbackStatusDto) {
    const row = await this.db.queryOne<FeedbackRow>("SELECT * FROM feedback WHERE id = $1", [id]);
    if (!row) throw new NotFoundException("feedback not found");
    const now = new Date().toISOString();
    const history = [...parseHistory(row.history), { status: dto.status, at: now }];
    await this.db.execute("UPDATE feedback SET status = $1, history = $2 WHERE id = $3", [dto.status, JSON.stringify(history), id]);
    const updated = await this.db.queryOne<FeedbackRow>(`${FEEDBACK_SELECT} WHERE f.id = $1`, [id]);
    return present(updated!);
  }
}
