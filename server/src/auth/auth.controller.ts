import { Body, Controller, HttpCode, Post, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";
import { JwtService } from "@nestjs/jwt";
import { verifyPassword } from "./scrypt";

export class AdminLoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  password!: string;
}

@Controller("auth")
export class AuthController {
  constructor(private readonly jwt: JwtService) {}

  @Post("admin-login")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) // brute-force protection
  adminLogin(@Body() dto: AdminLoginDto) {
    const stored = process.env.ADMIN_PASSWORD_HASH;
    const secret = process.env.JWT_SECRET;
    if (!stored || !secret) {
      throw new ServiceUnavailableException(
        "Admin API is not configured. Run: npm --prefix server run set-admin-password",
      );
    }
    if (!verifyPassword(dto.password, stored)) {
      throw new UnauthorizedException("invalid password");
    }
    const token = this.jwt.sign(
      { role: "admin" },
      {
        secret,
        algorithm: "HS256",
        issuer: "kenya-eye-admin",
        audience: "kenya-eye-api",
        expiresIn: "12h",
      },
    );
    return { token, expiresIn: "12h" };
  }
}
