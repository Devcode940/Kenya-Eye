// HTTP client for the NestJS API. All calls use relative `/api/...` URLs — the
// Vite dev server proxies them to http://localhost:4000, and production serves
// the SPA and API behind the same origin.

const TOKEN_KEY = "kgd-admin-token";

/** Admin bearer token (sessionStorage — tab-scoped, cleared on tab close). */
export function adminToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

import { citizenToken } from "./supabase";
import type { DebtReconciliationRecord, DebtSourceRecord } from "./types";

/** Bearer for API calls: the admin console token when present, otherwise the
 * citizen's Supabase session (citizen writes require it server-side). */
async function bearerHeader(): Promise<string | null> {
  return adminToken() ?? (await citizenToken());
}

export class ApiError extends Error {
  /** HTTP status when the server responded; undefined when unreachable. */
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function req<T>(path: string, init?: { method?: string; json?: unknown; citizen?: boolean }): Promise<T> {
  const headers: Record<string, string> = {};
  // Supporter status/initiation must always use the signed-in citizen identity,
  // even when an admin token is also present in this tab.
  const token = init?.citizen ? await citizenToken() : await bearerHeader();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: string | undefined;
  if (init?.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: init?.method ?? "GET", headers, body });
  } catch {
    throw new ApiError("Cannot reach the API server — is it running on port 4000?");
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: unknown; error?: unknown };
      const raw = data?.message ?? data?.error;
      message = Array.isArray(raw) ? raw.join(", ") : String(raw ?? message);
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/* ---------------- public (no auth) ---------------- */

export interface ApiPublicStats {
  counties: number;
  representatives: number;
  feedback: number;
  whistleblower: number;
  alerts: number;
  generatedAt: string;
}

export interface FeedbackInput {
  name?: string;
  county?: string;
  topic?: string;
  message: string;
}

export interface WbInput {
  wrappedKey: string;
  iv: string;
  ciphertext: string;
  category?: string;
  county?: string;
}

export interface AlertInput {
  email: string;
  county?: string;
  metric: string;
  threshold: number;
}

/* Data assistant — grounded answers over the dashboard's own records */

export interface AssistantSource {
  label: string;
  url?: string;
  reportDate?: string;
  lastUpdated?: string;
}

export interface AssistantAnswer {
  intent: string;
  scope: { county: string | null; level: "county" | "national" | "mixed" };
  /** Short clarifying answer (one to three sentences). */
  short: string;
  /** Longer plain-language explanation of the same grounded facts. */
  detailed: string;
  points: string[];
  sources: AssistantSource[];
  gaps: string[];
  generatedAt: string;
}

/* ---------------- M-Pesa / Paystack Supporter subscriptions ---------------- */

export type SupporterPlanId = "three_month" | "one_year";
export type SupporterPaymentStatus = "pending" | "active" | "failed" | "expired" | "cancelled";

export interface SupporterMoney {
  currency: "KES";
  minor: number;
  kes: number;
  formatted: string;
}

export interface SupporterEntitlement {
  active: boolean;
  plan: SupporterPlanId | null;
  subscriptionId: string | null;
  confirmedAt: string | null;
  expiresAt: string | null;
}

export interface SupporterSubscription {
  id: string;
  plan: SupporterPlanId;
  status: SupporterPaymentStatus;
  planAmount: SupporterMoney;
  amountPaid: SupporterMoney | null;
  serviceFund?: SupporterMoney | null;
  ownerProfit?: SupporterMoney | null;
  gatewayReference: string | null;
  paymentMethod: "mpesa" | "paystack";
  mpesaReceiptNumber: string | null;
  providerReceiptNumber: string | null;
  initiatedAt: string;
  confirmedAt: string | null;
  expiresAt: string | null;
  gatewayTransactionAt: string | null;
  failureReason: string | null;
}

export interface SupporterStatusResponse {
  entitlement: SupporterEntitlement;
  subscriptions: SupporterSubscription[];
}

export interface SupporterOwnerOverview {
  serviceFundBalance: SupporterMoney;
  ownerProfitBalance: SupporterMoney;
  serviceFundBalanceKes: number;
  ownerProfitBalanceKes: number;
  activeSubscriptions: {
    count: number;
    items: Array<SupporterSubscription & { citizenId: string }>;
  };
}

