import { BadGatewayException, Controller, Get, Query } from "@nestjs/common";

/**
 * Same-origin proxy to the Senate Hansard repository (DSpace 7 REST API).
 *
 * Browser fetches to hansardsn.parliament.go.ke are blocked by CORS (and the
 * repository has no public CORS headers), so the SPA calls GET /api/hansard
 * and this controller performs the upstream request server-side:
 *
 *   GET https://hansardsn.parliament.go.ke/server/api/discover/search/objects
 *       ?query=…&dsoType=ITEM&sort=dc.date.issued,DESC&page=…&size=…
 *
 * Failure mode is deliberate: the upstream is occasionally unavailable
 * (HTTP 500 observed 2026-12). Timeouts and upstream errors surface as a
 * clean 502 with a human-readable message so the UI can degrade gracefully.
 */
const UPSTREAM_ORIGIN = "https://hansardsn.parliament.go.ke";
const UPSTREAM_PATH = "/server/api/discover/search/objects";
const UPSTREAM_TIMEOUT_MS = 8_000;
const MAX_QUERY_LEN = 200;
const DEFAULT_SIZE = 10;
const MAX_SIZE = 20;
const MAX_PAGE = 500;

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

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** Narrow an unknown JSON value to a plain object (null when not one). */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Map a DSpace discover/search/objects payload to the app's stable shape. */
function mapDspacePayload(root: unknown): { items: HansardItem[]; totalElements: number } {
  const doc = asRecord(root) ?? {};
  const embedded = asRecord(doc._embedded) ?? {};
  const searchResult = asRecord(embedded.searchResult) ?? embedded;
  const resultEmbedded = asRecord(searchResult._embedded) ?? {};
  const objectsRaw = resultEmbedded.objects ?? embedded.objects;
  const objects: unknown[] = Array.isArray(objectsRaw) ? objectsRaw : [];
  const page = asRecord(searchResult.page) ?? asRecord(embedded.page) ?? {};

  const items: HansardItem[] = [];
  for (const entry of objects) {
    const wrapper = asRecord(entry);
    if (!wrapper) continue;
    const inner = asRecord(wrapper._embedded) ?? {};
    const item =
      asRecord(inner.indexableObject) ?? asRecord(wrapper.indexableObject) ?? wrapper;

    const rawName = item.name;
    const title = typeof rawName === "string" && rawName.trim() !== "" ? rawName : "(untitled)";
    const uuid = typeof item.uuid === "string" ? item.uuid : null;
    const handle = typeof item.handle === "string" ? item.handle : null;

    let issued: string | null = null;
    const metadata = asRecord(item.metadata);
    const issuedValues = metadata?.["dc.date.issued"];
    if (Array.isArray(issuedValues)) {
      const first = asRecord(issuedValues[0]);
      if (first && typeof first.value === "string") issued = first.value;
    }

    const url = handle
      ? `${UPSTREAM_ORIGIN}/handle/${handle}`
      : uuid
        ? `${UPSTREAM_ORIGIN}/items/${uuid}`
        : null;
    if (uuid === null && url === null && title === "(untitled)") continue;
    items.push({ id: uuid, title, issued, url });
  }

  const total = typeof page.totalElements === "number" ? page.totalElements : items.length;
  return { items, totalElements: total };
}

@Controller("hansard")
export class HansardController {
  @Get()
  async search(
    @Query("q") q = "",
    @Query("page") pageRaw?: string,
    @Query("size") sizeRaw?: string,
  ): Promise<HansardSearchResponse> {
    const query = (q ?? "").trim().slice(0, MAX_QUERY_LEN);
    const page = clampInt(pageRaw, 0, 0, MAX_PAGE);
    const size = clampInt(sizeRaw, DEFAULT_SIZE, 1, MAX_SIZE);

    const upstream = new URL(UPSTREAM_PATH, UPSTREAM_ORIGIN);
    upstream.searchParams.set("dsoType", "ITEM");
    upstream.searchParams.set("sort", "dc.date.issued,DESC");
    if (query !== "") upstream.searchParams.set("query", query);
    upstream.searchParams.set("page", String(page));
    upstream.searchParams.set("size", String(size));

    let res: Response;
    try {
      res = await fetch(upstream, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new BadGatewayException(`Senate Hansard repository unreachable (${reason})`);
    }

    if (!res.ok) {
      throw new BadGatewayException(`Senate Hansard repository returned HTTP ${res.status}`);
    }

    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      throw new BadGatewayException("Senate Hansard repository returned invalid JSON");
    }

    const { items, totalElements } = mapDspacePayload(payload);
    return {
      query,
      page,
      size,
      totalElements,
      items,
      source: UPSTREAM_ORIGIN,
    };
  }
}
