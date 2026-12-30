import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { bearerOf, verifyCitizenToken, type CitizenRequest } from "../auth/citizen-auth.guard";
import { SupporterService } from "./supporter.service";
import { FREE_ENTITLEMENT, type SupporterEntitlement } from "./supporter.types";

export interface SupporterRequest extends CitizenRequest {
  supporter?: SupporterEntitlement;
}

/**
 * Optional identity/entitlement resolver for routes that also serve free users.
 * Invalid tokens are left to CitizenAuthGuard on protected routes; on public AI
 * they simply retain the free tier. A valid token never comes from the body.
 */
@Injectable()
export class SupporterAuthGuard implements CanActivate {
  constructor(private readonly supporters: SupporterService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<SupporterRequest>();
    if (!req.citizen?.id) {
      const token = bearerOf(req);
      if (token) {
        try {
          const citizen = await verifyCitizenToken(token);
          if (citizen) req.citizen = citizen;
        } catch {
          // Public routes remain free-tier accessible. Protected routes run
          // CitizenAuthGuard separately and return its configuration/401 error.
        }
      }
    }
    req.supporter = req.citizen?.id
      ? await this.supporters.entitlement(req.citizen.id)
      : { ...FREE_ENTITLEMENT };
    return true;
  }
}

/** Strict supporter-only guard; use after CitizenAuthGuard + SupporterAuthGuard. */
@Injectable()
export class SupporterOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<SupporterRequest>();
    if (!req.citizen?.id) throw new UnauthorizedException("verified citizen sign-in required");
    if (!req.supporter?.active) {
      throw new ForbiddenException("an active Supporter subscription is required");
    }
    return true;
  }
}
