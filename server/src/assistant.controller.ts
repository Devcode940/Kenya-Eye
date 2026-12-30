import { Body, Controller, HttpException, HttpStatus, Post, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { DatabaseService } from "./database.service";
import { SupporterAuthGuard } from "./supporter/supporter-auth.guard";
import { SupporterAiGuard } from "./supporter/supporter-ai.guard";
import { enrichWithGemini, geminiConfig } from "./assistant/gemini";
import {
  answer,
  EMPTY_DATA,
  planRequest,
  type AssistantData,
  type AssistantAnswer,
  type AbsRow,
  type CecmRow,
  type FindingRow,
  type OpinionRow,
  type PendingRow,
  type RepRow,
  type TenderRow,
  type VoicePostRow,
  type VoiceScopeData,
} from "./assistant/answer-engine";

/**
 * Data-grounded assistant — POST /api/assistant/ask
 *
 * Answers questions about the dashboard's own records in plain language. The
 * controller only resolves the request (intent, counties in scope) and fetches
 * the relevant rows from the same tables every other read controller uses; the
 * pure engine composes the text strictly from those rows. Every figure carries
 * its source, missing records become explicit gap statements, and questions the
 * datasets cannot answer fall back to a stated limitation — nothing is
 * retrieved from outside the application and nothing is invented.
 *
 * Body: { question: string (1..600), county?: string } — `county` is the UI
 * scope hint (the county page the user is viewing); counties named inside the
 * question take precedence.
 */
class AskDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(600)
  question!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  county?: string;
}

/** Exact-match variants: "Nakuru", "Nakuru County", "County Government of Nakuru". */
function entityVariants(names: string[]): string[] {
  const variants: string[] = [];
  for (const n of names) variants.push(n, `${n} County`, `County Government of ${n}`);
  return variants;
}

const ABS_COLS =
  "level, entity, fiscal_year, reporting_period, approved_budget_m, actual_expenditure_m, overall_absorption_pct, recurrent_absorption_pct, development_absorption_pct, source, source_url, source_report_date, last_updated";
const PENDING_COLS = "level, entity, fiscal_year, as_of, amount_m, source, source_url, source_report_date, last_updated";
const FINDING_COLS = "level, entity, fiscal_year, summary, key_issues, source, source_url, source_report_date, last_updated";
const OPINION_COLS =
  "level, entity, fiscal_year, opinion, audited_n, unmodified_n, qualified_n, adverse_n, disclaimer_n, source, source_url, source_report_date, last_updated";

@Controller("assistant")
export class AssistantController {
  constructor(private readonly db: DatabaseService) {}

