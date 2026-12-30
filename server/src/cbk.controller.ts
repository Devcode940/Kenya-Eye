import { BadGatewayException, BadRequestException, Controller, Get, Query } from "@nestjs/common";

/**
 * Same-origin proxy for the Central Bank of Kenya's public WordPress API and
 * daily exchange-rate page. The browser never needs CORS access to CBK.
 *
 * Category queries are deliberately made one category at a time: WordPress
 * treats a comma-separated categories parameter as an OR query.
 */
const CBK_ORIGIN = "https://www.centralbank.go.ke";
const CBK_TIMEOUT_MS = 8_000;
const DEFAULT_FEED_LIMIT = 3;
const MAX_FEED_LIMIT = 5;
const MAX_EXCHANGE_RATES = 10;

export interface CbkCategory {
  slug: string;
  id: number;
  name: string;
}

/** All public CBK categories exposed by the official categories endpoint. */
export const CBK_CATEGORIES: readonly CbkCategory[] = [
  { slug: "banking-sector", id: 13, name: "Banking Sector" },
  { slug: "monetary-policy", id: 15, name: "Monetary Policy" },
  { slug: "events", id: 1, name: "Events" },
  { slug: "financial-sector", id: 161, name: "Financial sector" },
  { slug: "foreign-exchange", id: 14, name: "Foreign Exchange" },
  { slug: "general", id: 12, name: "General" },
  { slug: "payment-systems", id: 21, name: "Payment Systems" },
  { slug: "survey", id: 162, name: "Survey" },
  { slug: "tcc", id: 164, name: "TCC" },
];

export interface CbkFeedItem {
  id: number;
  title: string;
  excerpt: string;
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

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  rsquo: "’",
};

