/**
 * Grounded answer engine for the data assistant.
 *
 * Pure, deterministic functions: a request plan is derived from the question
 * (intent, counties mentioned, whether the user asked for a meaning), and the
 * answer is composed strictly from dataset rows the controller fetched. Every
 * figure in an answer comes from a row field; every official metric or report
 * carries its source; anything absent from the datasets becomes an explicit
 * gap statement instead of an estimate. No text is generated beyond restating,
 * labelling and plainly interpreting what the rows state.
 */

export type AssistantIntent =
  | "capabilities"
  | "compare"
  | "citizen-feedback"
  | "absorption"
  | "pending-bills"
  | "audit-opinions"
  | "audit-findings"
  | "tender-anomalies"
  | "cecms"
  | "representatives"
  | "fallback";

export interface SourceRef {
  label: string;
  url?: string;
  reportDate?: string;
  lastUpdated?: string;
}

export interface AssistantAnswer {
  intent: AssistantIntent;
  scope: { county: string | null; level: "county" | "national" | "mixed" };
  /** Short clarifying answer — one to three sentences. */
  short: string;
  /** Longer plain-language explanation of the same grounded facts. */
  detailed: string;
  points: string[];
  sources: SourceRef[];
  gaps: string[];
  generatedAt: string;
  /** Which layer produced short/detailed: the deterministic engine, or the
   * optional Gemini rewrite of it (sources/gaps always stay engine-owned). */
  engine?: "deterministic" | "gemini";
}

export interface PlanRequest {
  intent: AssistantIntent;
  /** The original question, lowercased — composers may re-inspect it. */
  question: string;
  /** Canonical county names the answer must cover (may be empty). */
  counties: string[];
  /** County from the UI context (county page), when valid. */
  scopeCounty: string | null;
  /** Set when the UI context county is not part of the 47-county dataset. */
  invalidCounty?: string;
  /** True when the question asks what a term means rather than for figures. */
  wantsMeaning: boolean;
  /** Compare intent sides: county names and/or "national". */
  sides: string[];
}

/* ------------------------- row shapes (DB columns) ------------------------ */

