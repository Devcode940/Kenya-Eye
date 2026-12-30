// Generated from the reviewed IEBC/Kenya Gazette declaration extracts.
// The JSON retains source columns, printed-page references and review flags;
// do not use it to infer exact term dates or to overwrite the current directory.
import datasetJson from "./election-declarations.json";
import type {
  ElectionDataset,
  ElectionDeclaration,
  ElectionEventType,
  ElectionOffice,
  ElectionSource,
  ElectionStatus,
  ElectionYear,
} from "../lib/types";

export const ELECTION_DATASET = datasetJson as unknown as ElectionDataset;
export const ELECTION_DECLARATIONS = ELECTION_DATASET.declarations;
export const ELECTION_SOURCES = ELECTION_DATASET.sources;
export const ELECTION_YEARS = ELECTION_DATASET.scope.electionYears;

const SOURCE_BY_ID = new Map(ELECTION_SOURCES.map((source) => [source.id, source]));
const DECLARATION_BY_ID = new Map(ELECTION_DECLARATIONS.map((declaration) => [declaration.id, declaration]));

export function getElectionSource(id: string): ElectionSource | undefined {
  return SOURCE_BY_ID.get(id);
}

export function getElectionDeclaration(id: string): ElectionDeclaration | undefined {
  return DECLARATION_BY_ID.get(id);
}

export function getElectionDeclarationsForCounty(
  countyCode: number,
  year?: ElectionYear,
): ElectionDeclaration[] {
  return ELECTION_DECLARATIONS.filter(
    (declaration) => declaration.countyCode === countyCode && (year === undefined || declaration.electionYear === year),
  );
}

export function getElectionDeclarationsForSeat(seatKey: string): ElectionDeclaration[] {
  return ELECTION_DECLARATIONS.filter((declaration) => declaration.seatKey === seatKey);
}

export function getLinkedElectionDeclarations(declaration: ElectionDeclaration): ElectionDeclaration[] {
  const linkedIds = new Set(
    [declaration.relatedDeclarationId, declaration.supersedesId].filter((id): id is string => Boolean(id)),
  );
  return ELECTION_DECLARATIONS.filter(
    (candidate) => candidate.id !== declaration.id && (linkedIds.has(candidate.id) || candidate.seatKey === declaration.seatKey),
  );
}

export function getElectionCoverageGap(seatKey: string) {
  return ELECTION_DATASET.coverageGaps.find((gap) => gap.seatKey === seatKey);
}

export function electionOfficeLabel(office: ElectionOffice): string {
  return {
    governor: "Governor / Deputy Governor",
    senator: "Senator",
    womanRepresentative: "Woman Representative",
    mp: "National Assembly MP",
  }[office];
}

export function electionEventLabel(eventType: ElectionEventType): string {
  return {
    general: "General election declaration",
    postponed: "Postponed / no holder declared",
    no_contest: "Declaration of no contest",
    by_election: "By-election declaration",
    replacement: "Replacement declaration after postponed poll",
  }[eventType];
}

export function electionStatusLabel(status: ElectionStatus): string {
  return {
    elected: "Elected",
    postponed: "Postponed",
    no_contest: "No contest",
    by_election: "By-election",
  }[status];
}

export function formatElectionDate(date: string): string {
  return new Intl.DateTimeFormat("en-KE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}
