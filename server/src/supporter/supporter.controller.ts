import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";
import { AdminAuthGuard } from "../auth/admin-auth.guard";
import { CitizenAuthGuard, type CitizenRequest } from "../auth/citizen-auth.guard";
import { SupporterService } from "./supporter.service";

export class InitiateSupporterDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  plan!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  phoneNumber!: string;
}

@Controller("supporter")
export class SupporterController {
  constructor(private readonly supporters: SupporterService) {}

  /** Authenticated initiation; the response means prompt accepted, not paid. */
  @Post(["stk-push", "subscribe"])
  @HttpCode(202)
  @UseGuards(CitizenAuthGuard)
  async initiate(@Body() dto: InitiateSupporterDto, @Req() req: CitizenRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    return this.supporters.initiate(req.citizen.id, dto);
  }

  /**
   * Public Daraja callback. A valid envelope is acknowledged even when its
   * payment cannot yet be verified; no entitlement is granted on acknowledgement.
   * Standard Daraja JSON needs no signature/raw-body verification here because
   * activation additionally requires the authenticated STK Query response.
   */
  @Post(["mpesa/callback", "callback"])
  @HttpCode(200)
  async callback(@Body() body: unknown) {
    const result = await this.supporters.handleCallback(body);
    // Keep HTTP 200 for a valid Daraja envelope, but do not acknowledge a
    // callback that failed reference, metadata, or verification binding checks.
    return { ResultCode: result.accepted ? 0 : 1, ResultDesc: result.accepted ? "Accepted" : "Received" };
  }

  /** Private payment/status history for the verified citizen only. */
  @Get("status")
  @UseGuards(CitizenAuthGuard)
  async status(@Req() req: CitizenRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    return this.supporters.statusForUser(req.citizen.id);
  }

  /** Existing owner/admin authentication is the owner-only authorization boundary. */
  @Get(["admin", "admin/overview"])
  @UseGuards(AdminAuthGuard)
  async ownerOverview() {
    return this.supporters.ownerOverview();
  }
}
