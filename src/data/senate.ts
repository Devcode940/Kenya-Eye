// Senate of Kenya — 13th Parliament (2022–2027).
//
// The current roster is ingested directly from the Parliament of Kenya Senate member directory.
// Every elected and nominated entry links to an individual official Parliament profile.
// Historical IEBC declarations remain a separate archive, not the current roster.

import type { SenateRosterMeta, SenateRosterRow } from "./senate-roster";

export { SENATE_ROSTER, SENATE_ROSTER_META } from "./senate-roster";
export type { SenateRosterMeta, SenateRosterRow };

export interface SenateLeader {
  role: string;
  name: string;
  party: string;
  sourceUrl: string;
  retrievedAt: string;
  evidenceMode: "direct";
}

export const SENATE_LEADERSHIP: SenateLeader[] = [
  { role: "Speaker of the Senate", name: "Rt. Hon. Amason Jeffah Kingi, EGH, MP", party: "—", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
  { role: "Deputy Speaker", name: "Sen. Kathuri Murungi, MGH, MP", party: "UDA", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
  { role: "Senate Majority Leader", name: "Sen. Cheruiyot Aaron Kipkirui, EGH, MP", party: "UDA", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
  { role: "Senate Minority Leader", name: "Sen. Justice (Rtd.) Madzayo Stewart Mwachiru, EGH, MP", party: "ODM", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
  { role: "Senate Majority Whip", name: "Sen. David Wakoli Wafula, MP", party: "(Ford K)", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
  { role: "Senate Minority Whip", name: "Sen. Olekina Ledama, MP", party: "ODM", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
  { role: "Clerk of the Senate", name: "Mr. Jeremiah M Nyegenye, CBS", party: "—", sourceUrl: "https://www.parliament.go.ke/the-senate/", retrievedAt: "2027-01-01", evidenceMode: "direct" },
];

// Official Senate roster and leadership sources captured 1 January 2027.
export const SENATE_SOURCES = [
  {
    name: "Official Senate roster (parliament.go.ke)",
    url: "https://www.parliament.go.ke/the-senate/senators",
    how: "HTML table of all 67 senators (name, county, party, elected/nominated) plus individual official member profile pages. This app ingests the directory directly at build time.",
    curl: "curl -sL 'https://www.parliament.go.ke/the-senate/senators' | grep -oP '(?<=<td>)[^<]+'",
  },
  {
    name: "Senate Hansard (official debates) — DSpace REST API",
    url: "https://hansardsn.parliament.go.ke/server/api/",
    how: "DSpace 7 repository (~1,300 reports, 2013–2026). Searchable in-app via this API's GET /api/hansard proxy (server-side, no CORS): discover/search/objects with dsoType=ITEM, sorted by dc.date.issued.",
    curl: "curl -s 'https://hansardsn.parliament.go.ke/server/api/discover/search/objects?dsoType=ITEM&size=10' | jq '._embedded.searchResult._embedded.objects[0]._embedded.indexableObject.name'",
  },
  {
    name: "Senate business: Bills, Order Papers, Motions",
    url: "https://www.parliament.go.ke/the-senate",
    how: "Order Papers, Hansard links and the Bills tracker for the Senate are published under The Senate menu on parliament.go.ke (e.g. Senate Bill No. 39 of 2024 debated 25 Mar 2026).",
    curl: "Open https://www.parliament.go.ke/the-senate → Bills / Order Papers",
  },
  {
    name: "IPU Parline — Kenya Senate (structured + CSV/XLS)",
    url: "https://data.ipu.org/parliament/KE/KE-UC01/",
    how: "Inter-Parliamentary Union data: chamber structure, 47 directly elected + nominated members, current count 67, with XLS/CSV historical downloads.",
    curl: "See 'Historical data' → XLS/CSV on the page",
  },
  {
    name: "OpenSanctions — ke_senate (secondary cross-check only)",
    url: "https://www.opensanctions.org/datasets/ke_senate/",
    how: "Secondary mirror retained for historical cross-checks only. It is not used as the current officeholder source; current names, parties, seats and profile links come from Parliament of Kenya.",
    curl: "Not used by current ingestion; retained as a secondary cross-check only.",
  },
  {
    name: "EveryPolitician (MySociety) — Popolo JSON per parliament",
    url: "https://data.mysociety.org/datasets/everypolitician-kenya-assembly/",
    how: "Popolo JSON + CSV per parliament term for MPs and senators; libraries for Python/Ruby.",
    curl: "All Data as Popolo JSON from the dataset page",
  },
  {
    name: "Mzalendo — Hansard search, scorecards, #MbungeSpotlight",
    url: "https://www.mzalendo.com/",
    how: "Non-partisan parliamentary monitor: searchable Hansard, MP/senator scorecards, daily bills & motions, #Dokeza public participation.",
    curl: "Open https://www.mzalendo.com/ → Hansard / Scorecards",
  },
  {
    name: "Kenya Open Data Portal (opendata.go.ke, Socrata API)",
    url: "https://www.opendata.go.ke/d/4ein-76wj",
    how: "Hosts 'The Hansard as published by Parliament of Kenya'. Query via Socrata: /api/views/4ein-76wj/rows.json",
    curl: "curl -s 'https://www.opendata.go.ke/api/views/4ein-76wj/rows.json?$limit=50'",
  },
  {
    name: "Kenya Law — Bills & Acts",
    url: "https://kenyalaw.org/",
    how: "Official-ish repository of bills, acts and the Kenya Gazette; useful for tracking Senate-passed legislation.",
    curl: "Open https://kenyalaw.org/kenyalaw/legislation/",
  },
];

/** Provenance of the generated roster (source version, hashes, counts). */
export type { SenateRosterMeta as SenateRosterProvenance };
