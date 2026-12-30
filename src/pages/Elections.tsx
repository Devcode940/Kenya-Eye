import { ArrowLeft, ExternalLink } from "lucide-react";
import { ElectionArchive } from "../components/ElectionArchive";
import { Badge, Card, DataGap } from "../components/ui";
import {
  ELECTION_DECLARATIONS,
  ELECTION_YEARS,
  electionEventLabel,
  electionOfficeLabel,
  electionStatusLabel,
  formatElectionDate,
  getElectionCoverageGap,
  getElectionDeclaration,
  getElectionSource,
  getLinkedElectionDeclarations,
} from "../data/elections";
import { useRouter } from "../lib/router";
import type { ElectionYear } from "../lib/types";

function queriedYear(value: string | undefined): ElectionYear {
  const year = Number(value);
  return ELECTION_YEARS.includes(year as ElectionYear) ? year as ElectionYear : 2022;
}

function queriedCounty(value: string | undefined): number | undefined {
  const code = Number(value);
  return Number.isInteger(code) && code >= 1 && code <= 47 ? code : undefined;
}

export function ElectionsPage() {
  const { route } = useRouter();
  const year = queriedYear(route.query.year);
  const countyCode = queriedCounty(route.query.county);
  return (
    <ElectionArchive
      key={`${year}:${countyCode ?? "all"}`}
      initialYear={year}
      initialCountyCode={countyCode}
    />
  );
}

function ProvenanceRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 border-b border-border py-2 last:border-0 sm:grid-cols-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm sm:col-span-2">{value}</dd>
    </div>
  );
}

