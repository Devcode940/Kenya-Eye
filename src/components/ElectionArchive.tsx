import { useMemo, useState } from "react";
import { ArrowRight, ExternalLink, Search } from "lucide-react";
import { COUNTIES } from "../data/counties";
import {
  ELECTION_DATASET,
  ELECTION_DECLARATIONS,
  ELECTION_YEARS,
  electionEventLabel,
  electionOfficeLabel,
  electionStatusLabel,
  formatElectionDate,
  getElectionSource,
} from "../data/elections";
import { useRouter } from "../lib/router";
import type { ElectionDeclaration, ElectionEventType, ElectionOffice, ElectionYear } from "../lib/types";
import { Badge, Card, Empty } from "./ui";
import { cn } from "../utils/cn";

const OFFICE_OPTIONS: { value: "all" | ElectionOffice; label: string }[] = [
  { value: "all", label: "All offices" },
  { value: "governor", label: "Governors" },
  { value: "senator", label: "Senators" },
  { value: "womanRepresentative", label: "Women Representatives" },
  { value: "mp", label: "MPs" },
];

const EVENT_OPTIONS: { value: "all" | ElectionEventType; label: string }[] = [
  { value: "all", label: "All events" },
  { value: "general", label: "General declarations" },
  { value: "postponed", label: "Postponed placeholders" },
  { value: "no_contest", label: "No contest" },
  { value: "by_election", label: "By-elections" },
  { value: "replacement", label: "Replacement declarations" },
];

function holderNames(declaration: ElectionDeclaration): string {
  if (declaration.holders.length === 0) return "No holder declared in this placeholder";
  return declaration.holders.map((holder) => holder.name).join(" · ");
}

function votesLabel(declaration: ElectionDeclaration): string {
  if (declaration.votes != null) return declaration.votes.toLocaleString("en-KE");
  return declaration.votesAsPrinted || "N/A";
}

