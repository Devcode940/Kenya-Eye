import type { Express } from "express";

/** The Express request shape used by the Vercel Node listener, plus Nest's raw body. */
export type VercelRequest = Parameters<Express>[0] & {
  rawBody?: Buffer;
  _body?: boolean;
};
export type VercelResponse = Parameters<Express>[1];

const PAYSTACK_WEBHOOK_PATH = "/api/supporter/paystack/webhook";
const READ_TIMEOUT_MS = 10_000;

function isPaystackWebhook(req: VercelRequest): boolean {
  if (req.method !== "POST") return false;
  try {
    return new URL(req.url ?? "/", "http://vercel.local").pathname === PAYSTACK_WEBHOOK_PATH;
  } catch {
    return false;
  }
}

function asBuffer(chunk: unknown): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (typeof chunk === "string") return Buffer.from(chunk);
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  throw new Error("Paystack webhook body contained a non-byte chunk");
}

async function readRawBody(req: VercelRequest): Promise<Buffer> {
  // Vercel can restore a consumed request's data with read()/on() overrides
  // while leaving readableEnded=true. Drain that restored buffer directly;
  // a genuinely consumed request has no bytes and is rejected below.
  if (req.readableEnded) {
    const chunks: Buffer[] = [];
    let chunk: unknown;
    while ((chunk = req.read()) != null) chunks.push(asBuffer(chunk));
    if (chunks.length === 0) throw new Error("Paystack webhook body stream is unavailable");
    return Buffer.concat(chunks);
  }

  // A live request is read through the same data/end interface Express uses.
  // The timeout also fails closed if a runtime leaves a consumed stream with
  // no end event instead of restoring its bytes.
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const timer = setTimeout(() => finish(new Error("Paystack webhook body read timed out")), READ_TIMEOUT_MS);

    function cleanup() {
      clearTimeout(timer);
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
    }

    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) {
        reject(error);
        return;
      }
      const body = Buffer.concat(chunks);
      if (body.length === 0) {
        reject(new Error("Paystack webhook body is empty"));
        return;
      }
      resolve(body);
    }

    function onData(chunk: unknown) {
      try {
        chunks.push(asBuffer(chunk));
      } catch (error) {
        finish(error instanceof Error ? error : new Error("invalid webhook chunk"));
      }
    }

    function onEnd() {
      finish();
    }

    function onError(error: unknown) {
      finish(error instanceof Error ? error : new Error("webhook stream error"));
    }

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });
}

/**
 * Vercel's Node helpers can expose a parsed body before an Express listener
 * runs. For this one signed endpoint, read the stream first and give Nest the
 * already-parsed value while retaining the exact bytes for HMAC verification.
 * Never fall back to JSON.stringify(req.body): that is not the signed payload.
 */
export async function preservePaystackWebhookBody(req: VercelRequest): Promise<void> {
  if (!isPaystackWebhook(req)) return;
  const rawBody = await readRawBody(req);

  let body: unknown = null;
  try {
    body = JSON.parse(rawBody.toString("utf8"));
  } catch {
    // The controller rejects a non-object body with 400. The raw bytes remain
    // available so signature verification can never be bypassed by parsing.
  }

  // Vercel's helper property is configurable and has a setter. defineProperty
  // also works for an ordinary Node request and avoids invoking a body getter.
  Object.defineProperty(req, "body", {
    value: body,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  req.rawBody = rawBody;
  // Prevent Express's JSON parser from trying to consume the stream again.
  req._body = true;
}
