import { Body, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { Throttle } from "@nestjs/throttler";
import { randomUUID } from "node:crypto";
import { DatabaseService } from "./database.service";
import { AdminAuthGuard } from "./auth/admin-auth.guard";

export class CreateWhistleblowerDto {
  /** RSA-OAEP wrapped AES-256-GCM data key (base64). Never decryptable server-side. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(8192)
  wrappedKey!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  iv!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(65536)
  ciphertext!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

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
}

export const WB_STATUSES = ["Queued", "Under review", "Escalated", "Closed"] as const;
export type WbStatus = (typeof WB_STATUSES)[number];

export class UpdateWhistleblowerStatusDto {
  @IsIn(WB_STATUSES as unknown as string[])
  status!: WbStatus;
}

interface WbRow {
  id: string;
  wrapped_key?: string;
  iv?: string;
  ciphertext?: string;
  category: string;
  county_code: number | null;
  county_name?: string | null;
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

const ADMIN_SELECT = `SELECT w.id, w.wrapped_key, w.iv, w.ciphertext, w.category, w.county_code,
       c.name AS county_name, w.status, w.created_at, w.history
  FROM whistleblower_envelopes w LEFT JOIN counties c ON c.code = w.county_code`;

@Controller("whistleblower")
export class WhistleblowerController {
  constructor(private readonly db: DatabaseService) {}

  /** Admin triage list — ciphertext blobs for offline export/decrypt. Requires admin token. */
  @Get()
  @UseGuards(AdminAuthGuard)
  async list() {
    const rows = await this.db.query<WbRow>(`${ADMIN_SELECT} ORDER BY w.created_at DESC LIMIT 200`);
    return rows.map((r) => ({ ...r, history: parseHistory(r.history) }));
  }

  /** Public ticket tracking — no ciphertext, no identity. */
  @Get("status")
  async status(@Query("ticket") ticket = "") {
    const id = ticket.trim().toUpperCase();
    const row = await this.db.queryOne<WbRow>(
      `SELECT w.id, w.category, w.county_code, c.name AS county_name, w.status, w.created_at, w.history
         FROM whistleblower_envelopes w LEFT JOIN counties c ON c.code = w.county_code
        WHERE w.id = $1`,
      [id],
    );
    if (!row) throw new NotFoundException("no such ticket");
    return { ...row, history: parseHistory(row.history) };
  }

  /** Public submission — only ciphertext reaches the server. Rate-limited. */
  @Post()
  @HttpCode(201)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async create(@Body() dto: CreateWhistleblowerDto) {
    const id = "WB-" + randomUUID().slice(0, 8).toUpperCase();
    const now = new Date().toISOString();
    const countyCode = await this.db.resolveCountyCode(dto.countyCode ?? null, dto.county ?? null);
    await this.db.execute(
      "INSERT INTO whistleblower_envelopes (id, wrapped_key, iv, ciphertext, category, county_code, status, created_at, history) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [
        id,
        dto.wrappedKey,
        dto.iv,
        dto.ciphertext,
        dto.category ?? "Other",
        countyCode,
        "Queued",
        now,
        JSON.stringify([{ status: "Queued", at: now }]),
      ],
    );
    return { ticket: id };
  }

  /** Admin — update triage status. */
  @Patch(":id")
  @UseGuards(AdminAuthGuard)
  async updateStatus(@Param("id") id: string, @Body() dto: UpdateWhistleblowerStatusDto) {
    const row = await this.db.queryOne<WbRow>("SELECT * FROM whistleblower_envelopes WHERE id = $1", [id]);
    if (!row) throw new NotFoundException("no such ticket");
    const now = new Date().toISOString();
    const history = [...parseHistory(row.history), { status: dto.status, at: now }];
    await this.db.execute("UPDATE whistleblower_envelopes SET status = $1, history = $2 WHERE id = $3", [dto.status, JSON.stringify(history), id]);
    const updated = await this.db.queryOne<WbRow>(`${ADMIN_SELECT} WHERE w.id = $1`, [id]);
    return { ...updated!, history: parseHistory(updated!.history) };
  }
}
