import { Body, Controller, Get, HttpCode, Post, UseGuards } from "@nestjs/common";
import { IsEmail, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";
import { Type } from "class-transformer";
import { Throttle } from "@nestjs/throttler";
import { DatabaseService } from "./database.service";
import { AdminAuthGuard } from "./auth/admin-auth.guard";

export class CreateAlertDto {
  @IsEmail()
  @MaxLength(200)
  email!: string;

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

  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  metric!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000000000)
  threshold!: number;
}

@Controller("alerts")
export class AlertsController {
  constructor(private readonly db: DatabaseService) {}

  /** Admin only — contains subscriber emails. */
  @Get()
  @UseGuards(AdminAuthGuard)
  list() {
    return this.db.query(
      `SELECT a.id, a.email, a.county_code, c.name AS county_name, a.metric, a.threshold, a.created_at
         FROM finance_alerts a LEFT JOIN counties c ON c.code = a.county_code
        ORDER BY a.created_at DESC
        LIMIT 200`,
    );
  }

  /** Public subscribe. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post()
  @HttpCode(201)
  async create(@Body() dto: CreateAlertDto) {
    const countyCode = await this.db.resolveCountyCode(dto.countyCode ?? null, dto.county ?? null);
    await this.db.execute(
      "INSERT INTO finance_alerts (email, county_code, metric, threshold, created_at) VALUES ($1,$2,$3,$4,$5)",
      [dto.email, countyCode, dto.metric, dto.threshold, new Date().toISOString()],
    );
    return { ok: true };
  }
}
