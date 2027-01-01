import { useState } from "react";
import { ExternalLink, BookOpen, Terminal, Search, Loader2, FileText } from "lucide-react";
import { SENATE_LEADERSHIP, SENATE_ROSTER, SENATE_ROSTER_META, SENATE_SOURCES } from "../data/senate";
import { api, ApiError, type HansardSearchResponse } from "../lib/api";
import { Badge, Card, SectionTitle } from "../components/ui";

/** Client-side roster filter: name, county or party substring (case-insensitive). */
function matchesRosterRow(q: string, row: { name: string; party: string; county: string | null }): boolean {
  if (!q) return true;
  const needle = q.trim().toLowerCase();
  return (
    row.name.toLowerCase().includes(needle) ||
    row.party.toLowerCase().includes(needle) ||
    (row.county !== null && row.county.toLowerCase().includes(needle))
  );
}

export function SenatePage() {
  const elected = SENATE_ROSTER.filter((r) => r.seat === "Elected");
  const nominated = SENATE_ROSTER.filter((r) => r.seat === "Nominated");
  const partyCounts = new Map<string, number>();
  for (const r of SENATE_ROSTER) partyCounts.set(r.party, (partyCounts.get(r.party) ?? 0) + 1);
  const topParty = [...partyCounts.entries()].sort((a, b) => b[1] - a[1])[0];

  const [rosterFilter, setRosterFilter] = useState("");
  const filteredRoster = SENATE_ROSTER.filter((r) => matchesRosterRow(rosterFilter, r));

  // Hansard search (server-side DSpace proxy — see server/src/hansard.controller.ts).
  const [hansardQuery, setHansardQuery] = useState("");
  const [hansardData, setHansardData] = useState<HansardSearchResponse | null>(null);
  const [hansardError, setHansardError] = useState<string | null>(null);
  const [hansardLoading, setHansardLoading] = useState(false);

  async function runHansardSearch(e: React.FormEvent) {
    e.preventDefault();
    const query = hansardQuery.trim();
    if (query === "" || hansardLoading) return;
    setHansardLoading(true);
    setHansardError(null);
    try {
      setHansardData(await api.hansardSearch(query));
    } catch (err) {
      setHansardData(null);
      setHansardError(err instanceof ApiError ? err.message : "Hansard search failed unexpectedly.");
    } finally {
      setHansardLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-3xl border border-border">
        <img src="/images/nairobi.jpg" alt="Nairobi" className="h-44 w-full object-cover sm:h-52" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/20" />
        <div className="absolute inset-0 flex flex-col justify-end p-6 text-white">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-ke-gold">Parliament of Kenya · Upper House</p>
          <h1 className="font-display text-4xl">The Senate — 13th Parliament</h1>
          <p className="mt-1 max-w-2xl text-sm text-white/80">
            67 seats: 47 county constituencies + 20 nominated (16 women, 2 youth, 2 PWD). Allocates national revenue to
            counties (Art. 217) and oversees county spending. The roster reconciles the OpenSanctions snapshot with the official Parliament profile for the omitted Isiolo seat.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Listed seats</p>
          <p className="font-display text-3xl">{SENATE_ROSTER.length}</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Elected (counties)</p>
          <p className="font-display text-3xl">{elected.length}</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Nominated</p>
          <p className="font-display text-3xl">{nominated.length}</p>
        </Card>
        <Card className="p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Largest party</p>
          <p className="font-display text-3xl">{topParty ? topParty[0] : "—"}</p>
          <p className="text-[11px] text-muted-foreground">{topParty ? `${topParty[1]} senators` : ""}</p>
        </Card>
      </div>

      <Card className="p-5">
        <SectionTitle kicker="parliament.go.ke" title="House leadership" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SENATE_LEADERSHIP.map((l) => (
            <div key={l.role} className="rounded-xl border border-border p-3">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{l.role}</p>
              <p className="mt-1 font-medium">{l.name}</p>
              <Badge className="mt-1 border-border">{l.party}</Badge>
            </div>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-0">
          <SectionTitle kicker={`Mixed evidence · ${SENATE_ROSTER_META.upstreamMetadataStatus}` } title={`Reconciled roster — ${SENATE_ROSTER.length} listed senators`} />
          <label className="flex items-center gap-2 rounded-xl border border-border bg-background px-3">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={rosterFilter}
              onChange={(e) => setRosterFilter(e.target.value)}
              placeholder="Filter by name, county or party…"
              aria-label="Filter the Senate roster"
              className="h-9 w-56 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>
        <div className="overflow-x-auto p-5 pt-2">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                {["Seat", "County", "Senator", "Party", "Evidence"].map((h) => (
                  <th key={h} className="px-2 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredRoster.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-2 py-2">
                    <Badge className={r.seat === "Elected" ? "border-ke-green text-ke-green" : "border-border"}>{r.seat}</Badge>
                  </td>
                  <td className="px-2 py-2">{r.county ?? "—"}</td>
                  <td className="px-2 py-2 font-medium">{r.name}</td>
                  <td className="px-2 py-2">{r.party}</td>
                  <td className="px-2 py-2 text-xs">{r.sourceTier === "primary" && r.sourceUrl ? <span><a className="text-ke-green underline" href={r.sourceUrl} target="_blank" rel="noreferrer">Primary · IEBC/Parliament</a><span className="block text-[10px] text-muted-foreground">Effective {r.effectiveDate ?? "not recorded"}</span><span className="block max-w-56 text-[10px] text-muted-foreground">{r.documentVersion}</span></span> : <span><a className="text-muted-foreground underline" href={SENATE_ROSTER_META.url} target="_blank" rel="noreferrer">Secondary · OpenSanctions mirror</a><span className="block text-[10px] text-muted-foreground">Effective date not independently verified</span></span>}</td>
                </tr>
              ))}
              {filteredRoster.length === 0 && (
                <tr className="border-t border-border">
                  <td colSpan={5} className="px-2 py-6 text-center text-muted-foreground">
                    No senators match “{rosterFilter}”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-border p-5 pt-3 text-[11px] leading-relaxed text-muted-foreground">
          <p>
            Source: OpenSanctions <span className="font-mono">ke_senate</span> offline snapshot (secondary mirror) plus four official primary-source supplements
            · export {SENATE_ROSTER_META.exportedAt} · {SENATE_ROSTER_META.entityCount} observed entities · {SENATE_ROSTER_META.targetCount} observed target persons · SHA-1{" "}
            <span className="font-mono">{SENATE_ROSTER_META.snapshotSha1.slice(0, 12)}…</span>
          </p>
          <p className="mt-1">
            Upstream metadata status: {SENATE_ROSTER_META.upstreamMetadataStatus}. The 47 elected + 20 nominated totals are structural coverage checks, not independent confirmation of every holder. Four current holders have direct IEBC Gazette or Parliament profile/Hansard evidence links; the remaining rows are secondary mirror data and require individual verification. The Baringo Gazette Notice 17611 PDF is listed by IEBC but its contents remain unverified; the current-holder date is supported by Parliament Hansard. The IEBC Gazette Notice 17611 PDF is linked but its contents have not been independently verified; Parliament Hansard confirms Cheburet Kiprono Chemitei's oath on 2 December 2025.
          </p>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle kicker="hansardsn.parliament.go.ke · DSpace REST" title="Search Senate Hansard" />
        <form onSubmit={runHansardSearch} className="flex gap-2">
          <input
            value={hansardQuery}
            onChange={(e) => setHansardQuery(e.target.value)}
            placeholder="Debate topics, bill names, dates…"
            aria-label="Search Senate Hansard reports"
            className="h-11 flex-1 rounded-xl border border-border bg-background px-4 text-sm outline-none placeholder:text-muted-foreground"
          />
          <button
            type="submit"
            disabled={hansardLoading || hansardQuery.trim() === ""}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-ke-green px-5 text-sm font-medium text-white disabled:opacity-50"
          >
            {hansardLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
            Search
          </button>
        </form>

        {hansardError && (
          <div className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
            {hansardError}
            <p className="mt-1 text-xs opacity-80">
              The Hansard repository is proxied by this app’s API; if it is down upstream, try again later or open{" "}
              <a href="https://hansardsn.parliament.go.ke" target="_blank" rel="noreferrer" className="underline">
                hansardsn.parliament.go.ke
              </a>
              .
            </p>
          </div>
        )}

        {hansardData && hansardData.items.length === 0 && (
          <p className="mt-4 text-sm text-muted-foreground">No Hansard reports matched “{hansardData.query}”.</p>
        )}

        {hansardData && hansardData.items.length > 0 && (
          <div className="mt-4 space-y-2">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {hansardData.totalElements.toLocaleString()} report(s) · newest first
            </p>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {hansardData.items.map((item, i) => (
                <li key={item.id ?? i} className="flex items-start justify-between gap-3 p-3">
                  <div>
                    <p className="text-sm font-medium">{item.title}</p>
                    {item.issued && <p className="mt-0.5 text-xs text-muted-foreground">Issued {item.issued}</p>}
                  </div>
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-xs text-ke-green underline"
                    >
                      <ExternalLink className="h-3 w-3" /> open
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!hansardData && !hansardError && !hansardLoading && (
          <p className="mt-3 text-xs text-muted-foreground">
            Full-text search across Senate Hansard reports (DSpace repository, served through this app’s API — no CORS).
          </p>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle kicker="Live data" title="How to get info from the Senate (verified sources)" />
        <div className="space-y-3">
          {SENATE_SOURCES.map((s) => (
            <div key={s.name} className="rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{s.name}</p>
                <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-ke-green underline">
                  <ExternalLink className="h-3 w-3" /> {s.url.replace(/^https?:\/\//, "")}
                </a>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{s.how}</p>
              <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-muted/70 p-2 font-mono text-[11px] leading-relaxed">
                <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {s.curl}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground">
          <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-ke-green" />
          Roster data is generated from the OpenSanctions mirror and reconciled with the official Parliament profile for Isiolo; the generator enforces 47 unique elected county seats plus 20 nominated seats (npm run data:senate).
          Hansard content is served through this app’s GET /api/hansard proxy to the DSpace REST API, so the browser
          never talks to parliament.go.ke directly.
        </p>
      </Card>
    </div>
  );
}
