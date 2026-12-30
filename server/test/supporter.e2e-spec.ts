import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server } from "node:http";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";

const tmp = mkdtempSync(join(tmpdir(), "kyg-supporter-"));
const envNames = [
  "KYG_DB_DRIVER", "KYG_DB_FILE", "KYG_UPLOAD_DIR", "JWT_SECRET", "ADMIN_PASSWORD_HASH",
  "KYG_RATING_HASH_SECRET", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "FIREBASE_SERVICE_ACCOUNT", "FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY",
  "MPESA_ENV", "MPESA_BASE_URL", "MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE",
  "MPESA_PASSKEY", "MPESA_CALLBACK_URL", "MPESA_TRANSACTION_TYPE", "MPESA_PARTY_B",
  "PAYSTACK_BASE_URL", "PAYSTACK_SECRET_KEY", "PAYSTACK_PUBLIC_KEY", "PAYSTACK_WEBHOOK_SECRET",
  "PAYSTACK_CALLBACK_URL", "NODE_ENV",
] as const;
const previousEnv = new Map<string, string | undefined>(envNames.map((name) => [name, process.env[name]]));
function setEnv(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
setEnv("KYG_DB_DRIVER", "sqlite");
setEnv("KYG_DB_FILE", join(tmp, "test.db"));
setEnv("KYG_UPLOAD_DIR", join(tmp, "uploads"));
setEnv("JWT_SECRET", "supporter-test-secret");
setEnv("NODE_ENV", "test");

import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { createNestApp } from "../src/app-factory";
import { hashPassword } from "../src/auth/scrypt";
import { DatabaseService } from "../src/database.service";
import { SupporterService } from "../src/supporter/supporter.service";
import { addCalendarMonths, type SupporterSubscriptionRow } from "../src/supporter/supporter.types";

const ADMIN_PASSWORD = "supporter-test-admin";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type QueryMode = "success" | "failure" | "pending" | "mismatch" | "unavailable";

describe("M-Pesa Supporter subscriptions (real app + local gateway)", () => {
  let app: INestApplication;
  let db: DatabaseService;
  let authAndDaraja: Server;
  let adminToken = "";
  let queryMode: QueryMode = "success";
  let nextCheckout = 0;
  const merchants = new Map<string, string>();
  const stkRequests: Array<Record<string, unknown>> = [];
  const paystackRequests: Array<Record<string, unknown>> = [];
  type PaystackMockTransaction = {
    id: number;
    reference: string;
    amount: number;
    currency: string;
    status: string;
    channel: string;
    customer: { email: string };
    metadata: string;
    receipt_number: string | null;
    paid_at: string | null;
  };
  const paystackTransactions = new Map<string, PaystackMockTransaction>();
  let nextPaystackId = 0;
  let paystackVerifyUnavailable = false;
  let paystackInitializeResponseLost = false;
  let paystackAuthorizationHost = "checkout.paystack.test";

  const citizen = (token: string) => ({
    Authorization: `Bearer ${token}`,
  });
  const postCallback = (body: object) => request(app.getHttpServer()).post("/api/supporter/mpesa/callback").send(body);
  const callbackBody = (
    checkoutRequestId: string,
    merchantRequestId: string,
    amount: number | string,
    receipt: string,
    resultCode = 0,
  ) => ({
    Body: {
      stkCallback: {
        MerchantRequestID: merchantRequestId,
        CheckoutRequestID: checkoutRequestId,
        ResultCode: resultCode,
        ResultDesc: resultCode === 0 ? "The service request is processed successfully." : "Request cancelled by the user",
        ...(resultCode === 0 ? {
          CallbackMetadata: {
            Item: [
              { Name: "Amount", Value: amount },
              { Name: "MpesaReceiptNumber", Value: receipt },
              { Name: "TransactionDate", Value: 20261106120000 },
              { Name: "PhoneNumber", Value: 254712345678 },
            ],
          },
        } : {}),
      },
    },
  });

  beforeAll(async () => {
    authAndDaraja = createServer((req, res) => {
      let raw = "";
      req.on("data", (chunk) => { raw += chunk; });
      req.on("end", () => {
        const url = new URL(req.url ?? "/", "http://gateway.test");
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (url.pathname === "/auth/v1/user") {
          const token = req.headers.authorization?.replace(/^Bearer /, "");
          const users: Record<string, { id: string; name: string }> = {
            "good-token": { id: "supporter-user", name: "Supporter User" },
            "free-token": { id: "free-user", name: "Free User" },
            "rate-token": { id: "rate-user", name: "Rate User" },
            "lost-token": { id: "lost-user", name: "Lost Response User" },
          };
          const user = token ? users[token] : undefined;
          if (user) return send(200, { id: user.id, email: `${user.id}@example.test`, user_metadata: { full_name: user.name } });
          return send(401, {});
        }
        if (url.pathname === "/transaction/initialize") {
          const payload = JSON.parse(raw || "{}") as Record<string, unknown>;
          paystackRequests.push(payload);
          if (typeof payload.reference !== "string" || typeof payload.amount !== "number" || typeof payload.email !== "string") {
            return send(400, { status: false, message: "invalid test initialization" });
          }
          const reference = payload.reference;
          const transaction: PaystackMockTransaction = {
            id: ++nextPaystackId,
            reference,
            amount: payload.amount,
            currency: typeof payload.currency === "string" ? payload.currency : "KES",
            status: "pending",
            channel: "card",
            customer: { email: payload.email },
            metadata: typeof payload.metadata === "string" ? payload.metadata : "",
            receipt_number: null,
            paid_at: null,
          };
          paystackTransactions.set(reference, transaction);
          if (paystackInitializeResponseLost) {
            // Simulate Paystack creating the transaction but the response being
            // lost before the browser receives its access code.
            res.destroy();
            return;
          }
          return send(200, {
            status: true,
            data: {
              access_code: `access-${reference}`,
              reference,
              authorization_url: `https://${paystackAuthorizationHost}/${reference}`,
            },
          });
        }
        if (url.pathname.startsWith("/transaction/verify/")) {
          if (paystackVerifyUnavailable) return send(500, { status: false, message: "temporary verification outage" });
          const reference = decodeURIComponent(url.pathname.slice("/transaction/verify/".length));
          const transaction = paystackTransactions.get(reference);
          if (!transaction) return send(404, { status: false, message: "not found" });
          return send(200, { status: true, data: transaction });
        }
        if (url.pathname === "/oauth/v1/generate") {
          return send(200, { access_token: "local-daraja-token", expires_in: 3600 });
        }
        if (url.pathname === "/mpesa/stkpush/v1/processrequest") {
          const payload = JSON.parse(raw || "{}") as Record<string, unknown>;
          stkRequests.push(payload);
          if (typeof payload.Amount !== "number") return send(400, {});
          const checkoutRequestId = `checkout-${++nextCheckout}`;
          const merchantRequestId = `merchant-${nextCheckout}`;
          merchants.set(checkoutRequestId, merchantRequestId);
          return send(200, {
            ResponseCode: "0",
            ResponseDescription: "Accepted",
            MerchantRequestID: merchantRequestId,
            CheckoutRequestID: checkoutRequestId,
            CustomerMessage: "Check your phone",
          });
        }
        if (url.pathname === "/mpesa/stkpushquery/v1/query") {
          const payload = JSON.parse(raw || "{}") as Record<string, unknown>;
          const checkout = String(payload.CheckoutRequestID ?? "");
          if (queryMode === "pending" || queryMode === "unavailable") {
            return send(500, { errorCode: "500.001.1001", errorMessage: "The transaction is being processed" });
          }
          const merchant = queryMode === "mismatch" ? "wrong-merchant" : merchants.get(checkout);
          return send(200, {
            ResponseCode: "0",
            ResponseDescription: "Accepted",
            MerchantRequestID: merchant,
            CheckoutRequestID: checkout,
            ResultCode: queryMode === "failure" ? "1032" : "0",
            ResultDesc: queryMode === "failure" ? "Request cancelled" : "Processed successfully",
          });
        }
        return send(404, {});
      });
    });
    await new Promise<void>((resolve) => authAndDaraja.listen(0, "127.0.0.1", resolve));
    const port = (authAndDaraja.address() as AddressInfo).port;
    setEnv("SUPABASE_URL", `http://127.0.0.1:${port}`);
    setEnv("SUPABASE_ANON_KEY", "test-anon-key");
    setEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
    setEnv("FIREBASE_SERVICE_ACCOUNT", undefined);
    setEnv("FIREBASE_PROJECT_ID", undefined);
    setEnv("FIREBASE_CLIENT_EMAIL", undefined);
    setEnv("FIREBASE_PRIVATE_KEY", undefined);
    setEnv("KYG_RATING_HASH_SECRET", "supporter-rating-secret-".padEnd(48, "x"));
    setEnv("ADMIN_PASSWORD_HASH", hashPassword(ADMIN_PASSWORD, Buffer.alloc(16, 12)));
    setEnv("MPESA_ENV", "sandbox");
    setEnv("MPESA_BASE_URL", `http://127.0.0.1:${port}`);
    setEnv("MPESA_CONSUMER_KEY", "local-consumer-key");
    setEnv("MPESA_CONSUMER_SECRET", "local-consumer-secret");
    setEnv("MPESA_SHORTCODE", "174379");
    setEnv("MPESA_PASSKEY", "local-passkey");
    setEnv("MPESA_CALLBACK_URL", "https://payments.example.test/api/supporter/mpesa/callback");
    setEnv("MPESA_TRANSACTION_TYPE", "CustomerPayBillOnline");
    setEnv("MPESA_PARTY_B", undefined);
    setEnv("PAYSTACK_BASE_URL", `http://127.0.0.1:${port}`);
    setEnv("PAYSTACK_SECRET_KEY", "sk_test_supporter_secret");
    setEnv("PAYSTACK_PUBLIC_KEY", "pk_test_supporter_public");
    setEnv("PAYSTACK_WEBHOOK_SECRET", "whsec_supporter_test");
    setEnv("PAYSTACK_CALLBACK_URL", "https://payments.example.test/supporter");

    // Use the same factory as the long-running and Vercel deployments. In
    // particular, rawBody:true must preserve the exact webhook bytes for HMAC.
    app = await createNestApp();
    await app.init();
    db = app.get(DatabaseService);
    const login = await request(app.getHttpServer()).post("/api/auth/admin-login").send({ password: ADMIN_PASSWORD });
    expect(login.status).toBe(200);
    adminToken = login.body.token;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (authAndDaraja) await new Promise<void>((resolve) => authAndDaraja.close(() => resolve()));
    rmSync(tmp, { recursive: true, force: true });
    for (const name of envNames) setEnv(name, previousEnv.get(name));
  });

  let threeCheckout = "";
  let threeMerchant = "";
  let threeConfirmedAt = "";
  let threeExpiresAt = "";
  let yearCheckout = "";
  let yearMerchant = "";
  let yearConfirmedAt = "";
  let yearExpiresAt = "";
  let negativeCheckout = "";
  let supporterRatingId = "";
  let supporterReviewId = "";
  let supporterReviewMediaUrl = "";
  let paystackReference = "";
  let paystackSubscriptionId = "";

  beforeEach(() => {
    paystackVerifyUnavailable = false;
    paystackInitializeResponseLost = false;
    paystackAuthorizationHost = "checkout.paystack.test";
  });

  it("starts with an empty ledger and initiates the KSh 49 plan without paying it", async () => {
    expect(await db.queryOne("SELECT COUNT(*) AS n FROM supporter_subscriptions")).toMatchObject({ n: 0 });
    const res = await request(app.getHttpServer())
      .post("/api/supporter/stk-push")
      .set(citizen("good-token"))
      .send({ plan: "three_month", phoneNumber: "0712345678" })
      .expect(202);
    expect(res.body.planAmount).toMatchObject({ minor: 4900, kes: 49 });
    threeCheckout = res.body.checkoutRequestId;
    threeMerchant = res.body.merchantRequestId;
    const row = await db.queryOne<Record<string, unknown>>("SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1", [threeCheckout]);
    expect(row).toMatchObject({ citizen_id: "supporter-user", plan: "three_month", status: "pending", amount_paid_minor: null });
    expect(row?.service_fund_minor).toBeNull();
    expect(row?.owner_profit_minor).toBeNull();
    expect(stkRequests[0]).toMatchObject({
      BusinessShortCode: "174379", Amount: 49, PartyA: "254712345678",
      PhoneNumber: "254712345678", PartyB: "174379",
      CallBackURL: "https://payments.example.test/api/supporter/mpesa/callback",
    });
  });

  it("rejects a wrong amount and confirms once with exact 60/40 portions and calendar expiry", async () => {
    queryMode = "success";
    const wrong = callbackBody(threeCheckout, threeMerchant, 1, "WRONG-AMOUNT");
    const wrongResponse = await postCallback(wrong);
    expect(wrongResponse.status).toBe(200);
    expect(wrongResponse.body.ResultCode).toBe(1);
    expect((await db.queryOne<Record<string, unknown>>("SELECT status, amount_paid_minor FROM supporter_subscriptions WHERE gateway_reference = $1", [threeCheckout]))?.status).toBe("pending");

    const paid = callbackBody(threeCheckout, threeMerchant, "49.00", "THREE-RECEIPT");
    const paidResponse = await postCallback(paid);
    expect(paidResponse.status).toBe(200);
    expect(paidResponse.body.ResultCode).toBe(0);
    const row = await db.queryOne<Record<string, unknown>>("SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1", [threeCheckout]);
    expect(row).toMatchObject({
      status: "active", amount_paid_minor: 4900, service_fund_minor: 2940, owner_profit_minor: 1960,
      mpesa_receipt_number: "THREE-RECEIPT",
    });
    threeConfirmedAt = String(row?.confirmed_at);
    threeExpiresAt = String(row?.expires_at);
    expect(threeExpiresAt).toBe(addCalendarMonths(threeConfirmedAt, 3));

    const confirmedAt = row?.confirmed_at;
    expect((await postCallback(paid)).status).toBe(200);
    const replay = await db.queryOne<Record<string, unknown>>("SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1", [threeCheckout]);
    expect(replay?.confirmed_at).toBe(confirmedAt);
    expect(replay?.expires_at).toBe(threeExpiresAt);
    expect(await db.queryOne("SELECT COUNT(*) AS n FROM supporter_subscriptions")).toMatchObject({ n: 1 });
  });

  it("requires STK Query before activating the KSh 149 plan and splits it separately", async () => {
    const initiated = await request(app.getHttpServer())
      .post("/api/supporter/subscribe")
      .set(citizen("good-token"))
      .send({ plan: "one_year", phoneNumber: "+254712345678" })
      .expect(202);
    yearCheckout = initiated.body.checkoutRequestId;
    yearMerchant = initiated.body.merchantRequestId;
    const paid = callbackBody(yearCheckout, yearMerchant, 149, "YEAR-RECEIPT");
    queryMode = "unavailable";
    expect((await postCallback(paid)).status).toBe(200);
    expect((await db.queryOne<Record<string, unknown>>("SELECT status FROM supporter_subscriptions WHERE gateway_reference = $1", [yearCheckout]))?.status).toBe("pending");

    queryMode = "success";
    expect((await postCallback(paid)).status).toBe(200);
    const row = await db.queryOne<Record<string, unknown>>("SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1", [yearCheckout]);
    expect(row).toMatchObject({ status: "active", amount_paid_minor: 14900, service_fund_minor: 8940, owner_profit_minor: 5960 });
    yearConfirmedAt = String(row?.confirmed_at);
    yearExpiresAt = String(row?.expires_at);
    expect(yearExpiresAt).toBe(addCalendarMonths(yearConfirmedAt, 12));
    expect(stkRequests).toEqual(expect.arrayContaining([
      expect.objectContaining({ BusinessShortCode: "174379", Amount: 49, PartyA: "254712345678", PhoneNumber: "254712345678", PartyB: "174379" }),
      expect.objectContaining({ Amount: 149, PartyA: "254712345678", PhoneNumber: "254712345678" }),
    ]));
  });

  it("rejects receipt reuse and mismatches, and only marks verified failures", async () => {
    const initiated = await request(app.getHttpServer())
      .post("/api/supporter/stk-push")
      .set(citizen("rate-token"))
      .send({ plan: "three_month", phoneNumber: "0712345678" })
      .expect(202);
    negativeCheckout = initiated.body.checkoutRequestId;
    const merchant = initiated.body.merchantRequestId;

    queryMode = "success";
    const reusedReceipt = callbackBody(negativeCheckout, merchant, 49, "THREE-RECEIPT");
    expect((await postCallback(reusedReceipt)).status).toBe(200);
    expect((await db.queryOne<Record<string, unknown>>("SELECT status FROM supporter_subscriptions WHERE gateway_reference = $1", [negativeCheckout]))?.status).toBe("pending");

    queryMode = "mismatch";
    const mismatched = callbackBody(negativeCheckout, merchant, 49, "NEGATIVE-RECEIPT");
    expect((await postCallback(mismatched)).status).toBe(200);
    expect((await db.queryOne<Record<string, unknown>>("SELECT status FROM supporter_subscriptions WHERE gateway_reference = $1", [negativeCheckout]))?.status).toBe("pending");

    queryMode = "failure";
    const failed = callbackBody(negativeCheckout, merchant, 49, "NEGATIVE-RECEIPT", 1032);
    expect((await postCallback(failed)).status).toBe(200);
    const failedRow = await db.queryOne<Record<string, unknown>>("SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1", [negativeCheckout]);
    expect(failedRow).toMatchObject({ status: "failed", amount_paid_minor: null, service_fund_minor: null, owner_profit_minor: null });

    queryMode = "success";
    expect((await postCallback(mismatched)).status).toBe(200);
    expect((await db.queryOne<Record<string, unknown>>("SELECT status FROM supporter_subscriptions WHERE gateway_reference = $1", [negativeCheckout]))?.status).toBe("failed");
  });

  it("persists confirmed ledger rows through a fresh database connection", async () => {
    const reopened = new DatabaseService();
    await reopened.onModuleInit();
    try {
      const row = await reopened.queryOne<Record<string, unknown>>("SELECT status, amount_paid_minor, service_fund_minor, owner_profit_minor FROM supporter_subscriptions WHERE gateway_reference = $1", [threeCheckout]);
      expect(row).toMatchObject({ status: "active", amount_paid_minor: 4900, service_fund_minor: 2940, owner_profit_minor: 1960 });
    } finally {
      await reopened.onModuleDestroy();
    }
  });

  it("keeps owner pools separate and exposes only owner-active subscriptions", async () => {
    await request(app.getHttpServer()).get("/api/supporter/admin/overview").expect(401);
    const overview = await request(app.getHttpServer())
      .get("/api/supporter/admin/overview")
      .set(citizen(adminToken))
      .expect(200);
    expect(overview.body.serviceFundBalance).toMatchObject({ minor: 11880, kes: 118.8 });
    expect(overview.body.ownerProfitBalance).toMatchObject({ minor: 7920, kes: 79.2 });
    expect(overview.body.activeSubscriptions.count).toBe(2);
    expect(overview.body.activeSubscriptions.items.every((item: Record<string, unknown>) => !("phoneNumber" in item) && !("phone_number" in item))).toBe(true);
    expect(overview.body.activeSubscriptions.items.every((item: Record<string, unknown>) => item.serviceFund && item.ownerProfit)).toBe(true);

    const status = await request(app.getHttpServer()).get("/api/supporter/status").set(citizen("good-token")).expect(200);
    expect(status.body.entitlement.active).toBe(true);
    expect(status.body.entitlement.plan).toBe("one_year");
    expect(status.body.subscriptions).toHaveLength(2);
    expect(status.body.subscriptions.every((item: Record<string, unknown>) => !("serviceFund" in item) && !("ownerProfit" in item))).toBe(true);
    const freeStatus = await request(app.getHttpServer()).get("/api/supporter/status").set(citizen("free-token")).expect(200);
    expect(freeStatus.body.entitlement.active).toBe(false);
    expect(freeStatus.body.subscriptions).toHaveLength(0);
    await request(app.getHttpServer()).get("/api/counties").expect(200);
  });

  it("grants private ratings/reviews history without changing free submission or moderation rules", async () => {
    const rating = {
      scope: "national", period: "2026-Q4", budgetTransparency: 5, projectDelivery: 4,
      serviceDelivery: 5, responsiveness: 4, review: "A verified test rating",
    };
    const freeRating = await request(app.getHttpServer()).post("/api/ratings").set(citizen("free-token")).send(rating).expect(201);
    const supporterRating = await request(app.getHttpServer()).post("/api/ratings").set(citizen("good-token")).send(rating).expect(201);
    supporterRatingId = supporterRating.body.id;
    expect(freeRating.body.id).not.toBe(supporterRatingId);
    const myRatings = await request(app.getHttpServer()).get("/api/ratings/mine").set(citizen("good-token")).expect(200);
    expect(myRatings.body.map((row: { id: string }) => row.id)).toEqual([supporterRatingId]);
    await request(app.getHttpServer()).get("/api/ratings/mine").set(citizen("free-token")).expect(403);

    const freeReview = await request(app.getHttpServer()).post("/api/reviews").set(citizen("free-token"))
      .field("scope", "national").field("title", "Free review").field("body", "Free users can still submit reviews.").field("serviceQuality", "4");
    expect(freeReview.status).toBe(201);
    const supporterReview = await request(app.getHttpServer()).post("/api/reviews").set(citizen("good-token"))
      .field("scope", "national").field("title", "Supporter review").field("body", "Supporter private history review.")
      .field("serviceQuality", "5").attach("media", PNG, { filename: "review.png", contentType: "image/png" });
    expect(supporterReview.status).toBe(201);
    supporterReviewId = supporterReview.body.id;
    supporterReviewMediaUrl = supporterReview.body.media[0].url;
    expect(supporterReviewMediaUrl).toMatch(/^\/api\/reviews\/mine\/media\//);
    const myReviews = await request(app.getHttpServer()).get("/api/reviews/mine").set(citizen("good-token")).expect(200);
    expect(myReviews.body.map((row: { id: string }) => row.id)).toEqual([supporterReviewId]);
    expect(myReviews.body[0].status).toBe("pending");
    await request(app.getHttpServer()).get(supporterReviewMediaUrl).set(citizen("good-token")).expect(200);
    await request(app.getHttpServer()).get("/api/reviews/mine").set(citizen("free-token")).expect(403);
    // Keep the free review variable meaningful: it was created by a real request.
    expect(freeReview.body.status).toBe("pending");
  });

  it("raises media capacity only for an active supporter", async () => {
    const makePost = (token: string, title: string) => {
      let call = request(app.getHttpServer()).post("/api/voice/posts").set(citizen(token))
        .field("kind", "service_proof").field("scope", "national")
        .field("title", title).field("body", "Media entitlement test proof.");
      for (let i = 0; i < 4; i += 1) {
        call = call.attach("media", PNG, { filename: `proof-${i}.png`, contentType: "image/png" });
      }
      return call;
    };
    const free = await makePost("free-token", "Free four-file proof");
    expect([400, 413]).toContain(free.status);
    const supporter = await makePost("good-token", "Supporter four-file proof");
    expect(supporter.status).toBe(201);
    expect(supporter.body.media).toHaveLength(4);
  });

  it("raises the AI limit for an active supporter while retaining the free limit", async () => {
    const ask = (token: string) => request(app.getHttpServer()).post("/api/assistant/ask").set(citizen(token)).send({ question: "What can you help me with?" });
    for (let i = 0; i < 20; i += 1) expect((await ask("rate-token")).status).toBe(201);
    expect((await ask("rate-token")).status).toBe(429);
    for (let i = 0; i < 21; i += 1) expect((await ask("good-token")).status).toBe(201);
  }, 120_000);

  it("expires entitlements automatically while retaining confirmed fund balances", async () => {
    const service = app.get(SupporterService);
    const afterThreeMonths = new Date(new Date(threeExpiresAt).getTime() + 1000);
    await service.expireDue(afterThreeMonths);
    expect((await service.entitlement("supporter-user", afterThreeMonths)).plan).toBe("one_year");
    const afterOneYear = new Date(new Date(yearExpiresAt).getTime() + 1000);
    await service.expireDue(afterOneYear);
    expect((await service.entitlement("supporter-user", afterOneYear)).active).toBe(false);
    const rows = await db.query<Record<string, unknown>>("SELECT gateway_reference, status, confirmed_at FROM supporter_subscriptions");
    const confirmedRows = rows.filter((row) => row.confirmed_at != null);
    expect(confirmedRows).toHaveLength(2);
    expect(confirmedRows.every((row) => row.status === "expired")).toBe(true);
    expect(rows.find((row) => row.gateway_reference === negativeCheckout)?.status).toBe("failed");
    const overview = await request(app.getHttpServer()).get("/api/supporter/admin/overview").set(citizen(adminToken)).expect(200);
    expect(overview.body.activeSubscriptions.count).toBe(0);
    expect(overview.body.serviceFundBalance.minor).toBe(11880);
    expect(overview.body.ownerProfitBalance.minor).toBe(7920);
  });

  it("initializes Paystack card/Google Pay checkout with server-owned amount and identity", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/supporter/paystack/initialize")
      .set(citizen("good-token"))
      .send({ plan: "three_month" })
      .expect(202);
    paystackReference = String(res.body.reference);
    paystackSubscriptionId = String(res.body.id);
    expect(res.body).toMatchObject({
      reference: paystackReference,
      publicKey: "pk_test_supporter_public",
      status: "pending",
      planAmount: { minor: 4900, kes: 49 },
    });
    expect(res.body.accessCode).toEqual(expect.any(String));
    expect(res.body).not.toHaveProperty("secretKey");
    const row = await db.queryOne<Record<string, unknown>>(
      "SELECT * FROM supporter_subscriptions WHERE id = $1",
      [paystackSubscriptionId],
    );
    expect(row).toMatchObject({
      citizen_id: "supporter-user",
      payment_method: "paystack",
      phone_number: "",
      customer_email: "supporter-user@example.test",
      gateway_reference: paystackReference,
      status: "pending",
      amount_paid_minor: null,
    });
    expect(paystackRequests[0]).toMatchObject({
      amount: 4900,
      currency: "KES",
      channels: ["card", "google_pay"],
      email: "supporter-user@example.test",
      reference: paystackReference,
    });
    const metadata = JSON.parse(String(paystackRequests[0].metadata)) as Record<string, unknown>;
    expect(metadata).toMatchObject({
      supporter_subscription_id: paystackSubscriptionId,
      citizen_id: "supporter-user",
      payment_method: "paystack",
    });
  });

  it("requires matching Paystack verification and confirms once with exact accounting", async () => {
    await request(app.getHttpServer())
      .post("/api/supporter/paystack/verify")
      .set(citizen("free-token"))
      .send({ reference: paystackReference })
      .expect(404);
    const transaction = paystackTransactions.get(paystackReference);
    if (!transaction) throw new Error("Paystack test transaction missing");
    Object.assign(transaction, {
      status: "success",
      amount: 1,
      channel: "card",
      receipt_number: "PAYSTACK-WRONG-AMOUNT",
      paid_at: "2026-11-06T10:00:00.000Z",
    });
    const wrong = await request(app.getHttpServer())
      .post("/api/supporter/paystack/verify")
      .set(citizen("good-token"))
      .send({ reference: paystackReference })
      .expect(200);
    expect(wrong.body).toMatchObject({ status: "pending", verified: false });
    expect((await db.queryOne<Record<string, unknown>>(
      "SELECT status FROM supporter_subscriptions WHERE id = $1",
      [paystackSubscriptionId],
    ))?.status).toBe("pending");

    Object.assign(transaction, { amount: 4900, receipt_number: "PAYSTACK-RECEIPT-1" });
    const concurrentVerifications = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app.getHttpServer())
          .post("/api/supporter/paystack/verify")
          .set(citizen("good-token"))
          .send({ reference: paystackReference })
          .expect(200)
      ),
    );
    expect(concurrentVerifications.every((result) =>
      result.body.status === "active" && result.body.verified === true
    )).toBe(true);
    // A pending payment may be activated only once, even when several
    // authenticated verification requests race on the same reference.
    expect(concurrentVerifications.filter((result) => result.body.activated)).toHaveLength(1);
    const row = await db.queryOne<Record<string, unknown>>(
      "SELECT * FROM supporter_subscriptions WHERE id = $1",
      [paystackSubscriptionId],
    );
    expect(row).toMatchObject({
      status: "active",
      amount_paid_minor: 4900,
      service_fund_minor: 2940,
      owner_profit_minor: 1960,
      provider_transaction_id: String(transaction.id),
      provider_receipt_number: "PAYSTACK-RECEIPT-1",
    });
    const confirmedAt = row?.confirmed_at;
    const replay = await request(app.getHttpServer())
      .post("/api/supporter/paystack/verify")
      .set(citizen("good-token"))
      .send({ reference: paystackReference })
      .expect(200);
    expect(replay.body).toMatchObject({ status: "active", activated: false, verified: true });
    expect((await db.queryOne<Record<string, unknown>>(
      "SELECT confirmed_at FROM supporter_subscriptions WHERE id = $1",
      [paystackSubscriptionId],
    ))?.confirmed_at).toBe(confirmedAt);
  });

  it("rejects invalid webhook signatures and independently verifies signed events", async () => {
    const initiated = await request(app.getHttpServer())
      .post("/api/supporter/paystack/initialize")
      .set(citizen("rate-token"))
      .send({ plan: "one_year" })
      .expect(202);
    const reference = String(initiated.body.reference);
    const transaction = paystackTransactions.get(reference);
    if (!transaction) throw new Error("Paystack webhook transaction missing");
    Object.assign(transaction, {
      status: "success",
      amount: 14900,
      channel: "google_pay",
      receipt_number: "PAYSTACK-WEBHOOK-RECEIPT",
      paid_at: "2026-11-06T10:00:00.000Z",
    });
    // The event amount is deliberately wrong. The server must use Verify Transaction,
    // not trust the webhook's amount or status.
    const event = { event: "charge.success", data: { reference, status: "success", amount: 1, channel: "card" } };
    // Whitespace makes reserializing the parsed JSON produce different bytes;
    // a valid signature therefore proves the raw body reached verification.
    const raw = JSON.stringify(event, null, 2);
    const timestamp = Math.floor(Date.now() / 1000);
    await request(app.getHttpServer())
      .post("/api/supporter/paystack/webhook")
      .set("Content-Type", "application/json")
      .set("Paystack-Signature", `t=${timestamp},v1=whk_test:${"0".repeat(128)}`)
      .send(raw)
      .expect(401);
    expect((await db.queryOne<Record<string, unknown>>(
      "SELECT status FROM supporter_subscriptions WHERE id = $1",
      [initiated.body.id],
    ))?.status).toBe("pending");

    const signature = createHmac("sha512", "whsec_supporter_test")
      .update(`${timestamp}.`)
      .update(raw)
      .digest("hex");
    const signedRequest = () => request(app.getHttpServer())
      .post("/api/supporter/paystack/webhook")
      .set("Content-Type", "application/json")
      .set("Paystack-Signature", `t=${timestamp},v1=whk_test:${signature}`)
      .send(raw);

    paystackVerifyUnavailable = true;
    await signedRequest().expect(503);
    expect((await db.queryOne<Record<string, unknown>>(
      "SELECT status FROM supporter_subscriptions WHERE id = $1",
      [initiated.body.id],
    ))?.status).toBe("pending");

    paystackVerifyUnavailable = false;
    const valid = await signedRequest().expect(200);
    expect(valid.body).toMatchObject({ received: true, status: "active" });
    expect(await db.queryOne<Record<string, unknown>>(
      "SELECT * FROM supporter_subscriptions WHERE id = $1",
      [initiated.body.id],
    )).toMatchObject({
      status: "active",
      amount_paid_minor: 14900,
      service_fund_minor: 8940,
      owner_profit_minor: 5960,
      provider_receipt_number: "PAYSTACK-WEBHOOK-RECEIPT",
    });
  });





  it("reconciles a real payment when the initialization response was lost", async () => {
    paystackInitializeResponseLost = true;
    await request(app.getHttpServer())
      .post("/api/supporter/paystack/initialize")
      .set(citizen("lost-token"))
      .send({ plan: "three_month" })
      .expect(502);
    paystackInitializeResponseLost = false;

    const failed = await db.queryOne<SupporterSubscriptionRow>(
      "SELECT * FROM supporter_subscriptions WHERE citizen_id = $1",
      ["lost-user"],
    );
    expect(failed).toMatchObject({ status: "failed", payment_method: "paystack" });
    if (!failed) throw new Error("lost initialization row missing");
    const reference = String(failed.gateway_reference);
    const transaction = paystackTransactions.get(reference);
    if (!transaction) throw new Error("Paystack transaction missing after lost response");
    Object.assign(transaction, {
      status: "success",
      amount: 4900,
      channel: "google_pay",
      receipt_number: "PAYSTACK-LOST-RESPONSE-RECEIPT",
      paid_at: "2026-11-06T10:00:00.000Z",
    });
    const raw = JSON.stringify({ event: "charge.success", data: { reference } });
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = createHmac("sha512", "whsec_supporter_test")
      .update(`${timestamp}.`)
      .update(raw)
      .digest("hex");

    await request(app.getHttpServer())
      .post("/api/supporter/paystack/webhook")
      .set("Content-Type", "application/json")
      .set("Paystack-Signature", `t=${timestamp},v1=whk_test:${signature}`)
      .send(raw)
      .expect(200);

    expect(await db.queryOne<SupporterSubscriptionRow>(
      "SELECT * FROM supporter_subscriptions WHERE id = $1",
      [failed.id],
    )).toMatchObject({
      status: "active",
      amount_paid_minor: 4900,
      service_fund_minor: 2940,
      owner_profit_minor: 1960,
      provider_receipt_number: "PAYSTACK-LOST-RESPONSE-RECEIPT",
    });
  });

  it("confirms a concurrent M-Pesa callback exactly once", async () => {
    queryMode = "success";
    const initiated = await request(app.getHttpServer())
      .post("/api/supporter/stk-push")
      .set(citizen("lost-token"))
      .send({ plan: "three_month", phoneNumber: "0712345678" })
      .expect(202);
    const checkout = String(initiated.body.checkoutRequestId);
    const merchant = String(initiated.body.merchantRequestId);
    const callback = callbackBody(checkout, merchant, 49, "MPESA-CONCURRENT-RECEIPT");

    const responses = await Promise.all(
      Array.from({ length: 4 }, () => postCallback(callback)),
    );
    expect(responses.every((response) => response.status === 200)).toBe(true);

    const row = await db.queryOne<Record<string, unknown>>(
      "SELECT * FROM supporter_subscriptions WHERE gateway_reference = $1",
      [checkout],
    );
    expect(row).toMatchObject({
      status: "active",
      amount_paid_minor: 4900,
      service_fund_minor: 2940,
      owner_profit_minor: 1960,
      mpesa_receipt_number: "MPESA-CONCURRENT-RECEIPT",
    });
    expect(await db.queryOne<Record<string, unknown>>(
      "SELECT COUNT(*) AS n FROM supporter_subscriptions WHERE mpesa_receipt_number = $1",
      ["MPESA-CONCURRENT-RECEIPT"],
    )).toMatchObject({ n: 1 });
  });

    it("rejects a Paystack authorization URL on an untrusted host", async () => {
    paystackAuthorizationHost = "attacker.example";
    const response = await request(app.getHttpServer())
      .post("/api/supporter/paystack/initialize")
      .set(citizen("lost-token"))
      .send({ plan: "three_month" })
      .expect(502);
    expect(response.body.message).toMatch(/trusted card checkout/i);

    const reference = String(paystackRequests[paystackRequests.length - 1]?.reference);
    const failed = await db.queryOne<Record<string, unknown>>(
      "SELECT status FROM supporter_subscriptions WHERE gateway_reference = $1",
      [reference],
    );
    expect(failed?.status).toBe("failed");
  });
});

describe("Supporter calendar plan durations", () => {
  it("uses three and twelve calendar months, including shorter target months", () => {
    expect(addCalendarMonths("2026-01-31T10:00:00.000Z", 3)).toBe("2026-04-30T10:00:00.000Z");
    expect(addCalendarMonths("2026-11-06T10:00:00.000Z", 12)).toBe("2027-11-06T10:00:00.000Z");
  });
});