export interface SupporterInitiation {
  id: string;
  plan: SupporterPlanId;
  status: SupporterPaymentStatus;
  planAmount: SupporterMoney;
  gatewayReference: string | null;
  paymentMethod: "mpesa";
  checkoutRequestId: string | null;
  merchantRequestId: string | null;
  initiatedAt: string;
  message: string;
}

export interface SupporterPaystackInitiation {
  id: string;
  plan: SupporterPlanId;
  status: SupporterPaymentStatus;
  planAmount: SupporterMoney;
  reference: string;
  accessCode: string;
  authorizationUrl: string;
  /** Public Paystack key only; the secret key never leaves the server. */
  publicKey: string;
  initiatedAt: string;
  message: string;
}

export interface SupporterPaystackVerification {
  reference: string;
  status: SupporterPaymentStatus | "unknown";
  activated: boolean;
  verified: boolean;
  reason?: string;
}

/* ---------------- admin rows (server shapes) ---------------- */

export interface FeedbackRow {
  id: string;
  name: string | null;
  county_name: string | null;
  topic: string;
  message: string;
  status: string;
  created_at: string;
  history: { status: string; at: string }[];
}

export interface WbRow {
  id: string;
  wrapped_key?: string;
  iv?: string;
  ciphertext?: string;
  category: string;
  county_code: number | null;
  county_name?: string | null;
  status: string;
  created_at: string;
  history: { status: string; at: string }[];
}

export interface AlertRow {
  id: string;
  email: string;
  county_code: number | null;
  county_name: string | null;
  metric: string;
  threshold: number;
  created_at: string;
}

/** One Hansard report from the DSpace repository (via GET /api/hansard). */
export interface HansardItem {
  id: string | null;
  title: string;
  /** dc.date.issued (ISO date) when published by the repository. */
  issued: string | null;
  /** Human-facing URL on the Hansard repository. */
  url: string | null;
}

export interface HansardSearchResponse {
  query: string;
  page: number;
  size: number;
  totalElements: number;
  items: HansardItem[];
  source: string;
}

/* ---------------- CBK and Kenya GovDash public activity ---------------- */

export interface CbkFeedItem {
  id: number;
  title: string;
  excerpt: string;
  /** WordPress date_gmt, retained as supplied by CBK. */
  publishedAt: string | null;
  url: string;
  categoryIds: number[];
}

export interface CbkCategoryFeed {
  slug: string;
  id: number;
  name: string;
  status: "ok" | "empty" | "error";
  items: CbkFeedItem[];
  error?: string;
}

export interface CbkFeedResponse {
  source: string;
  fetchedAt: string;
  categories: CbkCategoryFeed[];
}

export interface CbkExchangeRate {
  date: string;
  currency: string;
  code: string;
  rate: number;
}

export interface CbkExchangeRatesResponse {
  sourceUrl: string;
  fetchedAt: string;
  rates: CbkExchangeRate[];
}

export interface GovDashActivityItem {
  id: string;
  title: string;
  publishedAt: string | null;
  url: string;
  kind: "dashboard-feed" | "commit";
}

export interface GovDashActivityResponse {
  source: string;
  fetchedAt: string;
  mode: "dashboard" | "commit-fallback";
  status?: string;
  items: GovDashActivityItem[];
}

/* ---------------- Structured Ratings & Reviews (moderated UGC) ---------------- */

export const REVIEW_DIMENSIONS = [
  { id: "serviceQuality", label: "Service quality" },
  { id: "transparency", label: "Transparency" },
  { id: "responsiveness", label: "Responsiveness" },
  { id: "valueForMoney", label: "Value for money" },
] as const;

export type ReviewDimension = (typeof REVIEW_DIMENSIONS)[number]["id"];
export type ReviewStatus = "pending" | "published" | "hidden";
export type ReviewRatings = Record<ReviewDimension, number | null>;

export interface ServiceReview {
  id: string;
  scope: "national" | "county";
  countyCode: number | null;
  countyName: string | null;
  title: string;
  body: string;
  author: string;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
  ratings: ReviewRatings;
  /** Mean of the dimensions supplied by this reviewer; null when no score exists. */
  averageRating: number | null;
  ratingCount: number;
  media: VoiceMedia[];
}

export interface ServiceReviewAggregate {
  reviewCount: number;
  ratingCount: number;
  overallAverage: number | null;
  dimensions: Record<ReviewDimension, { average: number | null; count: number }>;
}

