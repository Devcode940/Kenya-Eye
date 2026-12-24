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
