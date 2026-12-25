// Shared Nest application factory used by both the long-running server
// (main.ts → listen) and the Vercel serverless entry (vercel.ts → express
// listener). Everything that shapes the app — CORS, security headers, the
// global /api prefix and the validation pipe — lives here so the two
// runtimes cannot drift apart.
import "reflect-metadata";
import helmet from "helmet";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { JsonLogger } from "./observability";

export async function createNestApp(): Promise<NestExpressApplication> {
  // CORS: by default reflect any origin (dev-friendly). For production set
  //   KYG_CORS_ORIGIN=https://kenya-eye.example.com,... or KYG_CORS_ORIGIN=none
  // to disable CORS headers entirely (same-origin SPA behind a proxy).
  const corsEnv = process.env.KYG_CORS_ORIGIN?.trim();
  const cors =
    !corsEnv || corsEnv === "true"
      ? { origin: true, methods: ["GET", "POST", "PATCH", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }
      : corsEnv === "none"
        ? false
        : {
            origin: corsEnv.split(",").map((s) => s.trim()).filter(Boolean),
            methods: ["GET", "POST", "PATCH", "OPTIONS"],
            allowedHeaders: ["Content-Type", "Authorization"],
          };

  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors, logger: new JsonLogger() });
  // Security headers with helmet's default CSP on API responses (the SPA is
  // served separately — its own headers belong to the static host). JSON
  // responses are unaffected; any HTML error page gets the strict default.
  app.use(helmet());
  app.setGlobalPrefix("api");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  return app;
}