export function ElectionDetailPage({ id }: { id: string }) {
  const { navigate } = useRouter();
  const declaration = getElectionDeclaration(id);
  if (!declaration) {
    return (
      <div className="p-8 text-center">
        <p className="font-display text-2xl">Election declaration not found</p>
        <p className="mt-2 text-sm text-muted-foreground">The archive contains only retrieved declarations; no record was inferred for this ID.</p>
        <button onClick={() => navigate("elections")} className="mt-4 inline-flex items-center gap-1 text-sm text-ke-green underline">
          <ArrowLeft className="h-4 w-4" /> Election archive
        </button>
      </div>
    );
  }

  const source = getElectionSource(declaration.sourceId);
  const linked = getLinkedElectionDeclarations(declaration);
  const gap = getElectionCoverageGap(declaration.seatKey);
  const correctionSource = declaration.correction ? getElectionSource(declaration.correction.sourceId) : undefined;
  const sourceHash = source?.sha256 ?? source?.localSha256 ?? source?.registeredSha256;
  const sourceHashLabel = source?.sha256 ? "PDF SHA-256" : source?.localSha256 ? "Local PDF SHA-256" : "Registered source SHA-256";
  const row = declaration.sourceRow;
  const rowParts = [
    row?.schedule,
    row?.page != null ? `PDF page ${row.page}` : undefined,
    row?.table != null ? `table ${row.table}` : undefined,
    row?.row != null ? `row ${row.row}` : undefined,
  ].filter((part): part is string => Boolean(part));

  return (
    <div className="space-y-6">
      <button
        onClick={() => navigate("elections", {}, { year: String(declaration.electionYear), county: String(declaration.countyCode) })}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to {declaration.electionYear} archive
      </button>

      <div>
        <div className="flex flex-wrap gap-2">
          <Badge className="border-border bg-muted text-muted-foreground">{electionOfficeLabel(declaration.office)}</Badge>
          <Badge className="border-border bg-sky-50 text-sky-800 dark:bg-sky-950/30 dark:text-sky-100">{electionEventLabel(declaration.eventType)}</Badge>
          <Badge className="border-border bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100">{electionStatusLabel(declaration.status)}</Badge>
          {declaration.isLaterDeclaration && <Badge className="border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-100">Later event</Badge>}
        </div>
        <h1 className="mt-3 font-display text-3xl sm:text-4xl">{declaration.countyName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {declaration.office === "mp" ? `${declaration.constituencyName ?? declaration.printedConstituencyName ?? "Constituency not recorded"} · ` : ""}
          Notice {declaration.noticeNumber} · {formatElectionDate(declaration.eventDate)}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="font-display text-xl">Declared holder{declaration.holders.length === 1 ? "" : "s"}</h2>
          {declaration.holders.length === 0 ? (
            <div className="mt-3"><DataGap note="This is a postponed-election placeholder. No holder is inferred from the original notice." /></div>
          ) : (
            <div className="mt-3 space-y-3">
              {declaration.holders.map((holder, index) => (
                <div key={`${holder.role}-${index}`} className="rounded-xl border border-border p-3">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{holder.role}</p>
                  <p className="mt-1 font-medium">{holder.name}</p>
                  {holder.printedParts && holder.printedParts.length > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">Source columns: {holder.printedParts.join(" | ")}</p>
                  )}
                  {holder.printedName && holder.printedName !== holder.name && (
                    <p className="mt-1 text-xs text-muted-foreground">Original printed name: {holder.printedName}</p>
                  )}
                </div>
              ))}
            </div>
          )}
          <dl className="mt-5">
            <ProvenanceRow label="Party" value={declaration.party || "Not stated"} />
            <ProvenanceRow label="Party abbreviation" value={declaration.partyAbbr || "Not stated"} />
            <ProvenanceRow label="Party code" value={declaration.partyCode || "Not stated"} />
            <ProvenanceRow label="Votes as printed" value={declaration.votesAsPrinted || "Not stated"} />
            {declaration.votes != null && <ProvenanceRow label="Normalized vote total" value={declaration.votes.toLocaleString("en-KE")} />}
            {declaration.voteNote && <ProvenanceRow label="Vote note" value={declaration.voteNote} />}
            {declaration.statusNote && <ProvenanceRow label="Status note" value={declaration.statusNote} />}
          </dl>
        </Card>

        <Card className="p-5">
          <h2 className="font-display text-xl">Event metadata</h2>
          <dl className="mt-3">
            <ProvenanceRow label="Election year" value={String(declaration.electionYear)} />
            <ProvenanceRow label="Event date" value={`${formatElectionDate(declaration.eventDate)} (not a term date)`} />
            <ProvenanceRow label="Gazette date" value={formatElectionDate(declaration.gazetteDate)} />
            <ProvenanceRow label="County code" value={`${String(declaration.countyCode).padStart(3, "0")} · ${declaration.printedCountyName}`} />
            {declaration.constituencyCode != null && (
              <ProvenanceRow label="Constituency" value={`${declaration.constituencyCode} · ${declaration.constituencyName ?? declaration.printedConstituencyName ?? "Not recorded"}`} />
            )}
            <ProvenanceRow label="Seat key" value={declaration.seatKey} />
          </dl>
          <button
            onClick={() => navigate("county", { code: String(declaration.countyCode) })}
            className="mt-4 w-full rounded-xl bg-ke-green py-2 text-sm text-white"
          >
            Open {declaration.countyName} County
          </button>
        </Card>
      </div>

      {declaration.correction && (
        <Card className="border-amber-300 bg-amber-50 p-5 dark:bg-amber-950/20">
          <h2 className="font-display text-xl">Corrigendum applied to this declaration</h2>
          <p className="mt-2 text-sm">
            Notice {declaration.correction.noticeNumber}: <span className="line-through">{declaration.correction.originalName}</span> → <strong>{declaration.correction.replacementName}</strong>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {declaration.correction.location} · gazetted {formatElectionDate(declaration.correction.gazetteDate)}
            {declaration.correction.printedPage ? ` · printed page ${declaration.correction.printedPage}` : ""}
          </p>
          {correctionSource && (
            <a href={correctionSource.officialUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-ke-green underline">
              Open corrigendum source <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </Card>
      )}

      {gap && (
        <Card className="border-amber-300 bg-amber-50 p-5 dark:bg-amber-950/20">
          <h2 className="font-display text-xl">General-election coverage gap</h2>
          <p className="mt-2 text-sm leading-relaxed">{gap.note}</p>
          <p className="mt-2 text-xs text-muted-foreground">Seat key: {gap.seatKey}. The later event remains a separate declaration.</p>
        </Card>
      )}

      {linked.length > 0 && (
        <Card className="p-5">
          <h2 className="font-display text-xl">Linked declarations for this seat</h2>
          <p className="mt-1 text-xs text-muted-foreground">Original and later events are shown side by side; neither is silently overwritten.</p>
          <div className="mt-3 space-y-2">
            {linked.map((item) => (
              <button
                key={item.id}
                onClick={() => navigate("election", { id: item.id })}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-border p-3 text-left hover:bg-muted/60"
              >
                <span>
                  <span className="block text-sm font-medium">{item.holders.length ? item.holders.map((holder) => holder.name).join(" · ") : "Postponed placeholder"}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{electionEventLabel(item.eventType)} · {formatElectionDate(item.eventDate)} · Notice {item.noticeNumber}</span>
                </span>
                <ArrowLeft className="h-4 w-4 rotate-180 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="font-display text-xl">Source provenance</h2>
          {source ? (
            <>
              <p className="mt-2 text-sm font-medium">{source.title}</p>
              <p className="mt-1 text-xs text-muted-foreground">{source.publisher} · {source.pdfName}</p>
              <dl className="mt-3">
                <ProvenanceRow label="Notice" value={source.noticeNumber} />
                <ProvenanceRow label="Gazette date" value={formatElectionDate(source.gazetteDate)} />
                {source.signedDate && <ProvenanceRow label="Notice signed" value={formatElectionDate(source.signedDate)} />}
                {source.electionDate && <ProvenanceRow label="Source election date" value={formatElectionDate(source.electionDate)} />}
                <ProvenanceRow label="PDF page" value={declaration.pdfPage == null ? "Not recorded for this retrieved text" : String(declaration.pdfPage)} />
                <ProvenanceRow label="Printed page" value={declaration.printedPage ?? "Not recorded"} />
                <ProvenanceRow label="Source row" value={rowParts.length ? rowParts.join(" · ") : "Schedule reference only"} />
                {row?.visualVerified && <ProvenanceRow label="Visual check" value={row.visualVerificationNote ?? "Checked against the rendered gazette page"} />}
                {sourceHash && <ProvenanceRow label={sourceHashLabel} value={sourceHash} />}
              </dl>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{source.retrievalNote}</p>
              <a href={source.officialUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-ke-green underline">
                Open official IEBC source <ExternalLink className="h-3 w-3" />
              </a>
            </>
          ) : (
            <DataGap note="The source registry entry for this declaration is missing." />
          )}
        </Card>

        <Card className="p-5">
          <h2 className="font-display text-xl">Printed values and review</h2>
          <dl className="mt-3">
            <ProvenanceRow label="Printed county" value={`${declaration.printedCountyCode} · ${declaration.printedCountyName}`} />
            {declaration.printedConstituencyCode && (
              <ProvenanceRow label="Printed constituency" value={`${declaration.printedConstituencyCode} · ${declaration.printedConstituencyName}`} />
            )}
            {declaration.referenceConstituencyName && declaration.referenceConstituencyName !== declaration.printedConstituencyName && (
              <ProvenanceRow label="2013 reference label" value={declaration.referenceConstituencyName} />
            )}
          </dl>
          {declaration.reviewFlags.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No additional review flag is attached to this row. Source-column order and printed values are retained.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              {declaration.reviewFlags.map((flag, index) => (
                <li key={`${flag}-${index}`} className="rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
                  {flag}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            This record describes an election declaration, not a verified current officeholder or an exact term. CECMs, MCAs/CAWs, appointed officials, tally centres and venues are excluded.
          </p>
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Archive record: {declaration.id} · {ELECTION_DECLARATIONS.length} declarations in the complete event dataset.
      </p>
    </div>
  );
}
