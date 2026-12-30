import { BadRequestException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { DatabaseService } from "../database.service";
import { DarajaGateway, type DarajaQueryResult } from "./daraja.gateway";
import {
  FREE_ENTITLEMENT,
  addCalendarMonths,
  normalizePhoneNumber,
  normalizePlanId,
  parseDarajaTransactionDate,
  parseKesMinor,
  planFor,
  presentMoney,
  type SupporterEntitlement,
  type SupporterStatus,
  type SupporterSubscriptionRow,
} from "./supporter.types";

export interface InitiateSupporterInput {
  plan: string;
  phoneNumber: string;
}

export interface StkCallback {
  merchantRequestId: string;
  checkoutRequestId: string;
  resultCode: number;
  resultDesc: string;
  metadata: Map<string, unknown>;
}

export interface CallbackResult {
  accepted: boolean;
  activated: boolean;
  status: SupporterStatus | "unknown";
  reason?: string;
}

interface SuccessfulMetadata {
  amountMinor: number;
  receipt: string;
  phoneNumber: string;
  gatewayTransactionAt: string | null;
}

/** Parse the small, fixed Daraja STK callback envelope without trusting metadata names. */
export function parseStkCallback(body: unknown): StkCallback {
  if (!isRecord(body) || !isRecord(body.Body) || !isRecord(body.Body.stkCallback)) {
    throw new BadRequestException("invalid M-Pesa STK callback");
  }
  const callback = body.Body.stkCallback as Record<string, unknown>;
  const merchantRequestId = requiredCallbackString(callback.MerchantRequestID, "MerchantRequestID", 128);
  const checkoutRequestId = requiredCallbackString(callback.CheckoutRequestID, "CheckoutRequestID", 256);
  const resultCode = parseResultCode(callback.ResultCode);
  if (resultCode == null) throw new BadRequestException("invalid M-Pesa ResultCode");
  const resultDesc = typeof callback.ResultDesc === "string" ? callback.ResultDesc.slice(0, 1024) : "";
  const metadata = new Map<string, unknown>();
  if (callback.CallbackMetadata != null) {
    if (!isRecord(callback.CallbackMetadata) || !Array.isArray(callback.CallbackMetadata.Item)) {
      throw new BadRequestException("invalid M-Pesa callback metadata");
    }
    for (const item of callback.CallbackMetadata.Item) {
      if (!isRecord(item) || typeof item.Name !== "string" || !item.Name) {
        throw new BadRequestException("invalid M-Pesa callback metadata item");
      }
      if (metadata.has(item.Name)) throw new BadRequestException("duplicate M-Pesa callback metadata item");
      metadata.set(item.Name, item.Value);
    }
  }
  return { merchantRequestId, checkoutRequestId, resultCode, resultDesc, metadata };
}

function requiredCallbackString(value: unknown, name: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new BadRequestException(`invalid M-Pesa ${name}`);
  }
  return value.trim();
}

