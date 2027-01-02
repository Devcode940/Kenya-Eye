import { readJsonBounded } from "./http/bounded-json";
import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  NotFoundException,
  Param,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { DatabaseService } from "./database.service";

interface XPost {
  id: string;
  text: string;
  createdAt: string | null;
  url: string;
  likes: number;
  reposts: number;
  replies: number;
}

interface XFeed {
  status: "ok" | "unlinked" | "disabled";
  username?: string;
  posts: XPost[];
  fetchedAt?: string;
}

interface CacheEntry {
  expiresAt: number;
  value: XFeed;
}

const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 250;
const feedCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<XFeed>>();

function parseXUsername(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || raw.length > 200) return null;
  const urlMatch = raw.match(/^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})\/?$/i);
  const candidate = urlMatch?.[1] ?? raw.replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(candidate) ? candidate : null;
}

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function cacheSet(key: string, value: XFeed): void {
  const now = Date.now();
  for (const [entryKey, entry] of feedCache) {
    if (entry.expiresAt <= now) feedCache.delete(entryKey);
  }
  while (feedCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = feedCache.keys().next().value as string | undefined;
    if (!oldest) break;
    feedCache.delete(oldest);
  }
  feedCache.set(key, { expiresAt: now + CACHE_TTL_MS, value });
}

@Controller("representatives")
export class XPostsController {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Read-only public X feed for a representative whose X handle is explicitly
   * curated in representatives.twitter. The Bearer Token never reaches clients.
   */
  @Get(":id/posts")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async posts(@Param("id") id: string): Promise<XFeed> {
    if (!/^[a-zA-Z0-9_-]{1,120}$/.test(id)) {
      throw new NotFoundException("Representative not found");
    }

    const rows = await this.db.query<{ twitter: string | null }>(
      "SELECT twitter FROM representatives WHERE id = $1 LIMIT 1",
      [id],
    );
    if (!rows[0]) throw new NotFoundException("Representative not found");

    const username = parseXUsername(rows[0].twitter);
    if (!username) return { status: "unlinked", posts: [] };

    const token = process.env.X_BEARER_TOKEN?.trim();
    if (!token) return { status: "disabled", username, posts: [] };

    const cacheKey = username.toLowerCase();
    const cached = feedCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const active = inFlight.get(cacheKey);
    if (active) return active;
    // Bound concurrent upstream work across distinct accounts in warm instances.
    if (inFlight.size >= 100) {
      throw new ServiceUnavailableException("X feed capacity is temporarily busy");
    }

    const task = this.fetchFeed(username, token)
      .then((value) => {
        cacheSet(cacheKey, value);
        return value;
      })
      .finally(() => {
        inFlight.delete(cacheKey);
      });
    inFlight.set(cacheKey, task);
    return task;
  }

  private async fetchFeed(username: string, token: string): Promise<XFeed> {
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const lookupUrl = new URL(`https://api.x.com/2/users/by/username/${encodeURIComponent(username)}`);
    lookupUrl.searchParams.set("user.fields", "name,username");

    let lookup: Response;
    try {
      lookup = await fetch(lookupUrl, { headers, signal: AbortSignal.timeout(5_000) });
    } catch {
      throw new ServiceUnavailableException("X is temporarily unavailable");
    }
    if (lookup.status === 429) {
      const retryAfter = Number(lookup.headers.get("retry-after") ?? 60);
      throw new HttpException(
        { statusCode: 503, message: "X API rate limit reached", retryAfterSeconds: Number.isFinite(retryAfter) ? Math.max(1, Math.min(retryAfter, 3600)) : 60 },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!lookup.ok) throw new ServiceUnavailableException("Unable to retrieve this official X account");

    const lookupBody: unknown = await readJsonBounded(lookup, 128 * 1024).catch(() => null);
    const user = (lookupBody as { data?: { id?: unknown; username?: unknown } } | null)?.data;
    if (
      typeof user?.id !== "string" ||
      !/^\d{1,20}$/.test(user.id) ||
      typeof user.username !== "string" ||
      user.username.toLowerCase() !== username.toLowerCase()
    ) {
      // A renamed or mismatched upstream account must never be attributed to
      // the representative whose curated handle was requested.
      throw new ServiceUnavailableException("The linked X account could not be verified");
    }

    const postsUrl = new URL(`https://api.x.com/2/users/${user.id}/tweets`);
    postsUrl.searchParams.set("max_results", "10");
    postsUrl.searchParams.set("exclude", "retweets,replies");
    postsUrl.searchParams.set("tweet.fields", "created_at,public_metrics");
    let response: Response;
    try {
      response = await fetch(postsUrl, { headers, signal: AbortSignal.timeout(5_000) });
    } catch {
      throw new ServiceUnavailableException("X is temporarily unavailable");
    }
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("retry-after") ?? 60);
      throw new HttpException(
        { statusCode: 503, message: "X API rate limit reached", retryAfterSeconds: Number.isFinite(retryAfter) ? Math.max(1, Math.min(retryAfter, 3600)) : 60 },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    if (!response.ok) throw new ServiceUnavailableException("Unable to retrieve posts from X");

    const body: unknown = await readJsonBounded(response, 512 * 1024).catch(() => null);
    const rawPosts = (body as { data?: unknown } | null)?.data;
    const posts: XPost[] = Array.isArray(rawPosts)
      ? rawPosts.slice(0, 10).flatMap((raw): XPost[] => {
          if (!raw || typeof raw !== "object") return [];
          const post = raw as { id?: unknown; text?: unknown; created_at?: unknown; public_metrics?: unknown };
          if (typeof post.id !== "string" || !/^\d{1,25}$/.test(post.id) || typeof post.text !== "string") return [];
          const metrics = post.public_metrics && typeof post.public_metrics === "object"
            ? post.public_metrics as Record<string, unknown>
            : {};
          const createdAt = typeof post.created_at === "string" && Number.isFinite(Date.parse(post.created_at))
            ? post.created_at
            : null;
          return [{
            id: post.id,
            text: post.text.slice(0, 10_000),
            createdAt,
            url: `https://x.com/${encodeURIComponent(username)}/status/${post.id}`,
            likes: safeCount(metrics.like_count),
            reposts: safeCount(metrics.retweet_count),
            replies: safeCount(metrics.reply_count),
          }];
        })
      : [];

    return {
      status: "ok",
      username,
      posts,
      fetchedAt: new Date().toISOString(),
    };
  }
}