function DeclarationRow({ declaration }: { declaration: ElectionDeclaration }) {
  const { navigate } = useRouter();
  const source = getElectionSource(declaration.sourceId);
  const seat = declaration.office === "mp"
    ? `${declaration.countyName} · ${declaration.constituencyName ?? declaration.printedConstituencyName ?? "Constituency not recorded"}`
    : declaration.countyName;
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start">
      <button
        type="button"
        onClick={() => navigate("election", { id: declaration.id })}
        className="min-w-0 flex-1 text-left"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className="border-border bg-muted text-muted-foreground">{electionOfficeLabel(declaration.office)}</Badge>
          <Badge className={cn(
            "border-border",
            declaration.eventType === "postponed" || declaration.eventType === "no_contest"
              ? "bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
              : declaration.eventType === "by_election" || declaration.eventType === "replacement"
                ? "bg-sky-50 text-sky-800 dark:bg-sky-950/30 dark:text-sky-100"
                : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100",
          )}>
            {electionEventLabel(declaration.eventType)}
          </Badge>
          {declaration.reviewFlags.length > 0 && (
            <Badge className="border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
              {declaration.reviewFlags.length} review {declaration.reviewFlags.length === 1 ? "flag" : "flags"}
            </Badge>
          )}
        </div>
        <p className="mt-2 font-medium">{holderNames(declaration)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {seat} · {formatElectionDate(declaration.eventDate)}
          {declaration.constituencyCode != null ? ` · constituency ${declaration.constituencyCode}` : ""}
        </p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Notice {declaration.noticeNumber} · gazetted {formatElectionDate(declaration.gazetteDate)}
        </p>
      </button>
      <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:w-40 sm:flex-col sm:items-end">
        <div className="text-left sm:text-right">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Votes as printed</p>
          <p className="text-sm font-semibold">{votesLabel(declaration)}</p>
          {declaration.votes != null && declaration.votesAsPrinted !== String(declaration.votes) && (
            <p className="text-[10px] text-muted-foreground">source: {declaration.votesAsPrinted}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">{electionStatusLabel(declaration.status)}</span>
          {source && (
            <a
              href={source.officialUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-ke-green underline"
              onClick={(event) => event.stopPropagation()}
            >
              Source <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

export interface ElectionArchiveProps {
  /** Fix the archive to one county (used on a county page). */
  countyCode?: number;
  /** Initial filters for the full archive page; the county filter remains editable. */
  initialYear?: ElectionYear;
  initialCountyCode?: number;
  embedded?: boolean;
}

export function ElectionArchive({
  countyCode,
  initialYear = 2022,
  initialCountyCode,
  embedded = false,
}: ElectionArchiveProps) {
  const [year, setYear] = useState<ElectionYear>(initialYear);
  const [office, setOffice] = useState<"all" | ElectionOffice>("all");
  const [eventType, setEventType] = useState<"all" | ElectionEventType>("all");
  const [selectedCounty, setSelectedCounty] = useState(countyCode != null ? String(countyCode) : initialCountyCode != null ? String(initialCountyCode) : "all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = embedded ? 12 : 40;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return ELECTION_DECLARATIONS.filter((declaration) => {
      if (declaration.electionYear !== year) return false;
      if (office !== "all" && declaration.office !== office) return false;
      if (eventType !== "all" && declaration.eventType !== eventType) return false;
      if (countyCode != null && declaration.countyCode !== countyCode) return false;
      if (countyCode == null && selectedCounty !== "all" && declaration.countyCode !== Number(selectedCounty)) return false;
      if (needle) {
        const haystack = [
          declaration.id,
          declaration.countyName,
          declaration.printedCountyName,
          declaration.constituencyName,
          declaration.printedConstituencyName,
          declaration.party,
          declaration.partyAbbr,
          declaration.noticeNumber,
          ...declaration.holders.flatMap((holder) => [holder.name, ...(holder.printedParts ?? [])]),
        ].join(" ").toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [countyCode, eventType, office, query, selectedCounty, year]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const selectedCountyName = selectedCounty === "all"
    ? undefined
    : COUNTIES.find((county) => county.code === Number(selectedCounty))?.name;
  const resetPage = () => setPage(0);

  return (
    <div className="space-y-4">
      {!embedded && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">IEBC · Kenya Gazette</p>
          <h1 className="font-display text-3xl sm:text-4xl">Election declarations archive</h1>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Source-backed declarations for 2013, 2017 and 2022. Original notices, postponed placeholders, no-contest declarations,
            by-elections and replacement declarations remain separate. Election dates are not exact term dates.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2" aria-label="Election year">
        {ELECTION_YEARS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={year === option}
            onClick={() => { setYear(option); resetPage(); }}
            className={cn(
              "rounded-full border px-4 py-2 text-sm font-medium transition",
              year === option
                ? "border-ke-green bg-ke-green text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-muted",
            )}
          >
            {option} <span className="ml-1 text-xs opacity-75">{ELECTION_DATASET.scope.periodLabels[String(option)]}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-muted-foreground">
          <span className="mb-1 block">Office</span>
          <select
            value={office}
            onChange={(event) => { setOffice(event.target.value as "all" | ElectionOffice); resetPage(); }}
            className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground"
          >
            {OFFICE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          <span className="mb-1 block">Event type</span>
          <select
            value={eventType}
            onChange={(event) => { setEventType(event.target.value as "all" | ElectionEventType); resetPage(); }}
            className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground"
          >
            {EVENT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        {countyCode == null && (
          <label className="text-xs text-muted-foreground">
            <span className="mb-1 block">County</span>
            <select
              value={selectedCounty}
              onChange={(event) => { setSelectedCounty(event.target.value); resetPage(); }}
              className="h-10 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            >
              <option value="all">All counties</option>
              {COUNTIES.map((county) => <option key={county.code} value={county.code}>{county.name}</option>)}
            </select>
          </label>
        )}
        <label className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-1">
          <span className="mb-1 block">Search declarations</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => { setQuery(event.target.value); resetPage(); }}
              placeholder="Name, seat, party or notice"
              className="h-10 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm text-foreground"
            />
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>
          {filtered.length} {filtered.length === 1 ? "declaration" : "declarations"}
          {selectedCountyName ? ` · ${selectedCountyName}` : ""}
          {countyCode != null ? ` · county ${String(countyCode).padStart(3, "0")}` : ""}
        </p>
        <p>Printed names and anomalies are retained; see each row’s review flags.</p>
      </div>

      {filtered.length === 0 ? (
        <Empty
          title="No declarations match these filters"
          body="Try another election year, office, event type or county. Missing declarations are shown as gaps, not filled with estimates."
        />
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {visible.map((declaration) => <DeclarationRow key={declaration.id} declaration={declaration} />)}
        </Card>
      )}

      {filtered.length > pageSize && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Page {Math.min(page + 1, pages)} of {pages}</p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((value) => Math.max(0, value - 1))}
              className="rounded-full border border-border px-3 py-1.5 text-sm disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page + 1 >= pages}
              onClick={() => setPage((value) => Math.min(pages - 1, value + 1))}
              className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-sm disabled:opacity-40"
            >
              Next <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {!embedded && (
        <Card className="p-4 text-xs leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground">Coverage and scope</p>
          <p className="mt-1">
            {ELECTION_DATASET.coverage.eventDeclarations} event declarations · {ELECTION_DATASET.coverage.originalDeclarations} original declarations · {ELECTION_DATASET.coverage.laterEvents} later events.
            {" "}{ELECTION_DATASET.coverage.postponedPlaceholders} postponed placeholders, {ELECTION_DATASET.coverage.noContestDeclarations} no-contest declaration and {ELECTION_DATASET.coverage.byElectionDeclarations} by-elections.
          </p>
          <p className="mt-1">
            Excluded: CECMs, MCAs/CAWs, appointed officials, tally centres and venues. The 2017 Kitutu Chache South general-election declaration is an explicit gap; its later by-election is not treated as the 8 August result.
          </p>
          <p className="mt-1">Dataset generated {ELECTION_DATASET.generatedDate}. Source metadata and retrieval/review notes are registered in the archive data; PDF binaries are not bundled.</p>
        </Card>
      )}
    </div>
  );
}
