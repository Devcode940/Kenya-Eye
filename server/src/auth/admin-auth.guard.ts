// Guard for admin-only routes. Fails closed: if the admin API is not configured
// (ADMIN_PASSWORD_HASH / JWT_SECRET unset) the route answers 503 instead of
// letting anyone in — including in development. Run
//   npm --prefix server run set-admin-password
// to generate the .env entries.
import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = process.env.JWT_SECRET;
    const hash = process.env.ADMIN_PASSWORD_HASH;
    if (!secret || !hash) {
      throw new ServiceUnavailableException(
        "Admin API is not configured. Run: npm --prefix server run set-admin-password",
      );
    }
    const req = context.switchToHttp().getRequest<Request & { admin?: unknown }>();
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (!token) throw new UnauthorizedException("admin bearer token required");
    try {
      const payload = this.jwt.verify<{ role?: unknown }>(token, {
        secret,
        algorithms: ["HS256"],
        issuer: "kenya-eye-admin",
        audience: "kenya-eye-api",
      });
      if (payload?.role !== "admin") throw new Error("admin role claim missing");
      req.admin = payload;
      return true;
    } catch {
      throw new UnauthorizedException("invalid or expired admin token");
    }
  }
}
