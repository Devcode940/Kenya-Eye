import { readJsonBounded } from "../http/bounded-json";
import { BadGatewayException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { SupporterPlan } from "./supporter.types";

export interface DarajaConfig {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  callbackUrl: string;
  transactionType: "CustomerPayBillOnline" | "CustomerBuyGoodsOnline";
  partyB: string;
}

export interface DarajaStkAccepted {
  merchantRequestId: string;
  checkoutRequestId: string;
}

export type DarajaQueryResponse = Record<string, unknown>;
export interface DarajaQueryResult {
  status: number;
  body: DarajaQueryResponse;
}

const REQUEST_TIMEOUT_MS = 15_000;

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ServiceUnavailableException(`M-Pesa is not configured: ${name} is required.`);
  return value;
}

function safeUrl(value: string, name: string, allowLocalHttp: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ServiceUnavailableException(`M-Pesa is not configured: ${name} is not a valid URL.`);
  }
  const localHttp = allowLocalHttp && parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost" || parsed.hostname === "::1");
  if (parsed.protocol !== "https:" && !localHttp) {
    throw new ServiceUnavailableException(`M-Pesa is not configured: ${name} must use HTTPS.`);
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new ServiceUnavailableException(`M-Pesa is not configured: ${name} must not contain credentials or a fragment.`);
  }
  return value.replace(/\/$/, "");
}

/** Daraja timestamp is Africa/Nairobi wall time (UTC+3), not the server timezone. */
export function darajaTimestamp(date = new Date()): string {
  const eat = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  return eat.toISOString().replace(/[-:]/g, "").replace("T", "").slice(0, 14);
}