export interface AbsRow {
  level: string;
  entity: string | null;
  fiscal_year: string;
  reporting_period: string;
  approved_budget_m: number;
  actual_expenditure_m: number;
  overall_absorption_pct: number;
  recurrent_absorption_pct: number | null;
  development_absorption_pct: number | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

export interface PendingRow {
  level: string;
  entity: string | null;
  fiscal_year: string;
  as_of: string;
  amount_m: number;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

export interface FindingRow {
  level: string;
  entity: string | null;
  fiscal_year: string | null;
  summary: string;
  key_issues: string;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

export interface OpinionRow {
  level: string;
  entity: string | null;
  fiscal_year: string;
  opinion: string | null;
  audited_n: number | null;
  unmodified_n: number | null;
  qualified_n: number | null;
  adverse_n: number | null;
  disclaimer_n: number | null;
  source: string;
  source_url: string;
  source_report_date: string;
  last_updated: string;
}

export interface TenderRow {
  entity: string;
  anomaly_type: string;
  amount_kes: number | null;
  status: string;
  reporting_date: string;
  source: string;
  source_url: string;
  last_updated: string;
}

export interface CecmRow {
  county: string;
  name: string;
  portfolio: string;
  appointment_date: string | null;
  source: string;
  source_url: string;
  last_updated: string;
}

export interface RepRow {
  full_name: string;
  title: string;
  party: string | null;
  level: string;
  jurisdiction: string;
  bio_source: string | null;
  verified: number;
}

/** Published citizen submissions for the requested scope (Voice tables). */
export interface VoicePostRow {
  id: string;
  kind: string;
  county_name: string | null;
  title: string;
  body: string;
  author: string;
  created_at: string;
  rating: number | null;
  comment_count: number;
}

export interface VoiceScopeData {
  /** Newest-first published posts for the scope (capped by the controller). */
  posts: VoicePostRow[];
  /** Total published posts in the scope (may exceed posts.length). */
  total: number;
  mediaImages: number;
  mediaVideos: number;
  commentTotal: number;
}

export interface AssistantData {
  absorption: { county: AbsRow[]; national: AbsRow[] };
  pending: { county: PendingRow[]; national: PendingRow[] };
  findings: { county: FindingRow[]; national: FindingRow[] };
  opinions: { county: OpinionRow[]; national: OpinionRow[] };
  tenders: TenderRow[];
  /** Total tender-anomaly rows in the dataset (no-county questions). */
  tenderTotal: number;
  cecms: CecmRow[];
  reps: RepRow[];
  voice: VoiceScopeData;
}

export const EMPTY_DATA: AssistantData = {
  absorption: { county: [], national: [] },
  pending: { county: [], national: [] },
  findings: { county: [], national: [] },
  opinions: { county: [], national: [] },
  tenders: [],
  tenderTotal: 0,
  cecms: [],
  reps: [],
  voice: { posts: [], total: 0, mediaImages: 0, mediaVideos: 0, commentTotal: 0 },
};

/* ------------------------------ plain wording ----------------------------- */

/** Amounts are published in Ksh millions — same display convention as the app. */
function fmtM(millions: number): string {
  if (millions >= 1_000_000) return `Kshs ${(millions / 1_000_000).toFixed(2)}T`;
  if (millions >= 1_000) return `Kshs ${(millions / 1_000).toFixed(1)}B`;
  return `Kshs ${Math.round(millions).toLocaleString("en-US")}M`;
}

function fmtPct(pct: number): string {
  return `${pct.toFixed(1)}%`;
}

function fmtKes(kes: number): string {
  return `Ksh ${Math.round(kes).toLocaleString("en-US")}`;
}

const PERIOD_LABEL: Record<string, string> = {
  quarter: "quarterly report",
  "half-year": "half-year report",
  annual: "annual report",
};

export const OPINION_MEANING: Record<string, string> = {
  Unmodified: "the auditor found nothing materially wrong — the accounts give a true and fair view.",
  Qualified: "the accounts are mostly fair, but the auditor lists specific matters where figures could not be verified or are misstated.",
  Adverse: "problems are so widespread that the auditor says the accounts as a whole are not a true and fair view.",
  Disclaimer: "the auditor could not obtain enough evidence to form any opinion on the accounts.",
};

const DEF_ABSORPTION =
  "Budget absorption (budget utilisation) is the share of an approved budget that has actually been spent by a reporting date — a spending-rate measure published by the Controller of Budget in its Budget Implementation Review Reports. It says how fast money is being spent, not whether it was spent well.";
const DEF_PENDING =
  "Pending bills are unpaid obligations for goods, works or services already delivered — money a government owes but has not yet paid. The dashboard keeps the Controller of Budget and Auditor-General measures as separate published figures; they are different definitions and are never added together.";
const DEF_TENDER =
  "A tender anomaly is a procurement practice flagged in an official audit or investigation — for example restricted or direct procurement abuse, tender splitting, conflict of interest, or missing documentation. A flag records what an official source reported at a stated status (flagged in audit, under investigation, charged, resolved); it is not by itself a court verdict.";
const DEF_CECM =
  "A CECM (County Executive Committee Member) is a senior county official the Governor nominates and the county assembly approves to head a county department such as finance or health. Together with the Governor they form the County Executive Committee that runs the county's day-to-day government.";
const DEF_FINDINGS =
  "Auditor-General findings are summaries of statements attributed to cited audit-report extracts about irregularities, unsupported expenditure or non-compliance with financial and procurement law. Each record identifies whether evidence was directly retrieved from an official publisher or relayed through a secondary source; a media relay must never be described as direct official evidence.";
const DEF_FISCAL_YEAR =
  "Fiscal years here are written the Kenyan government way: 2023/24 runs from 1 July 2023 to 30 June 2024.";

const REP_ROLE_MEANING: Array<{ test: RegExp; meaning: string }> = [
  { test: /^governor/i, meaning: "the Governor is the county's elected chief executive, heading the county government." },
  { test: /^deputy governor/i, meaning: "the Deputy Governor assists the Governor and acts in the Governor's absence." },
  { test: /^senator/i, meaning: "the Senator represents the county in the Senate, the upper house of Parliament, with a focus on county interests and legislation affecting counties." },
  { test: /^woman representative/i, meaning: "the Woman Representative holds the county's dedicated seat in the National Assembly, focused on women's affairs and county-level advocacy." },
  { test: /^mp/i, meaning: "an MP (Member of Parliament) represents a constituency in the National Assembly, the lower house of Parliament." },
];

const CAPABILITY_POINTS = [
  "Citizen feedback — counts, review ratings, complaint/proof breakdowns and real excerpts from published submissions for a county or nationally",
  "Budget absorption — what the rate means and the published county or national figures",
  "Pending bills — published outstanding amounts and what they represent",
  "Auditor-General findings — sourced per-county summaries and quoted key issues, plus national report-level findings",
  "Audit opinions — the latest published opinion for a county and what that opinion type means",
  "Tender anomalies — flagged procurement records for a county and why they matter",
  "CECMs and representatives — who they are, what roles they hold, for any county",
  "Comparisons — the same metric across two counties, or a county against national figures",
];

const TENDER_TYPE_LABEL: Record<string, string> = {
  conflict_of_interest: "Conflict of interest",
  restricted_procurement_abuse: "Restricted / direct procurement abuse",
  contract_variation: "Contract variation",
  missing_documentation: "Missing documentation",
  shell_related_companies: "Shell / related companies",
  advance_payment_incomplete_work: "Advance payment for incomplete work",
  tender_splitting: "Tender splitting",
  failure_to_declare_interest: "Failure to declare interest",
  other: "Other",
};

const TENDER_STATUS_LABEL: Record<string, string> = {
  under_investigation: "Under investigation",
  charged: "Charged",
  resolved: "Resolved",
  flagged_in_audit: "Flagged in audit",
};

/* ------------------------------ planning ---------------------------------- */

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Word-boundary patterns that can match a county name inside a question. */
function countyPatterns(name: string): string[] {
  const patterns = [name];
  const noCity = name.replace(/\s+City$/i, "");
  if (noCity !== name) patterns.push(noCity);
  const noCounty = name.replace(/\s+County$/i, "");
  if (noCounty !== name) patterns.push(noCounty);
  return patterns;
}

export function matchCounties(question: string, allNames: string[]): string[] {
  const q = question.toLowerCase();
  const hits: Array<{ name: string; at: number }> = [];
  for (const name of allNames) {
    let best = -1;
    for (const p of countyPatterns(name)) {
      const re = new RegExp(`\\b${escapeRe(p.toLowerCase())}\\b`);
      const m = re.exec(q);
      if (m && (best === -1 || m.index < best)) best = m.index;
    }
    if (best >= 0) hits.push({ name, at: best });
  }
  // Question order, so "Compare Nakuru and Nyeri" keeps Nakuru first.
  hits.sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
  return hits.map((h) => h.name);
}

const HELP_RE = /\bwhat can you\b|\bhelp\b|\bhow (do|does) (you|this)\b|\bwhat questions\b|\bcapabilit/;
const COMPARE_RE = /\bcompare\b|\bvs\b|\bversus\b|difference between|\bhigher than\b|\blower than\b|\bbetter than\b|against the national/;
/** Strong citizen-content signals — checked before the official-metric topics. */
const CITIZEN_RE =
  /\bfeedback\b|\breviews?\b|\bratings?\b|\bcomplaints?\b|\bsubmissions?\b|\bservice[- ]delivery proofs?\b|\bcitizens?\b|\bresidents?\b|\bwhat (do|did|would) (people|users|residents|citizens) (say|think|feel|said)\b|\bpeople (say|think|complain|posted)\b/;
const MEANING_RE = /\bwhat does\b|\bwhat do\b|\bmeaning\b|\bmeans\b|\bwhat is (a|an|the)\b|\bexplain the\b|\bhow does\b.*\bwork\b|\bdefine\b|\bstand for\b/;

const TOPIC_RES: Array<{ intent: AssistantIntent; re: RegExp }> = [
  { intent: "absorption", re: /\babsorb|absorption|utili[sz]ation|spend rate|underpend|overpend|budget implement/ },
  { intent: "pending-bills", re: /pending bills?|payables?|arrears|\bowed\b|unpaid bills?|outstanding bills?/ },
  { intent: "audit-opinions", re: /\bopinions?\b|qualifi(?:ed|ation)|adverse|unmodified|disclaimer|clean opinion/ },
  { intent: "audit-findings", re: /findings?|irregularit|auditor|audit report|unsupported expenditure|misuse of funds/ },
  { intent: "tender-anomalies", re: /\btenders?\b|procurement|\bppada\b|suppliers?\b|\bbids?\b|contract awards?|anomal/ },
  { intent: "cecms", re: /\bcecms?\b|county executive committee|executive committee member/ },
  { intent: "representatives", re: /\bmps?\b|member of parliament|senators?\b|woman rep|governors?\b|representatives?\b|\bmcas\b|member of county assembly|\bsenate\b|leadership\b/ },
];

export function planRequest(
  question: string,
  scopeCounty: string | null,
  invalidCounty: string | undefined,
  allCountyNames: string[],
): PlanRequest {
  const q = question.toLowerCase();
  const mentioned = matchCounties(question, allCountyNames);
  const wantsMeaning = MEANING_RE.test(q);

  let intent: AssistantIntent = "fallback";
  const sides: string[] = [];

  if (HELP_RE.test(q)) {
    intent = "capabilities";
  } else if (COMPARE_RE.test(q) && (mentioned.length >= 2 || (mentioned.length >= 1 && /\bnational\b/.test(q)))) {
    intent = "compare";
    if (mentioned.length >= 2) sides.push(mentioned[0], mentioned[1]);
    else sides.push(mentioned[0], "national");
  } else if (CITIZEN_RE.test(q)) {
    intent = "citizen-feedback";
  } else {
    for (const { intent: t, re } of TOPIC_RES) {
      if (re.test(q)) {
        intent = t;
        break;
      }
    }
  }

  let counties: string[] = [];
  if (intent === "compare") {
    counties = sides.filter((s) => s !== "national");
  } else if (mentioned.length > 0) {
    counties = [mentioned[0]];
  } else if (scopeCounty) {
    counties = [scopeCounty];
  }

  return {
    intent,
    question: q,
    counties,
    scopeCounty,
    invalidCounty,
    wantsMeaning,
    sides,
  };
}

/* ------------------------------ answering --------------------------------- */

function latestBy<T extends { fiscal_year: string }>(rows: T[]): T[] {
  return rows.slice().sort((a, b) => b.fiscal_year.localeCompare(a.fiscal_year));
}

function addSource(sources: SourceRef[], s: SourceRef): void {
  if (!s.label) return;
  const key = `${s.label}|${s.url ?? ""}`;
  if (!sources.some((x) => `${x.label}|${x.url ?? ""}` === key)) sources.push(s);
}

function srcOf(r: { source: string; source_url: string; source_report_date: string; last_updated: string }): SourceRef {
  return { label: r.source, url: r.source_url, reportDate: r.source_report_date, lastUpdated: r.last_updated };
}

function noRecordGap(what: string, county: string): string {
  return `No ${what} record for ${county} in this dashboard — not available, not estimated.`;
}

function invalidCountyGap(name: string): string {
  return `County "${name}" is not part of this dashboard's 47-county dataset — no data can be shown for it.`;
}

function joinParts(parts: string[]): string {
  return parts.filter(Boolean).join(" ");
}

function answerShell(
  plan: PlanRequest,
  level: AssistantAnswer["scope"]["level"],
  parts: { short: string[]; detailed: string[]; points: string[]; sources: SourceRef[]; gaps: string[] },
): AssistantAnswer {
  const gaps = parts.gaps.slice();
  if (plan.invalidCounty) gaps.unshift(invalidCountyGap(plan.invalidCounty));
  return {
    intent: plan.intent,
    scope: { county: plan.counties[0] ?? null, level },
    short: joinParts(parts.short),
    detailed: joinParts(parts.detailed),
    points: parts.points,
    sources: parts.sources,
    gaps,
    generatedAt: new Date().toISOString(),
  };
}

/* ------------------------- per-intent composers --------------------------- */

const CITIZEN_KIND_LABEL: Record<string, string> = {
  review: "review",
  service_proof: "service proof",
  complaint: "complaint",
};

function citizenScopeLabel(plan: PlanRequest): string {
  return plan.counties[0] ? `for ${plan.counties[0]}` : "at the national level";
}

function composeCitizen(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  const scope = citizenScopeLabel(plan);
  const voice = data.voice;

  if (plan.invalidCounty) {
    parts.short.push("That county name is not part of this dashboard's dataset, so no citizen submissions can be shown for it.");
    return answerShell(plan, "county", parts);
  }

  if (voice.posts.length === 0 && voice.total === 0) {
    parts.short.push(
      `There are no published citizen submissions ${scope} yet — nothing to summarise. Contributions appear only when residents publish them; nothing here is ever invented.`,
    );
    parts.detailed.push(
      `The Citizen Voice tables for ${plan.counties[0] ?? "the national scope"} hold no published submissions, so there are no reviews, ratings, complaints, proofs or comments to interpret. Once residents contribute through the forms on this page, their real submissions will appear here and in this summary.`,
    );
    parts.points.push(
      "Citizens can contribute reviews with a 1–5 star rating, comments, service-delivery proofs with photos or videos, and complaints.",
      "Every entry must be a real user submission — the tables start empty and are never seeded.",
    );
    parts.gaps.push(`No published citizen submissions ${scope} — nothing to summarise, nothing estimated.`);
    return answerShell(plan, plan.counties[0] ? "county" : "national", parts);
  }

  const posts = voice.posts;
  const byKind = { review: 0, service_proof: 0, complaint: 0, other: 0 };
  for (const p of posts) {
    if (p.kind === "review" || p.kind === "service_proof" || p.kind === "complaint") byKind[p.kind] += 1;
    else byKind.other += 1;
  }
  const rated = posts.filter((p) => p.rating != null);
  const avg = rated.length > 0 ? rated.reduce((s, p) => s + (p.rating ?? 0), 0) / rated.length : null;
  const dist = [5, 4, 3, 2, 1].map((star) => ({ star, n: rated.filter((p) => p.rating === star).length }));

  parts.short.push(
    `Across ${voice.total} published citizen submission${voice.total === 1 ? "" : "s"} ${scope}: ` +
      [
        byKind.review ? `${byKind.review} review${byKind.review === 1 ? "" : "s"}${avg != null ? ` averaging ${avg.toFixed(1)} out of 5` : ""}` : null,
        byKind.complaint ? `${byKind.complaint} complaint${byKind.complaint === 1 ? "" : "s"}` : null,
        byKind.service_proof ? `${byKind.service_proof} service proof${byKind.service_proof === 1 ? "" : "s"}` : null,
        voice.commentTotal ? `${voice.commentTotal} comment${voice.commentTotal === 1 ? "" : "s"}` : null,
      ]
        .filter(Boolean)
        .join(", ") +
      (posts[0]
        ? `. Most recent: “${posts[0].title}” (${CITIZEN_KIND_LABEL[posts[0].kind] ?? posts[0].kind}${posts[0].rating != null ? `, ${posts[0].rating}★` : ""} by ${posts[0].author}).`
        : "."),
  );

  const excerpts = posts.filter((p) => p.body.trim().length > 0).slice(0, 2);
  parts.detailed.push(
    `Here is what real citizens have published ${scope}, straight from the Citizen Voice records: ` +
      `${byKind.review} review${byKind.review === 1 ? "" : "s"}${avg != null ? ` (average ${avg.toFixed(1)} out of 5 from ${rated.length} rating${rated.length === 1 ? "" : "s"})` : ""}, ` +
      `${byKind.complaint} complaint${byKind.complaint === 1 ? "" : "s"}, ${byKind.service_proof} service-delivery proof${byKind.service_proof === 1 ? "" : "s"}, ${voice.commentTotal} comment${voice.commentTotal === 1 ? "" : "s"}` +
      (voice.mediaImages + voice.mediaVideos > 0 ? `, with ${voice.mediaImages} image${voice.mediaImages === 1 ? "" : "s"} and ${voice.mediaVideos} video${voice.mediaVideos === 1 ? "" : "s"} attached` : "") +
      `. ` +
      excerpts.map((p) => `“${p.body.trim().slice(0, 140)}${p.body.trim().length > 140 ? "…" : ""}” — ${p.author}`).join(" ") +
      ` Interpret these as opinions and first-hand accounts from users of this dashboard: ratings reflect only the people who chose to post (not a scientific sample) and are not official performance measures — official metrics are shown separately with their cited sources.`,
  );

  parts.points.push(
    `Published submissions in scope: ${voice.total} (newest ${posts.length} shown here).`,
    byKind.review ? `Reviews: ${byKind.review}${avg != null ? ` · average ${avg.toFixed(1)} out of 5 (${rated.length} rated)` : ""}` : "",
    byKind.service_proof ? `Service-delivery proofs: ${byKind.service_proof}` : "",
    byKind.complaint ? `Complaints: ${byKind.complaint}` : "",
    avg != null ? `Rating spread: ${dist.filter((d) => d.n > 0).map((d) => `${d.star}★ ${d.n}`).join(" · ")}` : "",
    voice.commentTotal ? `Comments on these posts: ${voice.commentTotal}` : "",
    voice.mediaImages + voice.mediaVideos > 0 ? `Media attached: ${voice.mediaImages} image(s), ${voice.mediaVideos} video(s).` : "",
    ...posts.slice(0, 3).map((p) => `Recent — “${p.title}” (${CITIZEN_KIND_LABEL[p.kind] ?? p.kind}${p.rating != null ? `, ${p.rating}★` : ""}, ${p.author}, ${p.created_at.slice(0, 10)}).`),
    "Citizen submissions are user-generated and unverified — opinions and first-hand accounts, not official measurements or audited figures.",
    "Counts and excerpts above come only from published Citizen Voice records for this scope; hidden or absent posts are not shown.",
  );

  return answerShell(plan, plan.counties[0] ? "county" : "national", parts);
}

function composeAbsorption(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  const rows = county ? latestBy(data.absorption.county) : [];
  const national = latestBy(data.absorption.national);

  if (county && rows.length > 0) {
    const r = rows[0];
    const dev = r.development_absorption_pct != null ? ` Development-budget absorption was ${fmtPct(r.development_absorption_pct)}.` : "";
    parts.short.push(
      plan.wantsMeaning
        ? `${DEF_ABSORPTION} For ${county}: ${fmtPct(r.overall_absorption_pct)} overall absorption in FY ${r.fiscal_year} (${PERIOD_LABEL[r.reporting_period] ?? r.reporting_period}) — about ${Math.round(r.overall_absorption_pct)} of every 100 shillings approved had been spent.${dev}`
        : `${county} recorded ${fmtPct(r.overall_absorption_pct)} overall budget absorption in FY ${r.fiscal_year} (${PERIOD_LABEL[r.reporting_period] ?? r.reporting_period}) — about ${Math.round(r.overall_absorption_pct)} of every 100 shillings approved had actually been spent by the reporting date.${dev}`,
    );
    parts.detailed.push(
      `${DEF_ABSORPTION} ${county}'s published figures for FY ${r.fiscal_year}: approved budget ${fmtM(r.approved_budget_m)}, actual spending ${fmtM(r.actual_expenditure_m)}, overall absorption ${fmtPct(r.overall_absorption_pct)}${r.development_absorption_pct != null ? `, development absorption ${fmtPct(r.development_absorption_pct)}` : ""}. Read the rate as spending pace: a low rate means money approved on paper had not left the treasury by the reporting date, a high rate means it had — the figure alone does not say whether the spending was effective.`,
    );
    parts.points.push(
      `FY ${r.fiscal_year} (${PERIOD_LABEL[r.reporting_period] ?? r.reporting_period}): approved ${fmtM(r.approved_budget_m)} · spent ${fmtM(r.actual_expenditure_m)} · overall ${fmtPct(r.overall_absorption_pct)}`,
      ...(r.recurrent_absorption_pct != null ? [`Recurrent-budget absorption: ${fmtPct(r.recurrent_absorption_pct)}`] : []),
      ...(r.development_absorption_pct != null ? [`Development-budget absorption: ${fmtPct(r.development_absorption_pct)}`] : []),
      "Absorption measures spending pace — not value for money or service delivery.",
      rows.length > 1 ? `This dashboard also holds ${rows.length - 1} earlier absorption record(s) for ${county}.` : "",
    );
    addSource(parts.sources, srcOf(r));
  } else if (county) {
    parts.short.push(
      `No budget-absorption record for ${county} in this dashboard — I will not estimate one.`,
    );
    parts.detailed.push(
      `${county} has no published absorption row in this dashboard, so no figure can be stated. ${plan.wantsMeaning ? DEF_ABSORPTION : ""}`,
    );
    parts.points.push(noRecordGap("budget-absorption", county));
    parts.gaps.push(noRecordGap("budget-absorption", county));
    if (plan.wantsMeaning) parts.points.push(DEF_ABSORPTION);
  } else {
    // national / no county scope
    if (national.length > 0) {
      const r = national[0];
      parts.short.push(
        plan.wantsMeaning
          ? `${DEF_ABSORPTION} Nationally, county governments recorded ${fmtPct(r.overall_absorption_pct)} overall absorption in FY ${r.fiscal_year}.`
          : `County governments recorded ${fmtPct(r.overall_absorption_pct)} overall budget absorption in FY ${r.fiscal_year} (${PERIOD_LABEL[r.reporting_period] ?? r.reporting_period}) nationally — ${fmtM(r.actual_expenditure_m)} spent of ${fmtM(r.approved_budget_m)} approved.`,
      );
      parts.detailed.push(
        `${DEF_ABSORPTION} The latest national row in this dashboard: FY ${r.fiscal_year} (${PERIOD_LABEL[r.reporting_period] ?? r.reporting_period}) — approved ${fmtM(r.approved_budget_m)}, actual ${fmtM(r.actual_expenditure_m)}, overall ${fmtPct(r.overall_absorption_pct)}${r.development_absorption_pct != null ? `, development ${fmtPct(r.development_absorption_pct)}` : ""}. This is an aggregate across county governments; ask about a specific county for its own figure.`,
      );
      parts.points.push(
        `National FY ${r.fiscal_year}: overall ${fmtPct(r.overall_absorption_pct)} · approved ${fmtM(r.approved_budget_m)} · spent ${fmtM(r.actual_expenditure_m)}`,
        "Absorption measures spending pace — not value for money or service delivery.",
        DEF_FISCAL_YEAR,
      );
      addSource(parts.sources, srcOf(r));
    } else {
      parts.short.push(`No national budget-absorption record is available in this dashboard — not estimated.`);
      parts.gaps.push("No national budget-absorption record in this dashboard — not available, not estimated.");
      if (plan.wantsMeaning) parts.points.push(DEF_ABSORPTION);
    }
  }
  if (plan.wantsMeaning && parts.points.length === 0) parts.points.push(DEF_ABSORPTION);
  return answerShell(plan, county ? "county" : "national", parts);
}

function composePending(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  const rows = county ? latestBy(data.pending.county) : [];
  const national = latestBy(data.pending.national);

  if (county && rows.length > 0) {
    const r = rows[0];
    parts.short.push(
      plan.wantsMeaning
        ? `${DEF_PENDING} For ${county}: ${fmtM(r.amount_m)} in pending bills for FY ${r.fiscal_year} (as of ${r.as_of}).`
        : `${county} reported ${fmtM(r.amount_m)} in pending bills for FY ${r.fiscal_year} (as of ${r.as_of}).`,
    );
    parts.detailed.push(
      `${DEF_PENDING} ${county}'s published figure: ${fmtM(r.amount_m)} for FY ${r.fiscal_year} as of ${r.as_of}, per ${r.source}. Compare only within the same source and fiscal year — different reports define and measure pending bills differently.`,
    );
    parts.points.push(
      `FY ${r.fiscal_year}, as of ${r.as_of}: ${fmtM(r.amount_m)} (${r.source})`,
      DEF_PENDING,
      "Different sources measure pending bills differently — do not add figures across sources.",
    );
    addSource(parts.sources, srcOf(r));
    if (rows.length > 1) parts.points.push(`This dashboard holds ${rows.length} pending-bills record(s) for ${county} across periods/sources.`);
  } else if (county) {
    parts.short.push(`No pending-bills record for ${county} in this dashboard — I will not estimate one.`);
    parts.detailed.push(`${county} has no published pending-bills row in this dashboard, so no amount can be stated. ${plan.wantsMeaning ? DEF_PENDING : ""}`);
    parts.points.push(noRecordGap("pending-bills", county));
    parts.gaps.push(noRecordGap("pending-bills", county));
    if (plan.wantsMeaning) parts.points.push(DEF_PENDING);
    if (national.length > 0) {
      const n = national[0];
      parts.points.push(`National context: ${fmtM(n.amount_m)} pending bills, FY ${n.fiscal_year} (as of ${n.as_of}).`);
      addSource(parts.sources, srcOf(n));
    }
  } else if (national.length > 0) {
    const r = national[0];
    parts.short.push(
      plan.wantsMeaning
        ? `${DEF_PENDING} The latest national figure in this dashboard: ${fmtM(r.amount_m)} for FY ${r.fiscal_year} (as of ${r.as_of}).`
        : `National pending bills: ${fmtM(r.amount_m)} for FY ${r.fiscal_year} (as of ${r.as_of}).`,
    );
    parts.detailed.push(
      `${DEF_PENDING} The dashboard's latest national row: ${fmtM(r.amount_m)} for FY ${r.fiscal_year} as of ${r.as_of}, published by ${r.source}. This is a national aggregate — county figures are separate published rows.`,
    );
    parts.points.push(`National FY ${r.fiscal_year}, as of ${r.as_of}: ${fmtM(r.amount_m)} (${r.source})`, DEF_PENDING);
    addSource(parts.sources, srcOf(r));
  } else {
    parts.short.push("No pending-bills record is available in this dashboard — not estimated.");
    parts.gaps.push("No pending-bills record in this dashboard — not available, not estimated.");
    if (plan.wantsMeaning) parts.points.push(DEF_PENDING);
  }
  return answerShell(plan, county ? "county" : "national", parts);
}

function composeOpinions(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  const rows = county ? latestBy(data.opinions.county) : [];
  const withOpinion = rows.filter((r) => r.opinion);
  const national = latestBy(data.opinions.national);

  const glossaryPoint = (opinion: string | null) => {
    if (opinion && OPINION_MEANING[opinion]) parts.points.push(`${opinion} means: ${OPINION_MEANING[opinion]}`);
  };

  if (county && withOpinion.length > 0) {
    const r = withOpinion[0];
    const askedType = Object.keys(OPINION_MEANING).find((k) => plan.question.includes(k.toLowerCase()));
    const askedLead =
      plan.wantsMeaning && askedType && askedType !== r.opinion ? `A ${askedType} opinion means: ${OPINION_MEANING[askedType]} ` : "";
    parts.short.push(
      `${askedLead}${county}'s latest published audit opinion is ${r.opinion} (FY ${r.fiscal_year}). ${plan.wantsMeaning ? `A ${r.opinion} opinion means: ${OPINION_MEANING[r.opinion!]}` : ""}`,
    );
    parts.detailed.push(
      `An audit opinion is the Auditor-General's verdict on whether a county's financial statements give a true and fair view. ${county}'s latest published row: ${r.opinion} for FY ${r.fiscal_year}, per ${r.source}. What that type means: ${OPINION_MEANING[r.opinion!]}`,
    );
    parts.points.push(
      `${county} FY ${r.fiscal_year}: ${r.opinion}`,
      `Report date: ${r.source_report_date}`,
    );
    glossaryPoint(r.opinion);
    addSource(parts.sources, srcOf(r));
    if (withOpinion.length > 1) parts.points.push(`Earlier opinion rows held for ${county}: ${withOpinion.slice(1).map((x) => `${x.fiscal_year} ${x.opinion}`).join("; ")}.`);
  } else if (county) {
    parts.short.push(`No published audit-opinion record for ${county} in this dashboard — not estimated.`);
    parts.detailed.push(`This dashboard has no audit-opinion row for ${county}, so no opinion type can be stated.${plan.wantsMeaning ? ` Opinion types are: ${Object.entries(OPINION_MEANING).map(([k, v]) => `${k} — ${v}`).join(" ")}` : ""}`);
    parts.points.push(noRecordGap("audit-opinion", county));
    parts.gaps.push(noRecordGap("audit-opinion", county));
    if (plan.wantsMeaning) for (const [k, v] of Object.entries(OPINION_MEANING)) parts.points.push(`${k}: ${v}`);
  } else if (national.length > 0) {
    const r = national.find((x) => x.audited_n != null) ?? national[0];
    const askedType = Object.keys(OPINION_MEANING).find((k) => plan.question.includes(k.toLowerCase()));
    if (r.audited_n != null) {
      const meaningLead = plan.wantsMeaning
        ? askedType
          ? `A ${askedType} opinion means: ${OPINION_MEANING[askedType]}`
          : "An audit opinion is the Auditor-General's verdict on whether a set of financial statements gives a true and fair view."
        : "";
      parts.short.push(
        joinParts([
          meaningLead,
          `The published national distribution for FY ${r.fiscal_year} covers ${r.audited_n} entities audited: ${r.unmodified_n ?? "—"} unmodified, ${r.qualified_n ?? "—"} qualified, ${r.adverse_n ?? "—"} adverse and ${r.disclaimer_n ?? "—"} disclaimer opinions.`,
        ]),
      );
      parts.detailed.push(
        `An audit opinion is the auditor's verdict on financial statements. The dashboard's national row for FY ${r.fiscal_year} records ${r.audited_n} entities audited: ${r.unmodified_n} unmodified (clean), ${r.qualified_n} qualified, ${r.adverse_n} adverse and ${r.disclaimer_n} disclaimer. ${Object.entries(OPINION_MEANING).map(([k, v]) => `${k}: ${v}`).join(" ")}`,
      );
      parts.points.push(
        `FY ${r.fiscal_year}: ${r.audited_n} audited — ${r.unmodified_n} unmodified · ${r.qualified_n} qualified · ${r.adverse_n} adverse · ${r.disclaimer_n} disclaimer`,
        ...Object.entries(OPINION_MEANING).map(([k, v]) => `${k}: ${v}`),
      );
      addSource(parts.sources, srcOf(r));
    } else {
      parts.short.push(`The dashboard's national opinion rows do not state an opinion type for FY ${r.fiscal_year} — see county rows for per-county opinions.`);
      parts.points.push(`FY ${r.fiscal_year}: no single opinion type stated at national level.`);
      addSource(parts.sources, srcOf(r));
    }
  } else {
    parts.short.push("No audit-opinion record is available in this dashboard — not estimated.");
    parts.gaps.push("No audit-opinion record in this dashboard — not available, not estimated.");
    if (plan.wantsMeaning) for (const [k, v] of Object.entries(OPINION_MEANING)) parts.points.push(`${k}: ${v}`);
  }
  return answerShell(plan, county ? "county" : "national", parts);
}

function parseKeyIssues(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function composeFindings(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  const byCounty = new Map<string, FindingRow[]>();
  for (const r of data.findings.county) {
    if (!r.entity) continue;
    const list = byCounty.get(r.entity) ?? [];
    list.push(r);
    byCounty.set(r.entity, list);
  }

  const renderRecord = (r: FindingRow) => {
    const fy = r.fiscal_year ? `FY ${r.fiscal_year}` : "fiscal year not stated in the source";
    parts.detailed.push(`${fy}: ${r.summary}`);
    for (const q of parseKeyIssues(r.key_issues)) parts.points.push(`${fy} — “${q}”`);
    addSource(parts.sources, srcOf(r));
    return fy;
  };

  if (county) {
    const rows = (byCounty.get(county) ?? []).sort((a, b) => (b.fiscal_year ?? "0").localeCompare(a.fiscal_year ?? "0"));
    if (rows.length > 0) {
      const latest = rows[0];
      const fy = latest.fiscal_year ? `FY ${latest.fiscal_year}` : "the source does not state a fiscal year";
      parts.short.push(
        `${plan.wantsMeaning ? `${DEF_FINDINGS} ` : ""}${county}'s summarized Auditor-General findings (${fy}): ${latest.summary}`,
      );
      parts.points.push(DEF_FINDINGS);
      for (const r of rows) renderRecord(r);
      if (rows.length > 1) parts.points.push(`${county} has ${rows.length} summarized finding sets in this dashboard.`);
    } else {
      parts.short.push(
        `No summarized Auditor-General findings record for ${county} in the current evidence set — N/A, not estimated.`,
      );
      parts.detailed.push(
        `${county} has no summarized finding record in this dashboard. Findings appear only where a cited extract supports the statement; direct and media-relayed evidence are labelled separately, and nothing is inferred for counties without a record. ${plan.wantsMeaning ? DEF_FINDINGS : ""}`,
      );
      parts.points.push(DEF_FINDINGS);
      parts.gaps.push(`No summarized Auditor-General findings for ${county} in the retrieved official report extracts — N/A, not estimated.`);
      const nat = data.findings.national;
      if (nat.length > 0) {
        parts.points.push(`National report-level summaries are available (${nat.length} record(s)) — ask about national Auditor-General findings.`);
      }
    }
  } else {
    const nat = data.findings.national;
    if (nat.length > 0) {
      parts.short.push(
        `${plan.wantsMeaning ? `${DEF_FINDINGS} ` : ""}National / report-level summaries in this dashboard (${nat.length}): ${nat.map((r) => r.summary).join(" ")}`,
      );
      parts.points.push(DEF_FINDINGS);
      for (const r of nat) renderRecord(r);
    } else {
      parts.short.push("No national Auditor-General summary records in this dashboard — not estimated.");
      parts.gaps.push("No national Auditor-General summary records in this dashboard — not available, not estimated.");
      if (plan.wantsMeaning) parts.points.push(DEF_FINDINGS);
    }
  }
  return answerShell(plan, county ? "county" : "national", parts);
}

function composeTenders(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };

  if (county && data.tenders.length > 0) {
    const rows = data.tenders.slice().sort((a, b) => b.reporting_date.localeCompare(a.reporting_date));
    const first = rows[0];
    const typeLabel = TENDER_TYPE_LABEL[first.anomaly_type] ?? first.anomaly_type;
    const statusLabel = TENDER_STATUS_LABEL[first.status] ?? first.status;
    parts.short.push(
      `${county} has ${rows.length} tender-anomaly record${rows.length === 1 ? "" : "s"} in this dashboard${plan.wantsMeaning ? `. ${DEF_TENDER}` : ""} Most recent: ${typeLabel} (${statusLabel}${first.amount_kes != null ? `, ${fmtKes(first.amount_kes)}` : ""}, reported ${first.reporting_date}).`,
    );
    parts.points.push(DEF_TENDER);
    for (const r of rows.slice(0, 6)) {
      const t = TENDER_TYPE_LABEL[r.anomaly_type] ?? r.anomaly_type;
      const s = TENDER_STATUS_LABEL[r.status] ?? r.status;
      parts.points.push(`${t} — ${s}${r.amount_kes != null ? `, ${fmtKes(r.amount_kes)}` : ""} (reported ${r.reporting_date})`);
      addSource(parts.sources, { label: r.source, url: r.source_url, reportDate: r.reporting_date, lastUpdated: r.last_updated });
    }
    if (rows.length > 6) parts.points.push(`…and ${rows.length - 6} more record(s) on the county page.`);
    parts.detailed.push(
      `${county} has ${rows.length} tender-anomaly record(s) in this dashboard. ${DEF_TENDER} Most recent: ${typeLabel} (${statusLabel}${first.amount_kes != null ? `, ${fmtKes(first.amount_kes)}` : ""}, reported ${first.reporting_date}, ${first.source}).`,
    );
  } else if (county) {
    parts.short.push(`No tender-anomaly records for ${county} in this dashboard — N/A, not estimated.${plan.wantsMeaning ? ` ${DEF_TENDER}` : ""}`);
    parts.detailed.push(`${county} has no tender-anomaly rows in this dashboard, so none can be listed. ${DEF_TENDER}`);
    parts.points.push(DEF_TENDER);
    parts.gaps.push(noRecordGap("tender-anomaly", county));
  } else {
    parts.short.push(
      plan.wantsMeaning
        ? DEF_TENDER
        : `Tender anomalies are recorded per entity (a county or a national body). This dashboard holds ${data.tenderTotal} such record(s) — ask about a specific county to see its rows.`,
    );
    parts.detailed.push(
      `${DEF_TENDER} Records are stored per entity: ask about a county (for example its procurement anomalies) to get that county's rows with sources.`,
    );
    parts.points.push(DEF_TENDER, `Total tender-anomaly records in this dashboard: ${data.tenderTotal}.`);
  }
  return answerShell(plan, county ? "county" : "national", parts);
}

function composeCecms(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  parts.points.push(DEF_CECM);

  if (county && data.cecms.length > 0) {
    const rows = data.cecms.slice().sort((a, b) => a.portfolio.localeCompare(b.portfolio));
    parts.short.push(
      `${county} has ${rows.length} CECM record${rows.length === 1 ? "" : "s"} in this dashboard${plan.wantsMeaning ? "" : `: ${rows.map((r) => `${r.name} (${r.portfolio})`).join("; ")}`}.`,
    );
    parts.detailed.push(
      `${DEF_CECM} ${county}'s roster in this dashboard (${rows.length}): ${rows.map((r) => `${r.name} — ${r.portfolio}`).join("; ")}. Names and portfolios are quoted from the cited source records.`,
    );
    for (const r of rows) parts.points.push(`${r.name} — ${r.portfolio}${r.appointment_date ? ` (appointed ${r.appointment_date})` : ""}`);
    for (const r of rows) addSource(parts.sources, { label: r.source, url: r.source_url, lastUpdated: r.last_updated });
  } else if (county) {
    parts.short.push(`No CECM records attached for ${county} yet — N/A, not estimated.${plan.wantsMeaning ? ` ${DEF_CECM}` : ""}`);
    parts.detailed.push(`${county} has no CECM rows in this dashboard, so no roster can be shown. ${DEF_CECM}`);
    parts.gaps.push(noRecordGap("CECM", county));
  } else {
    parts.short.push(`${plan.wantsMeaning ? `${DEF_CECM} ` : ""}Open a county page or ask about a specific county for its CECM roster.`);
    parts.detailed.push(DEF_CECM);
  }
  return answerShell(plan, county ? "county" : "national", parts);
}

function composeReps(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const county = plan.counties[0] ?? null;
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };

