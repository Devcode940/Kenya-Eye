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
  /** ISO dates for current records; historical year-only terms use YYYY. */
  termStart: string | null;
  termEnd: string | null;
  /** Actual date the current officeholder took office; distinct from the 2022 election declaration date. */
  effectiveDate?: string | null;
  bio?: string | null;
  bioSource?: string | null;
  email?: string | null;
  phone?: string | null;
  twitter?: string | null;
  website?: string | null;
  verified?: boolean;
  /** True for a past office term, rather than a sitting representative. */
  isFormer?: boolean;
  /** Portrait path (e.g. /reps/gov-1-....jpg) when a photo is available. */
  image?: string | null;
  /** Optional URL for the source supporting the biography and term dates. */
  sourceUrl?: string | null;
  /** Identity collision requiring manual source review before asserting the person is the same individual. */
  identityReviewStatus?: "unresolved" | "resolved";
  identityReviewNote?: string | null;
}

export interface County {
  code: number;
  name: string;
  region: Region;
  population: number;
  area: number;
  density: number;
  /** KNBS 2019 Census Volume I Table 2.4 provenance for population/area/density. */
  demographicsReferenceYear: 2019;
  demographicsSource: string;
  demographicsSourceUrl: string;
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
  sourceUrl?: string | null;
}

export interface CountyGovernmentAggregateFinance {
  fiscalYear: string;
  scope: "county-government-aggregate";
  approvedBudget: number | null;
  actualExpenditure: number | null;
  recurrentExpenditure: number | null;
  developmentExpenditure: number | null;
  overallAbsorption: number | null;
  recurrentAbsorption: number | null;
  developmentAbsorption: number | null;
  pendingBills: number | null;
  totalDebt: number | null;
  source: string;
  sourceUrl: string | null;
  evidenceStatus: "secondary-relay-awaiting-direct-report" | "official-publication-relay";
  originalPublisher?: string;
  retrievalMethod?: string;
  sourceReportDate?: string | null;
  documentVersion?: string;
}

