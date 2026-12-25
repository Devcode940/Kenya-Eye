import "reflect-metadata";
import { existsSync } from "node:fs";
import { join } from "node:path";

// Load the repo-root .env (server-side secrets: ADMIN_PASSWORD_HASH, JWT_SECRET,
// SUPABASE_*, GEMINI_*, KYG_*) before anything reads process.env. No parser
// needed — Node ≥20.6 does it natively. On Vercel the platform injects env
// vars directly and this file does not exist.
const rootEnv = join(__dirname, "..", "..", ".env");
if (existsSync(rootEnv)) {
  try {
    process.loadEnvFile(rootEnv);
  } catch (err) {
    console.warn(`could not parse ${rootEnv}:`, err);
  }
}

// Imported after the env load so AppModule never sees a half-loaded environment.
import { createNestApp } from "./app-factory";
import { writeLog } from "./observability";

async function bootstrap() {
  // Structured JSON logs (KYG_LOG_FORMAT=text opts out). The access log, trace
  // context and Prometheus metrics middleware live in AppModule.configure so the
  // e2e suite exercises the exact same wiring as production. All app shaping
  // (CORS, helmet, /api prefix, validation pipe) lives in app-factory.ts and is
  // shared with the Vercel serverless entry.
  const app = await createNestApp();
  const port = Number(process.env.PORT ?? process.argv[2] ?? 4000);
  await app.listen(port, "0.0.0.0");
  writeLog("info", "api listening", { port, health: `http://0.0.0.0:${port}/api/health`, metrics: `http://0.0.0.0:${port}/api/metrics` });
}

void bootstrap();
