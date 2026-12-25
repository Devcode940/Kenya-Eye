// Vercel serverless entry: one Nest app per lambda instance, initialised once
// (migrations + seeder run inside app.init()) and then reused for every
// request. The express instance IS a (req, res) listener, so no adapter
// shim is needed — Vercel's Node runtime hands us plain http req/res.
import type { Express } from "express";
import { createNestApp } from "./app-factory";

let listener: Promise<Express> | null = null;

/** Express request listener for this lambda instance (created lazily). */
export function getListener(): Promise<Express> {
  listener ??= (async () => {
    const app = await createNestApp();
    await app.init(); // runs onModuleInit: migrations, seeder, metrics
    return app.getHttpAdapter().getInstance() as Express;
  })();
  return listener;
}