export interface NationalFinance {
  fiscalYear: string;
  approvedBudget: number | null;
  actualExpenditure: number | null;
  recurrentExpenditure: number | null;
  developmentExpenditure: number | null;
  overallAbsorption: number | null;
  recurrentAbsorption: number | null;
  developmentAbsorption: number | null;
  pendingBills: number | null;
  totalDebt: number | null;
  auditOpinion: AuditOpinion;
  notes?: string;
  source: string;
  sourceUrl?: string | null;
  originalPublisher?: string;
  retrievalUrl?: string | null;
  retrievalMethod?: string;
  sourceReportDate?: string | null;
  documentVersion?: string;
  evidenceStatus?: "secondary-relay-awaiting-direct-report" | "official-publication-relay";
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
  | "oversight"
  | "elections"
  | "election";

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

// Source-specific debt/fiscal observations. Unlike the legacy PublicDebtRecord,
// amount and unit are kept exactly in the publication's unit (including KSh
// millions in Treasury annexes). Cross-source conversion lives only on a
// reconciliation row, so no source value is overwritten or averaged.
export type DebtSourceKind =
  | "stock"
  | "creditor"
  | "domestic-holder"
  | "domestic-instrument"
  | "fiscal-revenue"
  | "fiscal-expenditure"
  | "fiscal-financing"
  | "share"
  | "holder-share";
export type DebtSourceUnit = "Ksh billions" | "Ksh millions" | "USD billions" | "USD millions" | "percent";

export interface DebtSourceRecord {
  id: string;
  series: string;
  kind: DebtSourceKind;
  group: string | null;
  label: string;
  /** Exact observation date; null for financial-year rows without a daily date. */
  asOf: string | null;
  /** Fiscal year or month label when the publication uses a period, not a stock date. */
  period: string | null;
  amount: number | null;
  unit: DebtSourceUnit;
  sharePct: number | null;
  basis: string;
  provisional: boolean;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
  extract: string;
}

export type DebtReconciliationStatus = "match" | "material difference" | "one source only" | "not comparable";

export interface DebtSourceSide {
  observationId: string;
  source: string;
  sourceUrl: string;
  sourceReportDate: string;
  lastUpdated: string;
  asOf: string | null;
  amount: number | null;
  unit: DebtSourceUnit;
  provisional: boolean;
  basis: string;
}

/** A pairwise comparison, not a canonical value. Difference is right minus
 * left after explicit KSh-billion conversion; null means not comparable. */
export interface DebtReconciliationRecord {
  id: string;
  topic: string;
  asOf: string | null;
  status: DebtReconciliationStatus;
  basisNote: string;
  materialityThresholdKshBillions: number;
  differenceKshBillions: number | null;
  absoluteDifferenceKshBillions: number | null;
  left: DebtSourceSide | null;
  right: DebtSourceSide | null;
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
  sourceReportDate: string | null;
  sourceDateStatus: "verified" | "not-recorded";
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
  sourceReportDate: string | null;
  sourceDateStatus: "verified" | "not-recorded";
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
  originalPublisher: string;
  retrievalMethod: "direct-fetch" | "search-index" | "media-relay" | "via-published-report" | "verbatim-source-extract";
  evidenceMode: "direct" | "relayed";
  documentVersion: string;
  retrievedAt: string | null;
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

// ---------------------------------------------------------------------------
// Historical election declarations
// ---------------------------------------------------------------------------
// These records describe what an election notice declared. They are deliberately
// separate from Person.termStart/termEnd: an election date is not an exact term
// date, and later by-elections/replacements do not rewrite an earlier notice.

export type ElectionYear = 2013 | 2017 | 2022;
export type ElectionOffice = "governor" | "senator" | "womanRepresentative" | "mp";
export type ElectionHolderRole = ElectionOffice | "deputyGovernor";
export type ElectionEventType = "general" | "postponed" | "no_contest" | "by_election" | "replacement";
export type ElectionStatus = "elected" | "postponed" | "no_contest" | "by_election";

export interface ElectionHolder {
  role: ElectionHolderRole;
  name: string;
  /** The name exactly as assembled from the source columns, when different. */
  printedName?: string;
  /** Source columns are retained rather than normalizing surname/given-name order. */
  printedParts?: string[];
}

export interface ElectionSourceRow {
  /** PDF page index, where the source binary was available for extraction. */
  page?: number;
  table?: number;
  row?: number;
  schedule?: string;
  /** Printed Kenya Gazette page, retained independently of PDF ordering. */
  printedPage?: string;
  /** True when wrapped cells were checked against the rendered gazette page. */
  visualVerified?: boolean;
  visualVerificationNote?: string;
}

export interface ElectionCorrection {
  sourceId: string;
  noticeNumber: string;
  gazetteDate: string;
  pdfPage?: number;
  printedPage?: string;
  location: string;
  originalName: string;
  replacementName: string;
}

export interface ElectionDeclaration {
  id: string;
  electionYear: ElectionYear;
  office: ElectionOffice;
  eventType: ElectionEventType;
  isLaterDeclaration: boolean;
  /** Stable navigation key for a seat; later events can share this key. */
  seatKey: string;
  countyCode: number;
  countyName: string;
  printedCountyCode: string;
  printedCountyName: string;
  constituencyCode?: number;
  constituencyName?: string;
  printedConstituencyCode?: string;
  printedConstituencyName?: string;
  referenceConstituencyName?: string;
  holders: ElectionHolder[];
  party: string;
  partyAbbr: string;
  partyCode: string;
  /** Numeric votes are null when the source punctuation/meaning is ambiguous. */
  votes: number | null;
  votesAsPrinted: string;
  status: ElectionStatus;
  eventDate: string;
  gazetteDate: string;
  noticeNumber: string;
  sourceId: string;
  pdfPage: number | null;
  printedPage?: string;
  sourceRow?: ElectionSourceRow;
  relatedSourceId?: string;
  relatedDeclarationId?: string;
  supersedesId?: string;
  correction?: ElectionCorrection;
  reviewFlags: string[];
  statusNote?: string;
  voteNote?: string;
  uncontested?: boolean;
}

export interface ElectionSource {
  id: string;
  noticeNumber: string;
  title: string;
  publisher: string;
  gazetteDate: string;
  /** Date signed by the IEBC chair when distinct from the gazette issue date. */
  signedDate?: string;
  electionDate?: string;
  officialUrl: string;
  pdfName: string;
  printedPage?: string;
  sha256?: string;
  localSha256?: string;
  registeredSha256?: string;
  retrievalNote: string;
}

export interface ElectionCoverageGap {
  seatKey: string;
  countyCode: number;
  constituencyCode?: number;
  office: ElectionOffice;
  note: string;
}

export interface ElectionDataset {
  schemaVersion: number;
  generatedDate: string;
  scope: {
    electionYears: ElectionYear[];
    periodLabels: Record<string, string>;
    offices: ElectionOffice[];
    excluded: string[];
    termDatesInferred: boolean;
  };
  sources: ElectionSource[];
  declarations: ElectionDeclaration[];
  reviewNotes: string[];
  coverageGaps: ElectionCoverageGap[];
  coverage: {
    eventDeclarations: number;
    originalDeclarations: number;
    laterEvents: number;
    declarationsWithHolder: number;
    electedDeclarations: number;
    holderRecordsIncludingLaterEvents: number;
    postponedPlaceholders: number;
    noContestDeclarations: number;
    byElectionDeclarations: number;
    replacementDeclarations: number;
    linkedPostponedDeclarations: number;
    baseSeatCoverage: Record<string, Record<ElectionOffice, number>>;
    eventSeatCoverage: Record<string, Record<ElectionOffice, number>>;
  };
}