  if (county && data.reps.length > 0) {
    const rows = data.reps.filter((r) => !/^cecm/i.test(r.title));
    const groups = new Map<string, RepRow[]>();
    for (const r of rows) {
      const key = r.title.split(",")[0].trim();
      const list = groups.get(key) ?? [];
      list.push(r);
      groups.set(key, list);
    }
    const roleLines: string[] = [];
    for (const [key, list] of groups) {
      const role = REP_ROLE_MEANING.find((x) => x.test.test(key));
      roleLines.push(`${key} (${list.length}): ${list.map((r) => `${r.full_name}${r.party ? ` (${r.party})` : ""}`).join(", ")}`);
      if (role) parts.points.push(`${key}: ${role.meaning}`);
    }
    parts.short.push(
      `${county} representatives in this dashboard — ${roleLines.join("; ")}.`,
    );
    parts.detailed.push(
      `${county}'s attached representative records: ${roleLines.join("; ")}. Roles: ${groups.has("Governor") ? "the Governor heads the county government; " : ""}senators represent the county in the Senate, Woman Representatives hold the county's National Assembly seat, and MPs represent constituencies. CECMs are covered separately as the county executive.`,
    );
    parts.points.push(
      `${rows.length} representative record(s) attached for ${county}.`,
      "Representative rosters are sourced from IEBC 2022 results, parliament.go.ke and county gazettes (dataset source note).",
      ...roleLines.map((l) => l),
    );
    const bioSources = [...new Set(data.reps.map((r) => r.bio_source).filter((x): x is string => !!x))];
    for (const s of bioSources.slice(0, 3)) addSource(parts.sources, { label: s });
    if (bioSources.length === 0) addSource(parts.sources, { label: "IEBC 2022; parliament.go.ke; county gazettes" });
    const missing = !groups.has("MP") || !groups.has("Senator") || !groups.has("Woman Representative");
    if (missing) parts.gaps.push(`Some roles are not attached for ${county} in this dataset (coverage varies by county) — listed only what exists.`);
  } else if (county) {
    parts.short.push(`No representative records attached for ${county} in this dashboard — N/A, not estimated.`);
    parts.detailed.push(`${county} has no representative rows attached in this dashboard, so no names can be listed. Roles: senators represent the county in the Senate; Woman Representatives hold the county's National Assembly seat; MPs represent constituencies; the Governor heads the county government.`);
    parts.points.push("Senators represent the county in the Senate.", "Woman Representatives hold the county's dedicated National Assembly seat.", "MPs represent constituencies in the National Assembly.");
    parts.gaps.push(noRecordGap("representatives", county));
  } else {
    parts.short.push(
      plan.wantsMeaning
        ? "Senators represent counties in the Senate; Woman Representatives hold each county's dedicated National Assembly seat; MPs represent constituencies; Governors head county governments; MCAs represent wards in county assemblies. Ask about a specific county for its roster."
        : "Representative rosters are kept per county — ask about a specific county to see who represents it.",
    );
    parts.detailed.push(
      "Roles: the Governor heads the county government; the Senator represents the county in the Senate (upper house); the Woman Representative holds the county's dedicated seat in the National Assembly; an MP represents a constituency in the National Assembly; an MCA represents a ward in the county assembly. Ask about a county for its attached roster.",
    );
    parts.points.push(
      "Senator: represents the county in the Senate.",
      "Woman Representative: the county's dedicated National Assembly seat.",
      "MP: represents a constituency in the National Assembly.",
      "Governor: elected chief executive of the county.",
    );
  }
  return answerShell(plan, county ? "county" : "national", parts);
}

/* ------------------------------- compare ---------------------------------- */

function composeCompare(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  const parts = { short: [] as string[], detailed: [] as string[], points: [] as string[], sources: [] as SourceRef[], gaps: [] as string[] };
  const sides = plan.sides.length >= 2 ? plan.sides : plan.counties.slice(0, 2);
  if (sides.length < 2) {
    parts.short.push("Name two counties (or one county and the national figures) to compare.");
    parts.gaps.push("Comparison needs two sides — none identified in the question.");
    return answerShell(plan, "mixed", parts);
  }

  const sideRows = (side: string) =>
    side === "national"
      ? {
          abs: latestBy(data.absorption.national)[0],
          pend: latestBy(data.pending.national)[0],
          opin: latestBy(data.opinions.national.filter((r) => r.opinion))[0] ?? latestBy(data.opinions.national)[0],
          findingCount: data.findings.national.length,
          isNational: true,
        }
      : {
          abs: latestBy(data.absorption.county.filter((r) => r.entity === side))[0],
          pend: latestBy(data.pending.county.filter((r) => r.entity === side))[0],
          opin: latestBy(data.opinions.county.filter((r) => r.entity === side && r.opinion))[0],
          findingCount: data.findings.county.filter((r) => r.entity === side).length,
          isNational: false,
        };

  const [a, b] = sides;
  const ra = sideRows(a);
  const rb = sideRows(b);
  const comparisons: string[] = [];

  if (ra.abs && rb.abs) {
    const diff = ra.abs.overall_absorption_pct - rb.abs.overall_absorption_pct;
    const higher = diff > 0 ? `${a} is higher` : diff < 0 ? `${b} is higher` : "the two are equal";
    comparisons.push(
      `${a} ${fmtPct(ra.abs.overall_absorption_pct)} vs ${b} ${fmtPct(rb.abs.overall_absorption_pct)} overall absorption (FY ${ra.abs.fiscal_year} / FY ${rb.abs.fiscal_year}) — ${higher} on this measure.`,
    );
    addSource(parts.sources, srcOf(ra.abs));
    if (ra.abs.source_url !== rb.abs.source_url) addSource(parts.sources, srcOf(rb.abs));
  } else {
    parts.gaps.push(`Absorption figures are not held for both sides (${a}${ra.abs ? "" : ": missing"}, ${b}${rb.abs ? "" : ": missing"}) — not compared rather than estimated.`);
  }
  if (ra.pend && rb.pend) {
    comparisons.push(`Pending bills: ${a} ${fmtM(ra.pend.amount_m)} vs ${b} ${fmtM(rb.pend.amount_m)} (FY ${ra.pend.fiscal_year} / FY ${rb.pend.fiscal_year}).`);
    addSource(parts.sources, srcOf(ra.pend));
    if (ra.pend.source_url !== rb.pend.source_url) addSource(parts.sources, srcOf(rb.pend));
  } else {
    parts.gaps.push(`Pending-bills figures are not held for both sides — not compared rather than estimated.`);
  }
  if (ra.opin && rb.opin) {
    comparisons.push(`Latest audit opinions: ${a} ${ra.opin.opinion ?? "not stated"} (FY ${ra.opin.fiscal_year}) vs ${b} ${rb.opin.opinion ?? "not stated"} (FY ${rb.opin.fiscal_year}).`);
    addSource(parts.sources, srcOf(ra.opin));
    if (ra.opin.source_url !== rb.opin.source_url) addSource(parts.sources, srcOf(rb.opin));
  } else {
    parts.gaps.push(`An audit opinion is not held for both sides — not compared rather than estimated.`);
  }

  parts.short.push(
    comparisons.length > 0
      ? `${comparisons.join(" ")}`
      : `The dashboard does not hold the same published metric for both ${a} and ${b} yet — here is what each side has: ${a}: ${ra.abs ? `absorption ${fmtPct(ra.abs.overall_absorption_pct)}` : "no absorption row"}; ${b}: ${rb.abs ? `absorption ${fmtPct(rb.abs.overall_absorption_pct)}` : "no absorption row"}.`,
  );
  parts.detailed.push(
    `Comparing ${a} and ${b} on the metrics this dashboard holds for both: ${comparisons.join(" ") || "no shared metric is available for a like-for-like comparison."} Figures come from the published reports cited below — always compare within the same metric and fiscal year, and treat missing rows as gaps rather than zeros.`,
  );
  parts.points.push(
    ...comparisons,
    `${a} — dashboard rows: ${ra.abs ? "absorption" : "no absorption"}, ${ra.pend ? "pending bills" : "no pending bills"}, ${ra.opin ? `opinion ${ra.opin.opinion ?? ""}` : "no opinion"}, ${ra.findingCount} audit-finding set(s).`,
    `${b} — dashboard rows: ${rb.abs ? "absorption" : "no absorption"}, ${rb.pend ? "pending bills" : "no pending bills"}, ${rb.opin ? `opinion ${rb.opin.opinion ?? ""}` : "no opinion"}, ${rb.findingCount} audit-finding set(s).`,
    "Missing rows are gaps, not zeros — absence of a record is not evidence of good or bad performance.",
    DEF_FISCAL_YEAR,
  );
  const level: AssistantAnswer["scope"]["level"] = ra.isNational || rb.isNational ? "mixed" : "county";
  return answerShell(plan, level, parts);
}

/* --------------------------- capabilities / fallback ----------------------- */

function composeCapabilities(plan: PlanRequest): AssistantAnswer {
  return answerShell(plan, plan.counties.length > 0 ? "county" : "national", {
    short: [
      "I explain the data in this dashboard in plain language — budget absorption, pending bills, Auditor-General findings and opinions, tender anomalies, CECMs and representatives — for a county you are viewing or for national figures.",
    ],
    detailed: [
      "I answer strictly from the records published in this dashboard (Controller of Budget, Auditor-General, KNBS, IEBC and other cited sources). Ask what a metric means, ask for a county's figures, ask to compare two counties, or ask me to summarise a county's Auditor-General findings. When the dashboard has no record for something, I say so instead of guessing.",
    ],
    points: CAPABILITY_POINTS,
    sources: [],
    gaps: [],
  });
}

function composeFallback(plan: PlanRequest): AssistantAnswer {
  return answerShell(plan, plan.counties.length > 0 ? "county" : "national", {
    short: [
      "I can only answer from the records published in this dashboard — that question is outside what the attached official datasets cover, so I will not guess an answer.",
    ],
    detailed: [
      "I answer strictly from the dashboard's published records (Controller of Budget, Auditor-General, KNBS, IEBC and other cited sources) and state plainly when a record is missing. For comparisons, name the two counties (or a county and the national figures).",
    ],
    points: CAPABILITY_POINTS,
    sources: [],
    gaps: ["This question is not covered by the available datasets — not answered rather than speculated."],
  });
}

/* -------------------------------- entry ----------------------------------- */

export function answer(plan: PlanRequest, data: AssistantData): AssistantAnswer {
  switch (plan.intent) {
    case "capabilities":
      return composeCapabilities(plan);
    case "compare":
      return composeCompare(plan, data);
    case "citizen-feedback":
      return composeCitizen(plan, data);
    case "absorption":
      return composeAbsorption(plan, data);
    case "pending-bills":
      return composePending(plan, data);
    case "audit-opinions":
      return composeOpinions(plan, data);
    case "audit-findings":
      return composeFindings(plan, data);
    case "tender-anomalies":
      return composeTenders(plan, data);
    case "cecms":
      return composeCecms(plan, data);
    case "representatives":
      return composeReps(plan, data);
    default:
      return composeFallback(plan);
  }
}
