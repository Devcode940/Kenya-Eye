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

export class ApiError extends Error {
  /** HTTP status when the server responded; undefined when unreachable. */
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function req<T>(path: string, init?: { method?: string; json?: unknown }): Promise<T> {
  const headers: Record<string, string> = {};
  const token = adminToken();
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

export const api = {
  /** Public, non-PII aggregate counts for the UI. */
  publicStats: () => req<ApiPublicStats>("/public-stats"),

  /** Senate Hansard search via the server-side DSpace proxy (GET /api/hansard). */
  hansardSearch: (q: string, page = 0) =>
    req<HansardSearchResponse>(`/hansard?q=${encodeURIComponent(q)}&page=${page}`),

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
    req<{ ticket: string }>("/whistleblower", { method: "POST", json: input }),
  wbStatus: (ticket: string) =>
    req<{ id: string; status: string; category: string; county_name?: string | null; history: { status: string; at: string }[] }>(
      `/whistleblower/status?ticket=${encodeURIComponent(ticket)}`,
    ),
  subscribeAlert: (input: AlertInput) => req<{ ok: boolean }>("/alerts", { method: "POST", json: input }),

  /* admin (bearer token) */
  listFeedback: () => req<FeedbackRow[]>("/feedback"),
  listWhistleblower: () => req<WbRow[]>("/whistleblower"),
  listAlerts: () => req<AlertRow[]>("/alerts"),
  patchFeedback: (id: string, status: string) =>
    req<FeedbackRow>(`/feedback/${encodeURIComponent(id)}`, { method: "PATCH", json: { status } }),
  patchWhistleblower: (id: string, status: string) =>
    req<WbRow>(`/whistleblower/${encodeURIComponent(id)}`, { method: "PATCH", json: { status } }),
};