export interface ServiceReviewFeed {
  items: ServiceReview[];
  total: number;
  limit: number;
  offset: number;
}

export interface ReviewFeedParams {
  scope?: "national" | "county";
  county?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

/* ---------------- Citizen Voice (public UGC) ---------------- */

export interface VoiceMedia {
  id: string;
  kind: "image" | "video";
  url: string;
  mime: string;
  bytes: number;
}

export interface VoicePost {
  id: string;
  kind: "service_proof" | "complaint" | "review";
  scope: "national" | "county";
  countyCode: number | null;
  countyName: string | null;
  title: string;
  body: string;
  author: string;
  /** 1–5 stars on reviews; null for proofs and complaints. */
  rating: number | null;
  createdAt: string;
  commentCount: number;
  media: VoiceMedia[];
}

export interface VoiceComment {
  id: string;
  parentId: string | null;
  author: string;
  body: string;
  createdAt: string;
  replies?: VoiceComment[];
}

export interface VoicePostDetail extends VoicePost {
  comments: VoiceComment[];
}

export type RatingScope = "national" | "county";
export type RatingDimension = "budgetTransparency" | "projectDelivery" | "serviceDelivery" | "responsiveness";
export type RatingScores = Record<RatingDimension, 1 | 2 | 3 | 4 | 5>;

export interface RatingSubmission {
  id: string;
  scope: RatingScope;
  countyCode: number | null;
  period: string;
  scores: RatingScores;
  review: string | null;
  status: "pending" | "published" | "rejected";
  createdAt: string;
  moderatedAt?: string;
  moderationNote?: string;
}

export interface RatingDimensionAggregate {
  average: number | null;
  count: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface RatingAggregate {
  scope: RatingScope;
  targetKey: string;
  period: string;
  totalReviews: number;
  dimensions: Record<RatingDimension, RatingDimensionAggregate>;
}

export interface VoiceFeed {
  items: VoicePost[];
  total: number;
  limit: number;
  offset: number;
}

export interface VoiceChatMessage {
  id: string;
  channel: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface VoiceFeedParams {
  kind?: "service_proof" | "complaint" | "review";
  scope?: "national" | "county";
  county?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

/** Multipart upload: FormData body — no Content-Type header (the browser sets
 * the boundary). Citizen contribution routes prefer the verified citizen token
 * when a tab also contains an admin token. */
async function upload<T>(path: string, fd: FormData, citizen = false): Promise<T> {
  const headers: Record<string, string> = {};
  const token = citizen ? (await citizenToken()) ?? (await bearerHeader()) : await bearerHeader();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method: "POST", headers, body: fd });
  } catch {
    throw new ApiError("Cannot reach the API server — is it running on port 4000?");
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: unknown };
      const raw = data?.message;
      message = Array.isArray(raw) ? raw.join(", ") : String(raw ?? message);
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(message, res.status);
  }
  return (await res.json()) as T;
}

/** One archived source (PDF or video, from GET /api/sources/media). */
export interface SourceMedia {
  id: string;
  url: string;
  kind: "pdf" | "video";
  title: string | null;
  publisher: string | null;
  fiscalYear: string | null;
  bytes: number | null;
  sha256: string | null;
  downloadedAt: string | null;
  href: string;
}

