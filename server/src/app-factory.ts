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
  // Production CORS is deny-by-default. Configure an exact comma-separated
  // origin allowlist, or explicitly use "none" for a same-origin deployment.
  // Never reflect arbitrary Origin headers or accept wildcard/path entries.
  const corsEnv = process.env.KYG_CORS_ORIGIN?.trim();
  const production = process.env.NODE_ENV === "production";
  if (production && (!corsEnv || corsEnv.toLowerCase() === "true")) {
    throw new Error("KYG_CORS_ORIGIN must be an explicit origin allowlist or 'none' in production");
  }
  const cors =
    corsEnv?.toLowerCase() === "none"
      ? false
      : (() => {
          const configured = corsEnv
            ? corsEnv.split(",").map((value) => value.trim())
            : ["http://localhost:5173", "http://127.0.0.1:5173"];
          if (configured.length === 0 || configured.some((value) => !value || value.includes("*"))) {
            throw new Error("KYG_CORS_ORIGIN contains an empty or wildcard origin");
          }
          const origins = configured.map((value) => {
            let parsed: URL;
            try {
              parsed = new URL(value);
            } catch {
              throw new Error("KYG_CORS_ORIGIN contains an invalid URL origin");
            }
            if (
              !["http:", "https:"].includes(parsed.protocol) ||
              parsed.origin !== value ||
              parsed.username ||
              parsed.password ||
              parsed.pathname !== "/" ||
              parsed.search ||
              parsed.hash
            ) {
              throw new Error("KYG_CORS_ORIGIN entries must be exact http(s) origins without paths or credentials");
            }
            return parsed.origin;
          });
          return {
            origin: origins,
            methods: ["GET", "POST", "PATCH", "OPTIONS"],
            allowedHeaders: ["Content-Type", "Authorization"],
            credentials: false,
            exposedHeaders: ["X-Total-Count", "X-Limit", "X-Offset"],
            maxAge: 600,
          };
        })();

  // Retain exact JSON bytes for payment callbacks in both runtimes. Daraja STK
  // callbacks are not signed, so their raw body is an audit aid only; activation
  // still requires STK Query. Paystack webhooks additionally require HMAC
  // verification over these exact bytes before any event is processed. The
  // Vercel entry points additionally preserve that stream before Express parsing.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    cors,
    logger: new JsonLogger(),
    rawBody: true,
  });
  // Nest throttling uses Express req.ip. Trust only the configured number of
  // reverse-proxy hops so Vercel/ingress client IPs are used without blindly
  // trusting arbitrary X-Forwarded-For chains.
  const proxyHopsRaw = process.env.KYG_TRUST_PROXY_HOPS;
  const proxyHops = proxyHopsRaw == null || proxyHopsRaw.trim() === ""
    ? (production ? 1 : 0)
    : Number(proxyHopsRaw);
  if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 5) {
    throw new Error("KYG_TRUST_PROXY_HOPS must be an integer between 0 and 5");
  }
  app.set("trust proxy", proxyHops);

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