/** Convert WordPress's HTML excerpt to plain text; React remains the XSS boundary. */
function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  const withoutTags = value.replace(/<[^>]*>/g, " ");
  const decoded = withoutTags.replace(/&(#x[\da-f]+|#\d+|[a-z][\da-z]+);/gi, (match: string, entity: string) => {
    if (entity.startsWith("#")) {
      const hexadecimal = entity[1]?.toLowerCase() === "x";
      const number = Number.parseInt(entity.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (Number.isFinite(number) && number >= 0 && number <= 0x10ffff) {
        try {
          return String.fromCodePoint(number);
        } catch {
          return match;
        }
      }
      return match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
  return decoded.replace(/\s+/g, " ").trim();
}

function safePostUrl(raw: unknown, id: number): string {
  if (typeof raw === "string") {
    try {
      const url = new URL(raw);
      if (
        url.protocol === "https:" &&
        (url.hostname === "centralbank.go.ke" || url.hostname === "www.centralbank.go.ke")
      ) {
        return url.toString();
      }
    } catch {
      // Fall through to the canonical WordPress permalink for this post ID.
    }
  }
  return `${CBK_ORIGIN}/?p=${id}`;
}

function mapPost(value: unknown): CbkFeedItem | null {
  const post = asRecord(value);
  if (!post) return null;
  const id = typeof post.id === "number" ? post.id : Number(post.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const title = plainText(asRecord(post.title)?.rendered);
  if (!title) return null;
  const publishedAt =
    typeof post.date_gmt === "string"
      ? post.date_gmt
      : typeof post.date === "string"
        ? post.date
        : null;
  const categoryIds = Array.isArray(post.categories)
    ? post.categories.map(Number).filter((category) => Number.isInteger(category) && category > 0)
    : [];
  return {
    id,
    title,
    excerpt: plainText(asRecord(post.excerpt)?.rendered).slice(0, 600),
    publishedAt,
    url: safePostUrl(post.link, id),
    categoryIds,
  };
}

function upstreamError(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return `Central Bank of Kenya is unreachable or timed out (${reason})`;
}

async function fetchCategory(category: CbkCategory, limit: number): Promise<CbkCategoryFeed> {
  const base = { slug: category.slug, id: category.id, name: category.name };
  const upstream = new URL("/wp-json/wp/v2/posts", CBK_ORIGIN);
  upstream.searchParams.set("categories", String(category.id));
  upstream.searchParams.set("per_page", String(limit));
  upstream.searchParams.set("orderby", "date");
  upstream.searchParams.set("order", "desc");
  upstream.searchParams.set("_fields", "id,date_gmt,date,link,title,excerpt,categories");

  let response: Response;
  try {
    response = await fetch(upstream, {
      headers: { accept: "application/json", "user-agent": "Kenya-GovDash/1.0" },
      signal: AbortSignal.timeout(CBK_TIMEOUT_MS),
    });
  } catch (error) {
    return { ...base, status: "error", items: [], error: upstreamError(error) };
  }
  if (!response.ok) {
    return { ...base, status: "error", items: [], error: `Central Bank of Kenya returned HTTP ${response.status}` };
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return { ...base, status: "error", items: [], error: "Central Bank of Kenya returned invalid JSON" };
  }
  if (!Array.isArray(payload)) {
    return { ...base, status: "error", items: [], error: "Central Bank of Kenya returned an unexpected response" };
  }

  const items = payload.map(mapPost).filter((item): item is CbkFeedItem => item !== null);
  return { ...base, status: items.length === 0 ? "empty" : "ok", items };
}

const CURRENCY_CODES: Record<string, string> = {
  "US DOLLAR": "USD",
  "STERLING POUND": "GBP",
  EURO: "EUR",
  "SOUTH AFRICAN RAND": "ZAR",
  "UGANDA SHILLING": "UGX",
  "TANZANIA SHILLING": "TZS",
  "RWANDA FRANC": "RWF",
  "BURUNDIAN FRANC": "BIF",
  "AE DIRHAM": "AED",
  "CANADIAN DOLLAR": "CAD",
};

/** Parse the official daily table without executing or trusting page markup. */
function parseExchangeRates(html: string): CbkExchangeRate[] {
  const rates: CbkExchangeRate[] = [];
  const seen = new Set<string>();
  for (const row of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = Array.from(row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi), (cell) =>
      plainText(cell[1]),
    );
    if (cells.length < 3) continue;
    const date = cells[0].match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/)?.[0];
    const currencyKey = cells[1].replace(/\s+/g, " ").trim().toUpperCase();
    const code = CURRENCY_CODES[currencyKey];
    const rateText = cells.slice(2).join(" ").match(/\d[\d,]*\.\d+/)?.[0];
    if (!date || !code || !rateText) continue;
    const rate = Number(rateText.replace(/,/g, ""));
    if (!Number.isFinite(rate) || rate <= 0) continue;
    const key = `${date}|${code}|${rate}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rates.push({ date, currency: cells[1], code, rate });
    if (rates.length >= MAX_EXCHANGE_RATES) break;
  }
  return rates;
}

@Controller("cbk")
export class CbkController {
  /** GET /api/cbk/feed?limit=3&category=banking-sector */
  @Get("feed")
  async feed(
    @Query("limit") limitRaw?: string,
    @Query("category") categoryRaw?: string,
  ): Promise<CbkFeedResponse> {
    const limit = clampInt(limitRaw, DEFAULT_FEED_LIMIT, 1, MAX_FEED_LIMIT);
    const category = typeof categoryRaw === "string" && categoryRaw !== ""
      ? CBK_CATEGORIES.find((item) => item.slug === categoryRaw)
      : undefined;
    if (categoryRaw && !category) throw new BadRequestException("Unknown CBK category");
    const selected = category ? [category] : CBK_CATEGORIES;
    // A category failure is represented in its own result so the Home UI can
    // show a useful partial feed instead of losing every other category.
    const categories = await Promise.all(selected.map((item) => fetchCategory(item, limit)));
    return { source: CBK_ORIGIN, fetchedAt: new Date().toISOString(), categories };
  }

  /** GET /api/cbk/exchange-rates — the CBK daily KES table. */
  @Get("exchange-rates")
  async exchangeRates(): Promise<CbkExchangeRatesResponse> {
    const upstream = new URL("/exchange-rates/", CBK_ORIGIN);
    let response: Response;
    try {
      response = await fetch(upstream, {
        headers: { accept: "text/html", "user-agent": "Kenya-GovDash/1.0" },
        signal: AbortSignal.timeout(CBK_TIMEOUT_MS),
      });
    } catch (error) {
      throw new BadGatewayException(upstreamError(error));
    }
    if (!response.ok) {
      throw new BadGatewayException(`Central Bank of Kenya returned HTTP ${response.status}`);
    }

    let html: string;
    try {
      html = await response.text();
    } catch {
      throw new BadGatewayException("Central Bank of Kenya returned an unreadable exchange-rate page");
    }
    return {
      sourceUrl: `${CBK_ORIGIN}/exchange-rates/`,
      fetchedAt: new Date().toISOString(),
      rates: parseExchangeRates(html),
    };
  }
}