  @Post("ask")
  @UseGuards(SupporterAuthGuard, SupporterAiGuard)
  async ask(@Body() dto: AskDto): Promise<AssistantAnswer> {
    const countyRows = await this.db.query<{ name: string }>("SELECT name FROM counties ORDER BY name");
    const allNames = countyRows.map((r) => r.name);

    // UI scope hint: canonicalise against the dataset; an unknown county is
    // reported as an explicit gap rather than silently dropped.
    let scopeCounty: string | null = null;
    let invalidCounty: string | undefined;
    if (dto.county && dto.county.trim()) {
      const wanted = dto.county.trim().toLowerCase();
      const hit = allNames.find((n) => n.toLowerCase() === wanted);
      if (hit) scopeCounty = hit;
      else invalidCounty = dto.county.trim();
    }

    const plan = planRequest(dto.question, scopeCounty, invalidCounty, allNames);

    // Counties named in the question must exist in the dataset (they were
    // matched from it, but double-check before querying).
    const counties = plan.counties.filter((c) => allNames.includes(c));
    plan.counties = counties;

    const needsCountyRows = counties.length > 0;
    const data: AssistantData = {
      ...EMPTY_DATA,
      absorption: { county: [], national: [] },
      pending: { county: [], national: [] },
      findings: { county: [], national: [] },
      opinions: { county: [], national: [] },
    };

    const wantsDataset =
      plan.intent === "absorption" ||
      plan.intent === "pending-bills" ||
      plan.intent === "audit-opinions" ||
      plan.intent === "audit-findings" ||
      plan.intent === "compare";

    if (wantsDataset) {
      const [absCounty, absNat, penCounty, penNat, findCounty, findNat, opCounty, opNat] = await Promise.all([
        needsCountyRows ? this.absorptionByCounties(counties) : Promise.resolve([]),
        this.absorptionNational(),
        needsCountyRows ? this.pendingByCounties(counties) : Promise.resolve([]),
        this.pendingNational(),
        needsCountyRows ? this.findingsByCounties(counties) : Promise.resolve([]),
        this.findingsNational(),
        needsCountyRows ? this.opinionsByCounties(counties) : Promise.resolve([]),
        this.opinionsNational(),
      ]);
      data.absorption = { county: absCounty, national: absNat };
      data.pending = { county: penCounty, national: penNat };
      data.findings = { county: findCounty, national: findNat };
      data.opinions = { county: opCounty, national: opNat };
    }

    if (plan.intent === "tender-anomalies" && counties.length > 0) {
      data.tenders = await this.tendersByCounties(counties);
    } else if (plan.intent === "tender-anomalies") {
      const total = await this.db.queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM tender_anomalies");
      data.tenderTotal = Number(total?.n ?? 0);
    }

    if (plan.intent === "cecms" && counties.length > 0) {
      data.cecms = await this.cecmsByCounties(counties);
    }

    if (plan.intent === "citizen-feedback" && !plan.invalidCounty) {
      data.voice = await this.voiceScope(counties.length > 0 ? counties[0] : null);
    }

    if (plan.intent === "representatives" && counties.length > 0) {
      const codeRows = await this.db.query<{ code: number }>(
        `SELECT code FROM counties WHERE name IN (${counties.map((_, i) => `$${i + 1}`).join(", ")})`,
        counties,
      );
      const codes = codeRows.map((r) => r.code);
      if (codes.length > 0) {
        data.reps = await this.db.query<RepRow>(
          `SELECT full_name, title, party, level, jurisdiction, bio_source, verified
             FROM representatives
            WHERE county_code IN (${codes.map((_, i) => `$${i + 1}`).join(", ")})
            ORDER BY title, full_name`,
          codes,
        );
      }
    }

    const result = answer(plan, data);
    result.engine = "deterministic";

    // Optional Gemini layer: rewrite only short/detailed, only from the
    // engine's own text, numeric-tripwire-checked (see assistant/gemini.ts).
    // Fallback/capabilities answers carry no dataset facts — never rewrite.
    const gemini = geminiConfig();
    if (gemini && plan.intent !== "fallback" && plan.intent !== "capabilities") {
      const rich = await enrichWithGemini(gemini, {
        question: dto.question,
        intent: plan.intent,
        scope: scopeCounty ?? (plan.counties.length > 1 ? "mixed" : "national"),
        engine: result,
      });
      if (rich) {
        result.short = rich.short;
        result.detailed = rich.detailed;
        result.engine = "gemini";
      }
    }

    // Hard invariant: an answer that states money or percentage figures must
    // cite at least one source — enforced as a server-side tripwire on the
    // final text (Gemini output included).
    const figureText = `${result.short} ${result.detailed} ${result.points.join(" ")}`;
    if (result.sources.length === 0 && /Kshs?|\d+\.\d+%|\d+%/.test(figureText)) {
      throw new HttpException("assistant answer would state figures without a source", HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return result;
  }

  /* ----------------------------- row fetchers ---------------------------- */

  private async absorptionByCounties(names: string[]): Promise<AbsRow[]> {
    const variants = entityVariants(names);
    return this.db.query<AbsRow>(
      `SELECT ${ABS_COLS} FROM budget_absorption WHERE entity IN (${variants.map((_, i) => `$${i + 1}`).join(", ")}) ORDER BY fiscal_year DESC LIMIT 10`,
      variants,
    );
  }

  private absorptionNational(): Promise<AbsRow[]> {
    return this.db.query<AbsRow>(
      `SELECT ${ABS_COLS} FROM budget_absorption WHERE level = 'national' ORDER BY fiscal_year DESC LIMIT 3`,
    );
  }

  private async pendingByCounties(names: string[]): Promise<PendingRow[]> {
    const variants = entityVariants(names);
    return this.db.query<PendingRow>(
      `SELECT ${PENDING_COLS} FROM pending_bills WHERE entity IN (${variants.map((_, i) => `$${i + 1}`).join(", ")}) ORDER BY fiscal_year DESC LIMIT 10`,
      variants,
    );
  }

  private pendingNational(): Promise<PendingRow[]> {
    return this.db.query<PendingRow>(
      `SELECT ${PENDING_COLS} FROM pending_bills WHERE level = 'national' ORDER BY fiscal_year DESC LIMIT 3`,
    );
  }

  private async findingsByCounties(names: string[]): Promise<FindingRow[]> {
    const variants = entityVariants(names);
    return this.db.query<FindingRow>(
      `SELECT ${FINDING_COLS} FROM audit_findings WHERE entity IN (${variants.map((_, i) => `$${i + 1}`).join(", ")}) ORDER BY fiscal_year DESC LIMIT 10`,
      variants,
    );
  }

  private findingsNational(): Promise<FindingRow[]> {
    return this.db.query<FindingRow>(`SELECT ${FINDING_COLS} FROM audit_findings WHERE level = 'national' ORDER BY id`);
  }

  private async opinionsByCounties(names: string[]): Promise<OpinionRow[]> {
    const variants = entityVariants(names);
    return this.db.query<OpinionRow>(
      `SELECT ${OPINION_COLS} FROM audit_opinions WHERE entity IN (${variants.map((_, i) => `$${i + 1}`).join(", ")}) ORDER BY fiscal_year DESC LIMIT 10`,
      variants,
    );
  }

  private opinionsNational(): Promise<OpinionRow[]> {
    return this.db.query<OpinionRow>(
      `SELECT ${OPINION_COLS} FROM audit_opinions WHERE level = 'national' ORDER BY fiscal_year DESC LIMIT 3`,
    );
  }

  private tendersByCounties(names: string[]): Promise<TenderRow[]> {
    const variants = entityVariants(names);
    return this.db.query<TenderRow>(
      `SELECT entity, anomaly_type, amount_kes, status, reporting_date, source, source_url, last_updated
         FROM tender_anomalies
        WHERE entity IN (${variants.map((_, i) => `$${i + 1}`).join(", ")})
        ORDER BY reporting_date DESC
        LIMIT 20`,
      variants,
    );
  }

  private cecmsByCounties(names: string[]): Promise<CecmRow[]> {
    return this.db.query<CecmRow>(
      `SELECT county, name, portfolio, appointment_date, source, source_url, last_updated
         FROM cecm_records
        WHERE county IN (${names.map((_, i) => `$${i + 1}`).join(", ")})
        ORDER BY portfolio`,
      names,
    );
  }

  /** Published Citizen Voice rows for one county (or the national scope). */
  private async voiceScope(county: string | null): Promise<VoiceScopeData> {
    let scopeCond: string;
    let scopeParams: (string | number)[];
    if (county) {
      const codeRow = await this.db.queryOne<{ code: number }>("SELECT code FROM counties WHERE name = $1", [county]);
      if (!codeRow) return { posts: [], total: 0, mediaImages: 0, mediaVideos: 0, commentTotal: 0 };
      scopeCond = "p.county_code = $1";
      scopeParams = [codeRow.code];
    } else {
      scopeCond = "p.county_code IS NULL";
      scopeParams = [];
    }

    const posts = await this.db.query<VoicePostRow>(
      `SELECT p.id, p.kind, c.name AS county_name, p.title, p.body, p.author, p.created_at, p.rating,
              (SELECT COUNT(*) FROM citizen_comments cc WHERE cc.post_id = p.id AND cc.status = 'published') AS comment_count
         FROM citizen_posts p
         LEFT JOIN counties c ON c.code = p.county_code
        WHERE p.status = 'published' AND ${scopeCond}
        ORDER BY p.created_at DESC, p.id DESC
        LIMIT 50`,
      scopeParams,
    );
    const totalRow = await this.db.queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n FROM citizen_posts p WHERE p.status = 'published' AND ${scopeCond}`,
      scopeParams,
    );
    const mediaRows = await this.db.query<{ kind: string; n: number }>(
      `SELECT m.kind, COUNT(*) AS n
         FROM citizen_post_media m
         JOIN citizen_posts p ON p.id = m.post_id
        WHERE p.status = 'published' AND ${scopeCond}
        GROUP BY m.kind`,
      scopeParams,
    );
    const commentRow = await this.db.queryOne<{ n: number }>(
      `SELECT COUNT(*) AS n
         FROM citizen_comments cc
         JOIN citizen_posts p ON p.id = cc.post_id
        WHERE cc.status = 'published' AND p.status = 'published' AND ${scopeCond}`,
      scopeParams,
    );

    const media = { mediaImages: 0, mediaVideos: 0 };
    for (const m of mediaRows) {
      if (m.kind === "image") media.mediaImages = Number(m.n);
      else if (m.kind === "video") media.mediaVideos = Number(m.n);
    }
    return {
      posts,
      total: Number(totalRow?.n ?? 0),
      commentTotal: Number(commentRow?.n ?? 0),
      ...media,
    };
  }
}
