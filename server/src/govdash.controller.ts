import { BadGatewayException, Controller, Get, Query } from "@nestjs/common";

/**
 * Public activity for Kenya GovDash. The preferred source is the deployment's
 * public live-feeds API. If that deployment is unavailable, the response is
 * explicitly marked as a public-commit fallback; no private user/admin data is
 * queried or exposed.
 */
const GITHUB_API_ORIGIN = "https://api.github.com";
const GOVERN_DASH_REPOSITORY = "Devcode940/Kenya-GovDash";
const GOVERN_DASH_REPOSITORY_URL = `https://github.com/${GOVERN_DASH_REPOSITORY}`;
const DASHBOARD_ORIGIN = "https://kenya-govdash.vercel.app";
const DASHBOARD_FEEDS_PATH = "/api/live-feeds";
const UPSTREAM_TIMEOUT_MS = 8_000;
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;

export type GovDashActivityKind = "dashboard-feed" | "commit";
export type GovDashActivityMode = "dashboard" | "commit-fallback";

export interface GovDashActivityItem {
  id: string;
  title: string;
  publishedAt: string | null;
  url: string;
  kind: GovDashActivityKind;
}

export interface GovDashActivityResponse {
  source: string;
  fetchedAt: string;
  mode: GovDashActivityMode;
  status?: string;
  items: GovDashActivityItem[];
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const value = typeof raw === "string" && raw.trim() !== "" ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function stringField(row: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    if (typeof row[key] === "string" && row[key].trim() !== "") return row[key] as string;
  }
  return null;
}

const DASHBOARD_SOURCE_HOSTS = new Set([
  "oagkenya.go.ke",
  "www.oagkenya.go.ke",
  "cob.go.ke",
  "www.cob.go.ke",
  "tikenya.org",
  "www.tikenya.org",
  "eacc.go.ke",
  "www.eacc.go.ke",
  "kenya-govdash.vercel.app",
]);

function safeDashboardUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !DASHBOARD_SOURCE_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function nestedRows(root: Record<string, unknown>, parent: string, key: string): unknown[] {
  const parentRecord = asRecord(root[parent]);
  const rows = parentRecord?.[key];
  return Array.isArray(rows) ? rows : [];
}

/** Map only public aggregate/report rows; individual EACC declarations and
 * investigations are deliberately not included in this Home-page quick feed. */
function mapDashboardRows(
  root: Record<string, unknown>,
  parent: string,
  key: string,
  fallbackTitle: string,
): GovDashActivityItem[] {
  const items: GovDashActivityItem[] = [];
  nestedRows(root, parent, key).forEach((value, index) => {
    const row = asRecord(value);
    if (!row) return;
    const explicitTitle = stringField(row, "reportTitle", "title", "name");
    const context = [stringField(row, "countyName"), stringField(row, "fy", "year")]
      .filter((part): part is string => part !== null)
      .join(" · ");
    const title = plainText(explicitTitle ?? `${fallbackTitle}${context ? ` — ${context}` : ""}`).slice(0, 180);
    const url = safeDashboardUrl(row.reportUrl ?? row.url ?? row.sourceUrl ?? row.reportPage);
    if (!title || !url) return;
    const publishedAt = stringField(row, "publishedDate", "date", "lastUpdated", "updatedAt");
    items.push({
      id: `${parent}-${key}-${index}`,
      title,
      publishedAt,
      url,
      kind: "dashboard-feed",
    });
  });
  return items;
}

