import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { IsNotEmpty, IsString, Matches, MaxLength } from "class-validator";
import { AdminAuthGuard } from "../auth/admin-auth.guard";
import { CitizenAuthGuard, type CitizenRequest } from "../auth/citizen-auth.guard";
import { PaystackGateway } from "./paystack.gateway";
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

export class InitiatePaystackDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  plan!: string;
}

export class VerifyPaystackDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9_.=-]+$/)
  reference!: string;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

@Controller("supporter")
export class SupporterController {
  constructor(
    private readonly supporters: SupporterService,
    private readonly paystack: PaystackGateway,
  ) {}

  /** Authenticated initiation; the response means prompt accepted, not paid. */
  @Post(["stk-push", "subscribe"])
  @HttpCode(202)
  @UseGuards(CitizenAuthGuard)
  async initiate(@Body() dto: InitiateSupporterDto, @Req() req: CitizenRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    return this.supporters.initiate(req.citizen.id, dto);
  }

  /** Server-initialized Paystack Checkout; the response contains only public browser values. */
  @Post("paystack/initialize")
  @HttpCode(202)
  @UseGuards(CitizenAuthGuard)
  async initiatePaystack(@Body() dto: InitiatePaystackDto, @Req() req: CitizenRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    return this.supporters.initiatePaystack(
      { id: req.citizen.id, email: req.citizen.email },
      dto,
    );
  }

  /** The browser may ask for status, but only the server can activate a payment. */
  @Post("paystack/verify")
  @HttpCode(200)
  @UseGuards(CitizenAuthGuard)
  async verifyPaystack(@Body() dto: VerifyPaystackDto, @Req() req: CitizenRequest) {
    if (!req.citizen?.id) throw new BadRequestException("verified citizen identity is required");
    return this.supporters.verifyPaystack(req.citizen.id, dto.reference);
  }

  /** Paystack signs the exact raw body; never trust an unsigned event or its amount. */
  @Post("paystack/webhook")
  @HttpCode(200)
  async paystackWebhook(@Req() req: CitizenRequest & { rawBody?: Buffer }) {
    if (!Buffer.isBuffer(req.rawBody)) {
      throw new BadRequestException("raw Paystack webhook body is required");
    }
    const verified = this.paystack.verifyWebhook(
      req.rawBody,
      headerValue(req.headers["paystack-signature"]),
      headerValue(req.headers["x-paystack-signature"]),
    );
    if (!verified) throw new UnauthorizedException("invalid Paystack webhook signature");
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      throw new BadRequestException("invalid Paystack webhook JSON body");
    }
    const result = await this.supporters.handlePaystackWebhook(req.body);
    const retryable = result.reason === "verification pending" ||
      result.reason === "payment pending" ||
      result.reason === "confirmation conflict";
    if (retryable) {
      // Do not acknowledge a transient verification/database failure: Paystack
      // will retry the signed event and the same idempotent confirmation runs.
      throw new ServiceUnavailableException("Paystack verification is temporarily unavailable");
    }
    return { received: true, status: result.status };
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
