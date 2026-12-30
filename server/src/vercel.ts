// Vercel serverless entry: one Nest app per lambda instance, initialised once
// (migrations + seeder run inside app.init()) and then reused for every
// request. The Express instance is a (req, res) listener; the shared entry
// point preserves the signed Paystack webhook stream before handing it over.
import type { Express } from "express";
import { createNestApp } from "./app-factory";
import {
  preservePaystackWebhookBody,
  type VercelRequest,
  type VercelResponse,
} from "./vercel-raw-body";

let listener: Promise<Express> | null = null;

/** Express request listener for this lambda instance (created lazily). */
export function getListener(): Promise<Express> {
  if (listener) return listener;

  const pending = (async () => {
    const app = await createNestApp();
    try {
      await app.init(); // runs onModuleInit: migrations, seeder, metrics
      return app.getHttpAdapter().getInstance() as Express;
    } catch (error) {
      // Do not retain a rejected initialization promise in a warm lambda.
      // Close partially initialized resources before allowing a later retry.
      await app.close().catch(() => undefined);
      throw error;
    }
  })();

  listener = pending;
  void pending.catch(() => {
    if (listener === pending) listener = null;
  });
  return pending;
}

/**
 * Shared Vercel entry point. Only the signed Paystack webhook needs its stream
 * captured before Express; all other requests continue through unchanged.
 */
export async function handleVercelRequest(req: VercelRequest, res: VercelResponse): Promise<void> {
  try {
    await preservePaystackWebhookBody(req);
  } catch {
    // Fail closed: a parsed/reserialized body is not a valid signature input.
    res.statusCode = 400;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ message: "Paystack webhook raw body could not be read" }));
    return;
  }
  const expressListener = await getListener();
  expressListener(req, res);
}