function parseResultCode(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" && /^\d{1,10}$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

@Injectable()
export class SupporterService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SupporterService.name);
  private expiryTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: DarajaGateway,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.expireDue();
    this.expiryTimer = setInterval(() => {
      void this.expireDue().catch((error) => {
        this.logger.warn(`Supporter expiry sweep failed: ${error instanceof Error ? error.message : "unknown error"}`);
      });
    }, 60_000);
    this.expiryTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.expiryTimer) clearInterval(this.expiryTimer);
    this.expiryTimer = null;
  }

  /** Create a real pending attempt, then send the STK Push. Never mark it paid here. */
  async initiate(citizenId: string, input: InitiateSupporterInput) {
    const planId = normalizePlanId(input.plan);
    if (!planId) throw new BadRequestException("plan must be three_month or one_year");
    const phoneNumber = normalizePhoneNumber(input.phoneNumber);
    if (!phoneNumber) throw new BadRequestException("phoneNumber must be a valid Kenyan mobile number");
    // Check configuration before creating even a failed local attempt.
    this.gateway.assertConfigured();
    const plan = planFor(planId);
    const id = randomUUID();
    const now = new Date().toISOString();
    const accountReference = `KE${id.replace(/-/g, "").slice(0, 10)}`;
    await this.db.execute(
      `INSERT INTO supporter_subscriptions
        (id, citizen_id, plan, plan_amount_minor, currency, status, phone_number,
         account_reference, initiated_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,'KES','pending',$5,$6,$7,$8,$9)`,
      [id, citizenId, planId, plan.amountMinor, phoneNumber, accountReference, now, now, now],
    );

    let accepted;
    try {
      accepted = await this.gateway.stkPush({ plan, phoneNumber, accountReference });
    } catch (error) {
      await this.db.execute(
        "UPDATE supporter_subscriptions SET status = 'failed', failure_reason = $1, updated_at = $2 WHERE id = $3 AND status = 'pending'",
        ["STK Push was not accepted", new Date().toISOString(), id],
      );
      throw error;
    }

    await this.db.execute(
      `UPDATE supporter_subscriptions
          SET gateway_reference = $1, merchant_request_id = $2, updated_at = $3
        WHERE id = $4 AND status = 'pending' AND gateway_reference IS NULL`,
      [accepted.checkoutRequestId, accepted.merchantRequestId, new Date().toISOString(), id],
    );
    const row = await this.db.queryOne<SupporterSubscriptionRow>(
      "SELECT * FROM supporter_subscriptions WHERE id = $1",
      [id],
    );
    if (!row) throw new Error("supporter attempt disappeared after STK Push");
    return this.presentInitiation(row);
  }

  /**
   * Process a Daraja callback. Daraja STK callbacks are not signed, so a
   * successful activation requires both the stored checkout binding and a
   * successful authenticated STK Query. No client-supplied confirmation route
   * exists.
   */
  async handleCallback(body: unknown): Promise<CallbackResult> {
    const callback = parseStkCallback(body);
    const row = await this.findByGatewayReference(callback.checkoutRequestId);
    if (!row) {
      this.logger.warn(`M-Pesa callback has no matching pending attempt: ${callback.checkoutRequestId}`);
      return { accepted: false, activated: false, status: "unknown", reason: "unknown checkout" };
    }
    if (row.status !== "pending") {
      // Replayed callbacks are idempotent, including after expiry.
      return { accepted: true, activated: false, status: row.status };
    }
    if (row.merchant_request_id !== callback.merchantRequestId) {
      this.logger.warn(`M-Pesa callback merchant reference mismatch: ${callback.checkoutRequestId}`);
      return { accepted: false, activated: false, status: row.status, reason: "merchant mismatch" };
    }

    let successful: SuccessfulMetadata | null = null;
    if (callback.resultCode === 0) {
      successful = this.readSuccessfulMetadata(row, callback);
      if (!successful) {
        this.logger.warn(`M-Pesa success callback failed binding checks: ${callback.checkoutRequestId}`);
        return { accepted: false, activated: false, status: row.status, reason: "callback binding" };
      }
    }

    let queryResult: DarajaQueryResult;
    try {
      queryResult = await this.gateway.query(callback.checkoutRequestId);
    } catch (error) {
      this.logger.warn(`M-Pesa STK Query unavailable for ${callback.checkoutRequestId}: ${error instanceof Error ? error.message : "unknown error"}`);
      return { accepted: true, activated: false, status: row.status, reason: "verification pending" };
    }
    const query = queryResult.body;
    const verification = this.readQueryVerification(row, query, queryResult.status);
    if (verification === "pending" || verification === "unverified") {
      return { accepted: true, activated: false, status: row.status, reason: "verification pending" };
    }

    if (verification === "success") {
      if (callback.resultCode !== 0 || !successful) {
        this.logger.warn(`M-Pesa callback/query result mismatch: ${callback.checkoutRequestId}`);
        return { accepted: false, activated: false, status: row.status, reason: "result mismatch" };
      }
      return this.confirm(row, successful);
    }

    if (callback.resultCode === 0) {
      this.logger.warn(`M-Pesa callback/query failure mismatch: ${callback.checkoutRequestId}`);
      return { accepted: false, activated: false, status: row.status, reason: "result mismatch" };
    }
    const failedAt = new Date().toISOString();
    const queryCode = parseResultCode(query.ResultCode) ?? callback.resultCode;
    await this.db.execute(
      `UPDATE supporter_subscriptions
          SET status = 'failed', failure_reason = $1, updated_at = $2
        WHERE gateway_reference = $3 AND status = 'pending' AND confirmed_at IS NULL`,
      [`M-Pesa result ${queryCode}`, failedAt, row.gateway_reference],
    );
    const current = await this.findByGatewayReference(row.gateway_reference!);
    return { accepted: true, activated: false, status: current?.status ?? "failed" };
  }

  /** Lazily revoke expired rows on every entitlement/owner/status read. */
  async expireDue(now = new Date()): Promise<void> {
    const timestamp = now.toISOString();
    // Avoid exporting/persisting the whole SQLite database on every AI request
    // when there is nothing to expire. The entitlement query also checks expiry.
    const due = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM supporter_subscriptions
        WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= $1
        LIMIT 1`,
      [timestamp],
    );
    if (!due) return;
    await this.db.execute(
      `UPDATE supporter_subscriptions
          SET status = 'expired', updated_at = $1
        WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= $2`,
      [timestamp, timestamp],
    );
  }

  async entitlement(citizenId: string, now = new Date()): Promise<SupporterEntitlement> {
    await this.expireDue(now);
    const timestamp = now.toISOString();
    const row = await this.db.queryOne<SupporterSubscriptionRow>(
      `SELECT * FROM supporter_subscriptions
        WHERE citizen_id = $1 AND status = 'active' AND expires_at > $2
        ORDER BY expires_at DESC, confirmed_at DESC, id DESC
        LIMIT 1`,
      [citizenId, timestamp],
    );
    if (!row?.confirmed_at || !row.expires_at) return { ...FREE_ENTITLEMENT };
    return {
      active: true,
      plan: row.plan,
      subscriptionId: row.id,
      confirmedAt: row.confirmed_at,
      expiresAt: row.expires_at,
    };
  }

  async statusForUser(citizenId: string, now = new Date()) {
    // entitlement() performs the expiry sweep before this history read.
    const entitlement = await this.entitlement(citizenId, now);
    const rows = await this.db.query<SupporterSubscriptionRow>(
      "SELECT * FROM supporter_subscriptions WHERE citizen_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50",
      [citizenId],
    );
    return { entitlement, subscriptions: rows.map((row) => this.presentSubscription(row)) };
  }

  /** Owner-only aggregates. Expired confirmed rows still count toward fund balances. */
  async ownerOverview(now = new Date()) {
    await this.expireDue(now);
    const timestamp = now.toISOString();
    const [serviceFund, ownerProfit, active] = await Promise.all([
      this.db.queryOne<{ total: number | string }>(
        `SELECT COALESCE(SUM(service_fund_minor), 0) AS total
           FROM supporter_subscriptions
          WHERE status IN ('active','expired') AND confirmed_at IS NOT NULL`,
      ),
      this.db.queryOne<{ total: number | string }>(
        `SELECT COALESCE(SUM(owner_profit_minor), 0) AS total
           FROM supporter_subscriptions
          WHERE status IN ('active','expired') AND confirmed_at IS NOT NULL`,
      ),
      this.db.query<SupporterSubscriptionRow>(
        `SELECT * FROM supporter_subscriptions
          WHERE status = 'active' AND expires_at > $1
          ORDER BY expires_at DESC, confirmed_at DESC, id DESC`,
        [timestamp],
      ),
    ]);
    const serviceMinor = Number(serviceFund?.total ?? 0);
    const ownerMinor = Number(ownerProfit?.total ?? 0);
    return {
      serviceFundBalance: presentMoney(serviceMinor),
      ownerProfitBalance: presentMoney(ownerMinor),
      serviceFundBalanceKes: serviceMinor / 100,
      ownerProfitBalanceKes: ownerMinor / 100,
      activeSubscriptions: {
        count: active.length,
        items: active.map((row) => this.presentOwnerSubscription(row)),
      },
    };
  }

  private async findByGatewayReference(reference: string): Promise<SupporterSubscriptionRow | undefined> {
    return this.db.queryOne<SupporterSubscriptionRow>(
      "SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1",
      [reference],
    );
  }

  private readSuccessfulMetadata(row: SupporterSubscriptionRow, callback: StkCallback): SuccessfulMetadata | null {
    const amountMinor = parseKesMinor(callback.metadata.get("Amount"));
    if (amountMinor == null || amountMinor !== row.plan_amount_minor) return null;
    const receiptValue = callback.metadata.get("MpesaReceiptNumber");
    if (typeof receiptValue !== "string") return null;
    const receipt = receiptValue.trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(receipt)) return null;
    const phoneValue = callback.metadata.get("PhoneNumber");
    if (typeof phoneValue !== "string" && typeof phoneValue !== "number") return null;
    const phoneNumber = normalizePhoneNumber(String(phoneValue));
    if (!phoneNumber || phoneNumber !== row.phone_number) return null;
    const rawTransactionDate = callback.metadata.get("TransactionDate");
    const gatewayTransactionAt = rawTransactionDate == null ? null : parseDarajaTransactionDate(rawTransactionDate);
    if (rawTransactionDate != null && !gatewayTransactionAt) return null;
    return { amountMinor, receipt, phoneNumber, gatewayTransactionAt };
  }

  /** Return final only when the authenticated query matches our original request. */
  private readQueryVerification(
    row: SupporterSubscriptionRow,
    query: Record<string, unknown>,
    httpStatus: number,
  ): "success" | "failed" | "pending" | "unverified" {
    if (httpStatus < 200 || httpStatus >= 300) {
      return query.errorCode || query.errorMessage ? "pending" : "unverified";
    }
    if (query.CheckoutRequestID !== row.gateway_reference) return "unverified";
    if (typeof row.merchant_request_id !== "string" || query.MerchantRequestID !== row.merchant_request_id) return "unverified";
    const responseCode = query.ResponseCode == null ? null : String(query.ResponseCode);
    const resultCode = parseResultCode(query.ResultCode);
    if (resultCode == null) {
      // 500.001.1001 and similar responses mean still processing, not failed.
      return query.errorCode || query.errorMessage ? "pending" : "unverified";
    }
    // Query ResponseCode acknowledges the API call; ResultCode is the payment result.
    if (responseCode !== "0") return "unverified";
    return resultCode === 0 ? "success" : "failed";
  }

  private async confirm(row: SupporterSubscriptionRow, metadata: SuccessfulMetadata): Promise<CallbackResult> {
    const existingReceipt = await this.db.queryOne<{ id: string }>(
      "SELECT id FROM supporter_subscriptions WHERE mpesa_receipt_number = $1",
      [metadata.receipt],
    );
    if (existingReceipt && existingReceipt.id !== row.id) {
      this.logger.warn(`M-Pesa receipt reuse rejected for ${row.gateway_reference}`);
      return { accepted: false, activated: false, status: row.status, reason: "duplicate receipt" };
    }

    const confirmedAt = new Date().toISOString();
    const plan = planFor(row.plan);
    const expiresAt = addCalendarMonths(confirmedAt, plan.months);
    // Integer arithmetic is exact for both plan prices: 60/40, never a merged pool.
    const serviceFundMinor = (row.plan_amount_minor * 60) / 100;
    const ownerProfitMinor = row.plan_amount_minor - serviceFundMinor;
    if (!Number.isInteger(serviceFundMinor) || !Number.isInteger(ownerProfitMinor)) {
      throw new Error("supporter plan does not have an exact cent split");
    }
    try {
      await this.db.execute(
        `UPDATE supporter_subscriptions
            SET status = 'active', amount_paid_minor = $1, service_fund_minor = $2,
                owner_profit_minor = $3, mpesa_receipt_number = $4,
                gateway_transaction_at = $5, confirmed_at = $6, expires_at = $7,
                failure_reason = NULL, updated_at = $8
          WHERE gateway_reference = $9 AND status = 'pending' AND confirmed_at IS NULL`,
        [
          metadata.amountMinor,
          serviceFundMinor,
          ownerProfitMinor,
          metadata.receipt,
          metadata.gatewayTransactionAt,
          confirmedAt,
          expiresAt,
          confirmedAt,
          row.gateway_reference,
        ],
      );
      const current = await this.findByGatewayReference(row.gateway_reference!);
      const activated = current?.status === "active" && current.confirmed_at === confirmedAt &&
        current.mpesa_receipt_number === metadata.receipt;
      return { accepted: true, activated, status: current?.status ?? row.status };
    } catch (error) {
      // The unique receipt index is the final race-safe guard. Do not retry a
      // second split or activate another row when a receipt was already used.
      this.logger.warn(`M-Pesa confirmation was not committed for ${row.gateway_reference}: ${error instanceof Error ? error.message : "unknown error"}`);
      return { accepted: false, activated: false, status: row.status, reason: "confirmation conflict" };
    }
  }

  private presentInitiation(row: SupporterSubscriptionRow) {
    return {
      id: row.id,
      plan: row.plan,
      status: row.status,
      planAmount: presentMoney(row.plan_amount_minor),
      gatewayReference: row.gateway_reference,
      checkoutRequestId: row.gateway_reference,
      merchantRequestId: row.merchant_request_id,
      initiatedAt: row.initiated_at,
      message: row.status === "pending" ? "Check your phone for the M-Pesa prompt." : "Payment attempt updated.",
    };
  }

  private presentSubscription(row: SupporterSubscriptionRow, includeAccounting = false) {
    return {
      id: row.id,
      plan: row.plan,
      status: row.status,
      planAmount: presentMoney(row.plan_amount_minor),
      amountPaid: row.amount_paid_minor == null ? null : presentMoney(row.amount_paid_minor),
      // Fund portions are owner accounting, not subscriber-facing data.
      ...(includeAccounting ? {
        serviceFund: row.service_fund_minor == null ? null : presentMoney(row.service_fund_minor),
        ownerProfit: row.owner_profit_minor == null ? null : presentMoney(row.owner_profit_minor),
      } : {}),
      gatewayReference: row.gateway_reference,
      mpesaReceiptNumber: row.mpesa_receipt_number,
      initiatedAt: row.initiated_at,
      confirmedAt: row.confirmed_at,
      expiresAt: row.expires_at,
      gatewayTransactionAt: row.gateway_transaction_at,
      failureReason: row.failure_reason,
    };
  }

  private presentOwnerSubscription(row: SupporterSubscriptionRow) {
    return {
      ...this.presentSubscription(row, true),
      citizenId: row.citizen_id,
      // Deliberately no phone number in the owner aggregate response.
    };
  }
}