function mapDashboardPayload(payload: unknown): { items: GovDashActivityItem[]; status: string | null } | null {
  const root = asRecord(payload);
  if (!root) return null;
  const items = [
    ...mapDashboardRows(root, "oag", "nationalSummaries", "OAG national audit summary"),
    ...mapDashboardRows(root, "oag", "countyAudits", "OAG county audit"),
    ...mapDashboardRows(root, "cob", "nationalBudgets", "CoB national budget"),
    ...mapDashboardRows(root, "cob", "countyBudgets", "CoB county budget"),
    ...mapDashboardRows(root, "tiKenya", "cpi", "TI-Kenya CPI"),
    ...mapDashboardRows(root, "tiKenya", "cbts", "TI-Kenya county budget transparency"),
    ...mapDashboardRows(root, "tiKenya", "countyScores", "TI-Kenya county governance"),
    ...mapDashboardRows(root, "eacc", "complianceSummary", "EACC compliance summary"),
  ];
  const status = typeof root.overallStatus === "string" ? root.overallStatus : null;
  return { items, status };
}

async function fetchDashboard(limit: number): Promise<{ items: GovDashActivityItem[]; status: string | null } | null> {
  const upstream = new URL(DASHBOARD_FEEDS_PATH, DASHBOARD_ORIGIN);
  let response: Response;
  try {
    response = await fetch(upstream, {
      headers: { accept: "application/json", "user-agent": "Kenya-GovDash/1.0" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return null;
  }
  const mapped = mapDashboardPayload(payload);
  if (!mapped) return null;
  return { items: mapped.items.slice(0, limit), status: mapped.status };
}

function mapCommit(value: unknown): GovDashActivityItem | null {
  const row = asRecord(value);
  const sha = typeof row?.sha === "string" ? row.sha : "";
  if (!/^[a-f\d]{40}$/i.test(sha)) return null;
  const commit = asRecord(row?.commit);
  const rawMessage = typeof commit?.message === "string" ? commit.message : "";
  const message = plainText(rawMessage.split(/\r?\n/, 1)[0]).slice(0, 180);
  if (!message) return null;
  const author = asRecord(commit?.author);
  const publishedAt = typeof author?.date === "string" ? author.date : null;
  return {
    id: sha,
    title: message,
    publishedAt,
    // Construct the link from the fixed repository and validated SHA rather
    // than accepting an arbitrary URL from an upstream payload.
    url: `${GOVERN_DASH_REPOSITORY_URL}/commit/${sha}`,
    kind: "commit",
  };
}

async function fetchCommitFallback(limit: number): Promise<GovDashActivityItem[]> {
  const upstream = new URL(`/repos/${GOVERN_DASH_REPOSITORY}/commits`, GITHUB_API_ORIGIN);
  upstream.searchParams.set("per_page", String(limit));
  let response: Response;
  try {
    response = await fetch(upstream, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "Kenya-GovDash/1.0",
        "x-github-api-version": "2022-11-28",
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new BadGatewayException(`Kenya GovDash dashboard and public commit activity are unreachable or timed out (${reason})`);
  }
  if (!response.ok) {
    throw new BadGatewayException(`Kenya GovDash public commit fallback returned HTTP ${response.status}`);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new BadGatewayException("Kenya GovDash public commit fallback returned invalid JSON");
  }
  if (!Array.isArray(payload)) {
    throw new BadGatewayException("Kenya GovDash public commit fallback returned an unexpected response");
  }
  return payload.map(mapCommit).filter((item): item is GovDashActivityItem => item !== null);
}

@Controller("govdash")
export class GovDashController {
  /** GET /api/govdash/activity?limit=5 */
  @Get("activity")
  async activity(@Query("limit") limitRaw?: string): Promise<GovDashActivityResponse> {
    const limit = clampInt(limitRaw, DEFAULT_LIMIT, 1, MAX_LIMIT);
    const dashboard = await fetchDashboard(limit);
    if (dashboard) {
      return {
        source: DASHBOARD_ORIGIN,
        fetchedAt: new Date().toISOString(),
        mode: "dashboard",
        status: dashboard.status ?? undefined,
        items: dashboard.items,
      };
    }
    // The fallback is explicit in the response and in the Home UI; it is not
    // presented as though the deployed dashboard supplied these commits.
    const items = await fetchCommitFallback(limit);
    return {
      source: GOVERN_DASH_REPOSITORY_URL,
      fetchedAt: new Date().toISOString(),
      mode: "commit-fallback",
      items,
    };
  }
}