export const api = {
  /** Public, non-PII aggregate counts for the UI. */
  publicStats: () => req<ApiPublicStats>("/public-stats"),

  /** Source-specific debt/fiscal observations and pairwise reconciliations. */
  debtSourceSeries: (filters: { series?: string; kind?: string; asOf?: string; period?: string; group?: string } = {}) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) qs.set(key, value);
    const suffix = qs.toString();
    return req<DebtSourceRecord[]>(`/debt-source-series${suffix ? `?${suffix}` : ""}`);
  },
  debtReconciliations: (filters: { status?: string; topic?: string; asOf?: string } = {}) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) qs.set(key, value);
    const suffix = qs.toString();
    return req<DebtReconciliationRecord[]>(`/debt-source-series/reconciliations${suffix ? `?${suffix}` : ""}`);
  },

  /** Local build-time source archive (PDFs + videos) — empty until `npm run sources:fetch` has run. */
  sourceMedia: () => req<{ count: number; files: SourceMedia[] }>("/sources/media"),

  /** Fetch a protected media blob with the current admin/citizen bearer token.
   * Used by the admin moderation preview, where plain img/video tags cannot
   * attach Authorization headers. Object URLs are owned and revoked by the caller. */
  fetchMedia: async (url: string, options?: { citizen?: boolean }): Promise<Blob> => {
    const token = options?.citizen ? await citizenToken() : await bearerHeader();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await fetch(url, { headers });
    } catch {
      throw new ApiError("Cannot reach the media server.");
    }
    if (!res.ok) throw new ApiError(`Media request failed (${res.status})`, res.status);
    return res.blob();
  },

  /** Senate Hansard search via the server-side DSpace proxy (GET /api/hansard). */
  hansardSearch: (q: string, page = 0) =>
    req<HansardSearchResponse>(`/hansard?q=${encodeURIComponent(q)}&page=${page}`),

  /** Official CBK public posts, fetched one category at a time by the API. */
  cbkFeed: (category?: string, limit = 3) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (category) qs.set("category", category);
    return req<CbkFeedResponse>(`/cbk/feed?${qs.toString()}`);
  },
  cbkExchangeRates: () => req<CbkExchangeRatesResponse>("/cbk/exchange-rates"),
  /** Public Kenya GovDash dashboard feeds, with an explicitly marked commit fallback. */
  govDashActivity: (limit = 5) => req<GovDashActivityResponse>(`/govdash/activity?limit=${limit}`),

  /** Admin sign-in → 12h JWT (stored via setAdminToken). Rate-limited 10/min. */
  loginAdmin: async (password: string) => {
    const res = await req<{ token: string; expiresIn: string }>("/auth/admin-login", {
      method: "POST",
      json: { password },
    });
    setAdminToken(res.token);
    return res;
  },

  /* public writes */
  submitFeedback: (input: FeedbackInput) =>
    req<{ id: string; status: string }>("/feedback", { method: "POST", json: input }),
  submitWhistleblower: (input: WbInput) =>
    req<{ ticket: string; trackingSecret: string }>("/whistleblower", { method: "POST", json: input }),
  wbStatus: (ticket: string, trackingSecret: string) =>
    req<{ id: string; status: string; createdAt: string }>("/whistleblower/status", {
      method: "POST",
      json: { ticket, trackingSecret },
    }),
  subscribeAlert: (input: AlertInput) => req<{ ok: boolean }>("/alerts", { method: "POST", json: input }),

  /* Supporter payments — citizen identity is explicit; never use admin credentials. */
  supporterStatus: () => req<SupporterStatusResponse>("/supporter/status", { citizen: true }),
  initiateSupporter: (input: { plan: SupporterPlanId; phoneNumber: string }) =>
    req<SupporterInitiation>("/supporter/stk-push", { method: "POST", json: input, citizen: true }),
  initiatePaystackSupporter: (input: { plan: SupporterPlanId }) =>
    req<SupporterPaystackInitiation>("/supporter/paystack/initialize", { method: "POST", json: input, citizen: true }),
  verifyPaystackSupporter: (input: { reference: string }) =>
    req<SupporterPaystackVerification>("/supporter/paystack/verify", { method: "POST", json: input, citizen: true }),
  supporterOwnerOverview: () => req<SupporterOwnerOverview>("/supporter/admin"),

  /* Data assistant — POST /api/assistant/ask (server-side grounded engine) */
  askAssistant: (input: { question: string; county?: string }) =>
    req<AssistantAnswer>("/assistant/ask", { method: "POST", json: input }),

  /* Structured Ratings & Reviews — published reads, authenticated pending writes */
  getReviewAggregate: (params: { scope?: "national" | "county"; county?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.scope) qs.set("scope", params.scope);
    if (params.county) qs.set("county", params.county);
    const suffix = qs.toString();
    return req<ServiceReviewAggregate>(`/reviews/aggregate${suffix ? `?${suffix}` : ""}`);
  },
  listReviews: (params: ReviewFeedParams = {}) => {
    const qs = new URLSearchParams();
    if (params.scope) qs.set("scope", params.scope);
    if (params.county) qs.set("county", params.county);
    if (params.q) qs.set("q", params.q);
    if (params.limit != null) qs.set("limit", String(params.limit));
    if (params.offset != null) qs.set("offset", String(params.offset));
    const suffix = qs.toString();
    return req<ServiceReviewFeed>(`/reviews${suffix ? `?${suffix}` : ""}`);
  },
  getReview: (id: string) => req<ServiceReview>(`/reviews/${encodeURIComponent(id)}`),
  createReview: (fd: FormData) => upload<ServiceReview>("/reviews", fd, true),
  myReviews: () => req<ServiceReview[]>("/reviews/mine", { citizen: true }),
  listAdminReviews: (status?: ReviewStatus) =>
    req<ServiceReview[]>(`/reviews/admin/reviews${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  setReviewStatus: (id: string, status: ReviewStatus) =>
    req<{ id: string; status: ReviewStatus; updatedAt: string }>(`/reviews/admin/reviews/${encodeURIComponent(id)}`, {
      method: "PATCH",
      json: { status },
    }),

  /* Structured, moderated citizen ratings — separate from Citizen Voice reviews. */
  ratingAggregate: (scope: RatingScope, countyCode?: number, period?: string) => {
    const qs = new URLSearchParams({ scope });
    if (scope === "county" && countyCode != null) qs.set("countyCode", String(countyCode));
    if (period) qs.set("period", period);
    return req<RatingAggregate>(`/ratings/aggregates?${qs.toString()}`);
  },
  ratingReviews: (scope: RatingScope, countyCode?: number, period?: string) => {
    const qs = new URLSearchParams({ scope });
    if (scope === "county" && countyCode != null) qs.set("countyCode", String(countyCode));
    if (period) qs.set("period", period);
    return req<RatingSubmission[]>(`/ratings/reviews?${qs.toString()}`);
  },
  myRatings: () => req<RatingSubmission[]>("/ratings/mine", { citizen: true }),
  submitRating: (input: {
    scope: RatingScope;
    countyCode?: number;
    period: string;
    scores: RatingScores;
    review?: string;
  }) =>
    req<{ id: string; scope: RatingScope; countyCode: number | null; period: string; status: "pending" }>(
      "/ratings",
      {
        method: "POST",
        json: {
          scope: input.scope,
          countyCode: input.countyCode,
          period: input.period,
          ...input.scores,
          review: input.review,
        },
      },
    ),
  listRatingsForModeration: (status = "pending") =>
    req<RatingSubmission[]>(`/ratings/admin?status=${encodeURIComponent(status)}`),
  moderateRating: (id: string, status: "published" | "rejected", moderationNote?: string) =>
    req<RatingSubmission>(`/ratings/admin/${encodeURIComponent(id)}`, {
      method: "PATCH",
      json: { status, moderationNote },
    }),

  /* Citizen Voice — public posts, comments, chat */
  listVoicePosts: (params: VoiceFeedParams = {}) => {
    const qs = new URLSearchParams();
    if (params.kind) qs.set("kind", params.kind);
    if (params.scope) qs.set("scope", params.scope);
    if (params.county) qs.set("county", params.county);
    if (params.q) qs.set("q", params.q);
    if (params.limit != null) qs.set("limit", String(params.limit));
    if (params.offset != null) qs.set("offset", String(params.offset));
    const suffix = qs.toString();
    return req<VoiceFeed>(`/voice/posts${suffix ? `?${suffix}` : ""}`);
  },
  getVoicePost: (id: string) => req<VoicePostDetail>(`/voice/posts/${encodeURIComponent(id)}`),
  createVoicePost: (fd: FormData) => upload<VoicePost>("/voice/posts", fd, true),
  createVoiceComment: (postId: string, input: { author?: string; body: string; parentId?: string }) =>
    req<VoiceComment>(`/voice/posts/${encodeURIComponent(postId)}/comments`, { method: "POST", json: input }),
  listVoiceChat: (channel: string, limit = 50) =>
    req<VoiceChatMessage[]>(`/voice/chat?channel=${encodeURIComponent(channel)}&limit=${limit}`),
  sendVoiceChat: (input: { channel: string; author?: string; body: string }) =>
    req<VoiceChatMessage>("/voice/chat", { method: "POST", json: input }),

  /* admin (bearer token) */
  listFeedback: () => req<FeedbackRow[]>("/feedback"),
  listWhistleblower: () => req<WbRow[]>("/whistleblower"),
  listAlerts: () => req<AlertRow[]>("/alerts"),
  patchFeedback: (id: string, status: string) =>
    req<FeedbackRow>(`/feedback/${encodeURIComponent(id)}`, { method: "PATCH", json: { status } }),
  patchWhistleblower: (id: string, status: string) =>
    req<WbRow>(`/whistleblower/${encodeURIComponent(id)}`, { method: "PATCH", json: { status } }),
};
