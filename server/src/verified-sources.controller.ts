import { Controller, Get, Query } from "@nestjs/common";
import { DatabaseService } from "./database.service";

/**
 * Verified-data layer — source registry (one record per official / high-trust
 * source category). Distinguishes primary official Kenyan sources from
 * secondary international sources (World Bank / IMF, cross-check only) in the
 * data model; each record carries its retrieval method, ingestion status
 * (figures-ingested vs registered explicit gaps) and which datasets consume it.
 *
 * The registry is ingested at build time by
 * ingestion/verification/fetch_verified_sources.mjs into
 * kenya-county-data/data/verified-sources/verified-sources.json (source of
 * truth) and seeded into the verified_sources table — thin read model:
 *
 *   GET /api/verified-sources
 *   GET /api/verified-sources?category=cbk
 *   GET /api/verified-sources?tier=primary|secondary
 *   GET /api/verified-sources?status=figures-ingested|registered
 *
 * Filters combine with AND; an unknown enum value yields [].
 */
const TIERS = new Set(["primary", "secondary"]);
const STATUSES = new Set(["figures-ingested", "registered"]);
const CATEGORIES = new Set([
  "cbk",
  "pdmo",
  "treasury",
  "cob",
  "oag",
  "eacc-odpp",
  "ppra-ppard",
  "knbs",
  "gazette",
  "crb",
  "wb-imf",
]);

export interface VerifiedSourceRow {
  id: string;
  category: string;
  publisher: string;
  tier: "primary" | "secondary";
  officialUrl: string;
  retrieval: string;
  status: "figures-ingested" | "registered";
  usedIn: string[];
  notes: string;
  lastUpdated: string;
}

interface VerifiedSourceDbRow {
  id: string;
  category: string;
  publisher: string;
  tier: string;
  official_url: string;
  retrieval: string;
  status: string;
  used_in: string;
  notes: string;
  last_updated: string;
}

function mapRow(r: VerifiedSourceDbRow): VerifiedSourceRow {
  let usedIn: string[] = [];
  try {
    const parsed: unknown = JSON.parse(r.used_in);
    if (Array.isArray(parsed)) usedIn = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    usedIn = [];
  }
  return {
    id: r.id,
    category: r.category,
    publisher: r.publisher,
    tier: r.tier as VerifiedSourceRow["tier"],
    officialUrl: r.official_url,
    retrieval: r.retrieval,
    status: r.status as VerifiedSourceRow["status"],
    usedIn,
    notes: r.notes,
    lastUpdated: r.last_updated,
  };
}

@Controller("verified-sources")
export class VerifiedSourcesController {
  constructor(private readonly db: DatabaseService) {}

  @Get()
  async list(
    @Query("category") category: string | undefined,
    @Query("tier") tier: string | undefined,
    @Query("status") status: string | undefined,
  ): Promise<VerifiedSourceRow[]> {
    const where: string[] = [];
    const params: string[] = [];

    if (category !== undefined && category !== "") {
      if (!CATEGORIES.has(category)) return [];
      params.push(category);
      where.push(`category = $${params.length}`);
    }
    if (tier !== undefined && tier !== "") {
      if (!TIERS.has(tier)) return [];
      params.push(tier);
      where.push(`tier = $${params.length}`);
    }
    if (status !== undefined && status !== "") {
      if (!STATUSES.has(status)) return [];
      params.push(status);
      where.push(`status = $${params.length}`);
    }

    const rows = await this.db.query<VerifiedSourceDbRow>(
      `SELECT id, category, publisher, tier, official_url, retrieval, status,
              used_in, notes, last_updated
         FROM verified_sources
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY CASE tier WHEN 'primary' THEN 0 ELSE 1 END, category, id`,
      params,
    );
    return rows.map(mapRow);
  }
}
