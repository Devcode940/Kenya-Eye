import { readJsonBounded } from "../http/bounded-json";
import { BadGatewayException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";

export interface PaystackConfig {
  baseUrl: string;
  secretKey: string;
  publicKey: string;
  callbackUrl: string | null;
}

export interface PaystackInitialization {
  accessCode: string;
  reference: string;
  authorizationUrl: string;
  publicKey: string;
}

export interface PaystackVerification {
  status: number;
  data: Record<string, unknown>;
}

const REQUEST_TIMEOUT_MS = 15_000;
const WEBHOOK_TOLERANCE_SECONDS = 300;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ServiceUnavailableException(`Google Pay is not configured: ${name} is required.`);
  return value;
}

function safeUrl(value: string, name: string, allowLocalHttp: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ServiceUnavailableException(`Google Pay is not configured: ${name} is not a valid URL.`);
  }
  const localHttp = allowLocalHttp && parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1");
  if (parsed.protocol !== "https:" && !localHttp) {
    throw new ServiceUnavailableException(`Google Pay is not configured: ${name} must use HTTPS.`);
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new ServiceUnavailableException(`Google Pay is not configured: ${name} must not contain credentials or a fragment.`);
  }
  return value.replace(/\/$/, "");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function safeEqualHex(expected: Buffer, value: string): boolean {
  if (!/^[0-9a-f]{128}$/.test(value)) return false;
  const received = Buffer.from(value, "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

/**
 * Verify Paystack's current Paystack-Signature header against the exact raw
 * request bytes. Rotation can produce multiple v1 signatures; any one valid
 * signature is enough. The timestamp prevents replay outside the allowed window.
 */
export function verifyPaystackSignature(
  rawBody: Buffer,
  header: string | undefined,
  secrets: string[],
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (!Buffer.isBuffer(rawBody) || !header || secrets.length === 0) return false;
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const equals = part.indexOf("=");
    if (equals < 0) continue;
    const key = part.slice(0, equals).trim();
    const value = part.slice(equals + 1).trim();
    if (key === "t") {
      if (timestamp !== null || !/^\d+$/.test(value)) return false;
      const parsed = Number(value);
      if (!Number.isSafeInteger(parsed)) return false;
      timestamp = parsed;
    } else if (key === "v1") {
      const colon = value.indexOf(":");
      if (colon <= 0) continue;
      const keyId = value.slice(0, colon);
      const signature = value.slice(colon + 1);
      if (keyId && /^[0-9a-f]{128}$/.test(signature)) signatures.push(signature);
    }
  }
  if (timestamp === null || signatures.length === 0 || Math.abs(now - timestamp) > WEBHOOK_TOLERANCE_SECONDS) {
    return false;
  }
  for (const secret of secrets) {
    const expected = createHmac("sha512", secret).update(`${timestamp}.`).update(rawBody).digest();
    if (signatures.some((signature) => safeEqualHex(expected, signature))) return true;
  }
  return false;
}

/** Verify the legacy X-Paystack-Signature header using the API secret key. */
export function verifyLegacyPaystackSignature(rawBody: Buffer, header: string | undefined, secret: string): boolean {
  if (!Buffer.isBuffer(rawBody) || !header || !secret) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest();
  return safeEqualHex(expected, header.trim());
}

/** Validate the browser checkout destination returned by Paystack. */
function validateCheckoutUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const allowedHosts = process.env.NODE_ENV === "test"
      ? new Set(["checkout.paystack.com", "checkout.paystack.test"])
      : new Set(["checkout.paystack.com"]);
    if (
      url.protocol !== "https:" ||
      !allowedHosts.has(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Server-only Paystack transport. Public keys are returned; secret keys never are. */
@Injectable()
export class PaystackGateway {
  config(): PaystackConfig {
    const secretKey = requiredEnv("PAYSTACK_SECRET_KEY");
    const publicKey = requiredEnv("PAYSTACK_PUBLIC_KEY");
    const secretMode = /^sk_(test|live)_/.exec(secretKey)?.[1];
    const publicMode = /^pk_(test|live)_/.exec(publicKey)?.[1];
    if (!secretMode || !publicMode || secretMode !== publicMode) {
      throw new ServiceUnavailableException("Google Pay is not configured: Paystack public and secret keys must use the same test/live mode.");
    }
    const production = process.env.NODE_ENV === "production";
    const baseUrl = safeUrl(
      process.env.PAYSTACK_BASE_URL?.trim() || "https://api.paystack.co",
      "PAYSTACK_BASE_URL",
      !production,
    );
    const callbackValue = process.env.PAYSTACK_CALLBACK_URL?.trim();
    return {
      baseUrl,
      secretKey,
      publicKey,
      callbackUrl: callbackValue ? safeUrl(callbackValue, "PAYSTACK_CALLBACK_URL", false) : null,
    };
  }

  assertConfigured(): PaystackConfig {
    return this.config();
  }

  async initialize(input: {
    email: string;
    amountMinor: number;
    reference: string;
    subscriptionId: string;
    citizenId: string;
    accountReference: string;
  }): Promise<PaystackInitialization> {
    const cfg = this.config();
    const response = await this.request(cfg, "/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.secretKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: input.email,
        amount: input.amountMinor,
        currency: "KES",
        reference: input.reference,
        channels: ["card", "google_pay"],
        metadata: JSON.stringify({
          supporter_subscription_id: input.subscriptionId,
          citizen_id: input.citizenId,
          account_reference: input.accountReference,
          payment_method: "paystack",
        }),
        ...(cfg.callbackUrl ? { callback_url: cfg.callbackUrl } : {}),
      }),
    });
    const envelope = asRecord(response.body);
    const data = asRecord(envelope?.data);
    const accessCode = typeof data?.access_code === "string" ? data.access_code : null;
    const reference = typeof data?.reference === "string" ? data.reference : null;
    const rawAuthorizationUrl = typeof data?.authorization_url === "string" ? data.authorization_url : null;
    const authorizationUrl = rawAuthorizationUrl ? validateCheckoutUrl(rawAuthorizationUrl) : null;
    if (
      response.status < 200 || response.status >= 300 || envelope?.status !== true ||
      !accessCode || reference !== input.reference || !authorizationUrl
    ) {
      throw new BadGatewayException("Paystack did not initialize a trusted card checkout; no payment was confirmed.");
    }
    return { accessCode, reference, authorizationUrl, publicKey: cfg.publicKey };
  }

  async verify(reference: string): Promise<PaystackVerification> {
    const cfg = this.config();
    const response = await this.request(cfg, `/transaction/verify/${encodeURIComponent(reference)}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${cfg.secretKey}`, Accept: "application/json" },
    });
    const envelope = asRecord(response.body);
    const data = asRecord(envelope?.data);
    if (response.status < 200 || response.status >= 300 || envelope?.status !== true || !data) {
      throw new BadGatewayException("Paystack could not verify the card payment.");
    }
    return { status: response.status, data };
  }

  /** Verify either the current signed webhook or Paystack's legacy signature. */
  verifyWebhook(rawBody: Buffer, signature?: string, legacySignature?: string): boolean {
    const secretKey = requiredEnv("PAYSTACK_SECRET_KEY");
    const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET?.trim();
    if (signature && webhookSecret && verifyPaystackSignature(rawBody, signature, [webhookSecret])) return true;
    return verifyLegacyPaystackSignature(rawBody, legacySignature, secretKey);
  }

  private async request(
    cfg: PaystackConfig,
    path: string,
    init: RequestInit,
  ): Promise<{ status: number; body: unknown }> {
    let response: Response;
    try {
      response = await fetch(`${cfg.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch {
      throw new BadGatewayException("Paystack is unavailable; no payment was confirmed.");
    }
    const body: unknown = await readJsonBounded(response, 512 * 1024).catch(() => null);
    return { status: response.status, body };
  }
}