export function darajaPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`, "utf8").toString("base64");
}

/**
 * Server-only Daraja transport. No callback secret or consumer credential is
 * returned to a client. STK Push's ResponseCode means accepted, not paid.
 */
@Injectable()
export class DarajaGateway {
  private tokenCache: { baseUrl: string; consumerKey: string; token: string; expiresAt: number } | null = null;

  config(): DarajaConfig {
    const production = process.env.NODE_ENV === "production";
    const environment = process.env.MPESA_ENV?.trim().toLowerCase() || (production ? "production" : "sandbox");
    if (environment !== "sandbox" && environment !== "production") {
      throw new ServiceUnavailableException("M-Pesa is not configured: MPESA_ENV must be sandbox or production.");
    }
    const baseUrl = safeUrl(
      process.env.MPESA_BASE_URL?.trim() ||
        (environment === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke"),
      "MPESA_BASE_URL",
      !production,
    );
    const transactionType = process.env.MPESA_TRANSACTION_TYPE?.trim() || "CustomerPayBillOnline";
    if (transactionType !== "CustomerPayBillOnline" && transactionType !== "CustomerBuyGoodsOnline") {
      throw new ServiceUnavailableException("M-Pesa is not configured: unsupported MPESA_TRANSACTION_TYPE.");
    }
    const shortcode = requiredEnv("MPESA_SHORTCODE");
    if (!/^\d{5,7}$/.test(shortcode)) {
      throw new ServiceUnavailableException("M-Pesa is not configured: MPESA_SHORTCODE must be 5–7 digits.");
    }
    const callbackUrl = safeUrl(requiredEnv("MPESA_CALLBACK_URL"), "MPESA_CALLBACK_URL", false);
    const partyB = process.env.MPESA_PARTY_B?.trim() || shortcode;
    if (!/^\d{5,7}$/.test(partyB)) {
      throw new ServiceUnavailableException("M-Pesa is not configured: MPESA_PARTY_B must be 5–7 digits.");
    }
    return {
      baseUrl,
      consumerKey: requiredEnv("MPESA_CONSUMER_KEY"),
      consumerSecret: requiredEnv("MPESA_CONSUMER_SECRET"),
      shortcode,
      passkey: requiredEnv("MPESA_PASSKEY"),
      callbackUrl,
      transactionType,
      partyB,
    };
  }

  /** Fail before inserting a pending row when the gateway cannot be used. */
  assertConfigured(): DarajaConfig {
    return this.config();
  }

  async stkPush(input: {
    plan: SupporterPlan;
    phoneNumber: string;
    accountReference: string;
  }): Promise<DarajaStkAccepted> {
    const cfg = this.config();
    const timestamp = darajaTimestamp();
    const payload = {
      BusinessShortCode: cfg.shortcode,
      Password: darajaPassword(cfg.shortcode, cfg.passkey, timestamp),
      Timestamp: timestamp,
      TransactionType: cfg.transactionType,
      Amount: input.plan.amountMinor / 100,
      PartyA: input.phoneNumber,
      PartyB: cfg.partyB,
      PhoneNumber: input.phoneNumber,
      CallBackURL: cfg.callbackUrl,
      AccountReference: input.accountReference,
      TransactionDesc: input.plan.transactionDescription,
    };
    const token = await this.accessToken(cfg);
    const response = await this.request(cfg, "/mpesa/stkpush/v1/processrequest", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = asRecord(response.body);
    const responseCode = body?.ResponseCode == null ? null : String(body.ResponseCode);
    const merchantRequestId = typeof body?.MerchantRequestID === "string" ? body.MerchantRequestID : null;
    const checkoutRequestId = typeof body?.CheckoutRequestID === "string" ? body.CheckoutRequestID : null;
    if (response.status < 200 || response.status >= 300 || responseCode !== "0" || !merchantRequestId || !checkoutRequestId) {
      throw new BadGatewayException("M-Pesa did not accept the STK Push request; no payment was confirmed.");
    }
    return { merchantRequestId, checkoutRequestId };
  }

  /** Query is deliberately separate from STK Push acceptance. */
  async query(checkoutRequestId: string): Promise<DarajaQueryResult> {
    const cfg = this.config();
    const timestamp = darajaTimestamp();
    const token = await this.accessToken(cfg);
    const response = await this.request(cfg, "/mpesa/stkpushquery/v1/query", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        BusinessShortCode: cfg.shortcode,
        Password: darajaPassword(cfg.shortcode, cfg.passkey, timestamp),
        Timestamp: timestamp,
        CheckoutRequestID: checkoutRequestId,
      }),
    });
    const body = asRecord(response.body);
    if (!body) throw new BadGatewayException("M-Pesa returned an invalid STK Query response.");
    // Daraja can use HTTP 500 while a transaction is still being processed.
    // Return the parsed body so the ledger can distinguish pending from final.
    return { status: response.status, body };
  }

  private async accessToken(cfg: DarajaConfig): Promise<string> {
    const now = Date.now();
    if (this.tokenCache && this.tokenCache.baseUrl === cfg.baseUrl &&
        this.tokenCache.consumerKey === cfg.consumerKey && this.tokenCache.expiresAt > now + 30_000) {
      return this.tokenCache.token;
    }
    const response = await this.request(cfg, "/oauth/v1/generate?grant_type=client_credentials", {
      method: "GET",
      headers: {
        Authorization: `Basic ${Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`, "utf8").toString("base64")}`,
        Accept: "application/json",
      },
    });
    const body = asRecord(response.body);
    const token = typeof body?.access_token === "string" ? body.access_token : null;
    if (response.status < 200 || response.status >= 300 || !token) {
      throw new BadGatewayException("M-Pesa OAuth authentication failed.");
    }
    const expiresIn = Number(body?.expires_in ?? 3600);
    const lifetime = Number.isFinite(expiresIn) && expiresIn > 60 ? expiresIn : 3600;
    this.tokenCache = { baseUrl: cfg.baseUrl, consumerKey: cfg.consumerKey, token, expiresAt: now + lifetime * 1000 };
    return token;
  }

  private async request(
    cfg: DarajaConfig,
    path: string,
    init: RequestInit,
  ): Promise<{ status: number; body: unknown }> {
    let response: Response;
    try {
      response = await fetch(`${cfg.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch {
      throw new BadGatewayException("M-Pesa gateway is unavailable.");
    }
    const body: unknown = await readJsonBounded(response, 512 * 1024).catch(() => null);
    return { status: response.status, body };
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
