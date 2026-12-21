import "reflect-metadata";
import { existsSync } from "node:fs";
import { join } from "node:path";
import helmet from "helmet";

// Load the repo-root .env (server-side secrets: ADMIN_PASSWORD_HASH, JWT_SECRET, KYG_*)
// before anything reads process.env. No parser needed — Node ≥20.6 does it natively.
const rootEnv = join(__dirname, "..", "..", ".env");
if (existsSync(rootEnv)) {
  try {
    process.loadEnvFile(rootEnv);
  } catch (err) {
    console.warn(`could not parse ${rootEnv}:`, err);
  }
}

import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import { JsonLogger, writeLog } from "./observability";

async function bootstrap() {
  // CORS: by default reflect any origin (dev-friendly). For production set
  //   KYG_CORS_ORIGIN=https://kenya-eye.example.com,https://www.kenya-eye.example.com
  // or KYG_CORS_ORIGIN=none to disable CORS headers entirely (same-origin SPA behind a proxy).
  const corsEnv = process.env.KYG_CORS_ORIGIN?.trim();
  const cors =
    !corsEnv || corsEnv === "true"
      ? { origin: true, methods: ["GET", "POST", "PATCH", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] }
      : corsEnv === "none"
        ? false
        : { origin: corsEnv.split(",").map((s) => s.trim()).filter(Boolean), methods: ["GET", "POST", "PATCH", "OPTIONS"], allowedHeaders: ["Content-Type", "Authorization"] };
  // Structured JSON logs (KYG_LOG_FORMAT=text opts out). The access log, trace
  // context and Prometheus metrics middleware live in AppModule.configure so the
  // e2e suite exercises the exact same wiring as production.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { cors, logger: new JsonLogger() });
  // Security headers; CSP is disabled because the frontend is served separately by the
  // static host/dev server (enable a strict CSP there, not on the API).
  app.use(helmet({ contentSecurityPolicy: false }));
  app.setGlobalPrefix("api");
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  const port = Number(process.env.PORT ?? process.argv[2] ?? 4000);
  await app.listen(port, "0.0.0.0");
  writeLog("info", "api listening", { port, health: `http://0.0.0.0:${port}/api/health`, metrics: `http://0.0.0.0:${port}/api/metrics` });
}

void bootstrap();
