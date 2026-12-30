export type AuditOpinion = "Unmodified" | "Qualified" | "Adverse" | "Disclaimer" | "Not Audited";
export type Coalition = "Kenya Kwanza" | "Azimio" | "Independent" | "Other";
export type Level = "National" | "County" | "Constituency" | "Ward";
export type Region =
  | "Coast"
  | "North Eastern"
  | "Eastern"
  | "Central"
  | "Rift Valley"
  | "Western"
  | "Nyanza"
  | "Nairobi";

export interface Person {
  id: string;
  name: string;
  title: string;
  party: string;
  coalition: Coalition;
  level: Level;
  jurisdiction: string;
  countyCode?: number;
  termStart: string;
  termEnd: string;
  bio?: string | null;
  bioSource?: string | null;
  email?: string | null;
  phone?: string | null;
  twitter?: string | null;
  website?: string | null;
  verified?: boolean;
  /** Portrait path (e.g. /reps/gov-1-....jpg) when a photo is available. */
  image?: string | null;
}

export interface County {
  code: number;
  name: string;
  region: Region;
  population: number;
  area: number;
  density: number;
  governor: Person;
  deputyGovernor?: Person;
  senator?: Person;
  womanRep?: Person;
  mps: Person[];
  cecms: Person[];
  countySecretary?: Person;
  countyAttorney?: Person;
}

export interface CountyFinance {
  countyName: string;
  fiscalYear: string;
  approvedBudget: number;
  equitableShare: number;
  osrTarget: number;
  ownSourceRevenue?: number;
  actualExpenditure?: number;
  recurrentExpenditure?: number;
  developmentExpenditure?: number;
  overallAbsorption?: number;
  recurrentAbsorption?: number;
  developmentAbsorption?: number;
  auditOpinion: AuditOpinion;
  pendingBills?: number;
  complianceScore?: number;
  notes?: string;
  source: string;
}

export interface NationalFinance {
  fiscalYear: string;
  approvedBudget: number;
  actualExpenditure: number;
  recurrentExpenditure: number;
  developmentExpenditure: number;
  overallAbsorption: number;
  recurrentAbsorption: number;
  developmentAbsorption: number;
  pendingBills: number;
  totalDebt: number;
  auditOpinion: AuditOpinion;
  notes?: string;
  source: string;
}

export type PageId =
  | "home"
  | "counties"
  | "county"
  | "finance"
  | "finance-county"
  | "reps"
  | "rep"
  | "senate"
  | "compare"
  | "search"
  | "stats"
  | "feedback"
  | "voice"
  | "ratings"
  | "supporter"
  | "whistleblower"
  | "ai"
  | "admin"
  | "oversight";

export interface RouteState {
  page: PageId;
  params: Record<string, string>;
  query: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Generated datasets: public debt, audit opinions, pending bills
// (regenerate with npm run data:public-debt / data:audit-opinions / data:pending-bills).
// ---------------------------------------------------------------------------

// Public debt & borrowing (kenya-county-data/ingestion/debt).
export type PublicDebtKind = "stock" | "creditor" | "domestic-holder" | "domestic-instrument";

export interface PublicDebtRecord {
  id: string;
  kind: PublicDebtKind;
  group: string | null; // section grouping as published (e.g. bilateral, guaranteed)
  label: string | null; // published label; null for unlabeled series rows
  asOf: string; // stock date, YYYY-MM-DD
  amountB: number; // Ksh billions as published (annex millions converted at ingest)
  sharePct: number | null; // published share only — never computed
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

// Audit opinions (kenya-county-data/ingestion/audit).
export interface AuditOpinionRecord {
  id: string;
  level: "national" | "county";
  entity: string | null; // null = published aggregate distribution
  fiscalYear: string;
  opinion: AuditOpinion | null; // entity records only; aggregates carry counts
  auditedN: number | null;
  unmodifiedN: number | null;
  qualifiedN: number | null;
  adverseN: number | null;
  disclaimerN: number | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

// Pending bills and outstanding payables (kenya-county-data/ingestion/pending-bills).
export interface PendingBillRecord {
  id: string;
  level: "national" | "county";
  entity: string | null; // null = published aggregate
  fiscalYear: string;
  asOf: string; // stock date, YYYY-MM-DD
  amountM: number; // Ksh millions as published
  stateCorporationsM: number | null;
  mdasM: number | null;
  executiveM: number | null;
  assemblyM: number | null;
  donorFundedM: number | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}

/**
 * Source tier for the verified-data layer: `primary` = official Kenyan sources
 * (National Treasury, PDMO, CBK, CoB, OAG, EACC/ODPP, PPRA/PPARD, KNBS,
 * Gazette, CBK-regulated CRB publications); `secondary` = international
 * verification sources (World Bank, IMF) — used for cross-checking only and
 * never preferred over primary Kenyan sources.
 */
export type SourceTier = "primary" | "secondary";

/**
 * One registered official / high-trust source of the verified-data layer.
 * `status: "figures-ingested"` means published figures were extracted and
 * validated; `"registered"` means the source is onboarded but no figure has
 * been asserted yet (explicit gap — never estimated).
 */
export interface VerifiedSourceRecord {
  id: string;
  category: string;
  publisher: string;
  tier: SourceTier;
  officialUrl: string;
  retrieval: string;
  status: "figures-ingested" | "registered";
  usedIn: string[];
  notes: string;
  lastUpdated: string;
}

/** One side of a cross-check: a single figure exactly as its source published it. */
export interface CrossCheckSide {
  value: number;
  unit: string;
  source: string;
  sourceUrl: string;
  reportDate: string;
  tier: SourceTier;
}

/**
 * Pairwise comparison of one figure as published by two sources.
 * `status`: `confirming` (gap ≤ 1.0%), `discrepancy` (gap > 1.0%),
 * `different-basis` (not comparable — `gapPct` is null and `basisNote`
 * explains why). No side is ever silently preferred; both are recorded with
 * full provenance and tiers.
 */
export interface CrossCheckRecord {
  id: string;
  topic: string;
  figure: string;
  status: "confirming" | "discrepancy" | "different-basis";
  basisNote: string;
  sideA: CrossCheckSide;
  sideB: CrossCheckSide;
  gapPct: number | null;
  lastUpdated: string;
}

/** Kenya Gazette appointment notice (verbatim; only retrieved notices are ingested). */
export interface GazetteRecord {
  id: string;
  appointee: string;
  position: string;
  instrument: string;
  noticeNumber: string | null;
  appointmentDate: string | null;
  gazetteDate: string;
  term: string | null;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
}
