import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { InjectThrottlerStorage, ThrottlerException, type ThrottlerStorage } from "@nestjs/throttler";
import { createHash } from "node:crypto";
import type { Response } from "express";
import {
  FREE_AI_REQUESTS_PER_MINUTE,
  SUPPORTER_AI_REQUESTS_PER_MINUTE,
} from "./supporter.types";
import type { SupporterRequest } from "./supporter-auth.guard";

const AI_WINDOW_MS = 60_000;

/**
 * Route-specific AI throttle. The global Nest throttle remains a safety ceiling;
 * this guard applies the actual free/supporter limit after optional identity
 * resolution. Verified citizens share one counter across tier changes, so an
 * expiry cannot reset their usage by switching rate-limit keys.
 */
@Injectable()
export class SupporterAiGuard implements CanActivate {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<SupporterRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const supporter = req.supporter?.active === true;
    const limit = supporter ? SUPPORTER_AI_REQUESTS_PER_MINUTE : FREE_AI_REQUESTS_PER_MINUTE;
    const identity = req.citizen?.id ? `citizen:${req.citizen.id}` : `ip:${req.ip ?? "unknown"}`;
    const key = createHash("sha256").update(`assistant-ai:${identity}`, "utf8").digest("hex");
    const result = await this.storage.increment(key, AI_WINDOW_MS, limit, AI_WINDOW_MS, "supporter-ai");
    res.setHeader("X-RateLimit-Limit", limit);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, limit - result.totalHits));
    res.setHeader("X-RateLimit-Reset", result.timeToExpire);
    if (result.isBlocked) {
      res.setHeader("Retry-After", result.timeToBlockExpire);
      throw new ThrottlerException(
        supporter ? "Supporter AI rate limit exceeded; try again shortly." : "Free AI rate limit exceeded; try again shortly.",
      );
    }
    return true;
  }
}
