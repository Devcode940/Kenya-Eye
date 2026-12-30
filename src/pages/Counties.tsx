import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Filter, ListTree, MapPin } from "lucide-react";
import { COUNTIES, REGIONS } from "../data/counties";
import { COUNTY_FINANCE } from "../data/finance";
import { coalitionColor, formatPopulation } from "../lib/format";
import { useLanguage } from "../lib/i18n";
import { useRouter } from "../lib/router";
import { AuditBadge, Badge, Card, LayoutToggle, ScoreRing, SectionTitle } from "../components/ui";
import { CountyTree } from "../components/CountyTree";
import type { Coalition, County, Region } from "../lib/types";

type LayoutMode = "list" | "grid" | "hierarchy" | "tree";

// List is the default; grid, region hierarchy and county trees are alternatives.
const STORAGE_KEY = "kyg-layout-counties";

function initialMode(): LayoutMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "list" || stored === "grid" || stored === "hierarchy" || stored === "tree") return stored;
  } catch {
    // storage unavailable (private mode) — fall back to the default
  }
  return "list";
}

function CountyHierarchy({
  counties,
  countyName,
  onOpen,
}: {
  counties: County[];
  countyName: (name: string) => string;
  onOpen: (code: number) => void;
}) {
  const groups = REGIONS.map((region) => ({
    region,
    counties: counties.filter((county) => county.region === region),
  })).filter((group) => group.counties.length > 0);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-3">
        <ListTree className="h-5 w-5 text-ke-green" aria-hidden />
        <div>
          <p className="font-display text-lg font-semibold">Kenya</p>
          <p className="text-xs text-muted-foreground">
            {counties.length} counties · region → county hierarchy
          </p>
        </div>
      </div>
      <div className="space-y-3 p-3 sm:p-4">
        {groups.map((group) => (
          <details key={group.region} open className="group rounded-xl border border-border bg-card/60">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-ke-green">
              <span className="flex min-w-0 items-center gap-2">
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
                <span>
                  <span className="block font-medium">{group.region}</span>
                  <span className="block text-xs text-muted-foreground">
                    {group.counties.length} {group.counties.length === 1 ? "county" : "counties"}
                  </span>
                </span>
              </span>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Region</span>
            </summary>
            <div className="ml-3 border-l border-border pl-3 sm:ml-5 sm:pl-4">
              {group.counties.map((county) => {
                const fin = COUNTY_FINANCE.find((f) => f.countyName === county.name);
                return (
                  <button
                    key={county.code}
                    type="button"
                    onClick={() => onOpen(county.code)}
                    className="flex w-full items-start gap-3 border-t border-border/70 px-2 py-3 text-left first:border-t-0 hover:bg-muted/50"
                  >
                    <span className="w-8 shrink-0 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {String(county.code).padStart(3, "0")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{countyName(county.name)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {county.governor.name} · {formatPopulation(county.population)}
                      </span>
                    </span>
                    <span className="flex flex-wrap justify-end gap-1">
                      <Badge className={coalitionColor(county.governor.coalition)}>
                        {county.governor.party || county.governor.coalition}
                      </Badge>
                      {fin && <AuditBadge opinion={fin.auditOpinion} />}
                    </span>
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                );
              })}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}

/**
 * All 47 counties (CoK 2010 Sch. 4) with region/governor/coalition filters and a
 * list ⇄ grid ⇄ hierarchy ⇄ tree layout toggle. Every figure comes from the county master
 * (IEBC 2022 leadership, KNBS 2019 population) and finance.json — N/A where
 * unpublished. This is the bottom-nav "47 Counties" destination.
 */
export function CountiesPage() {
  const { t, countyName } = useLanguage();
  const { navigate } = useRouter();
  const [q, setQ] = useState("");
  const [region, setRegion] = useState<Region | "All">("All");
  const [coalition, setCoalition] = useState<Coalition | "All">("All");
  const [mode, setMode] = useState<LayoutMode>(initialMode);

  const setLayout = (next: LayoutMode) => {
    setMode(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage unavailable — the in-memory state still applies
    }
  };

  const filtered = useMemo(() => {
    return COUNTIES.filter((c) => {
      if (region !== "All" && c.region !== region) return false;
      if (coalition !== "All" && c.governor.coalition !== coalition) return false;
      if (q) {
        const s = `${c.name} ${c.governor.name} ${c.governor.party}`.toLowerCase();
        if (!s.includes(q.toLowerCase())) return false;
      }
      return true;
    });
  }, [q, region, coalition]);

  return (
    <div className="space-y-6">
      <SectionTitle
        kicker="Devolution · CoK 2010 Sch. 4"
        title="47 Counties"
        action={
          <span className="text-xs text-muted-foreground">
            {filtered.length} shown · KNBS 2019
          </span>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Filter className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by county or governor"
            className="h-9 w-full rounded-full border border-border bg-card pl-9 pr-3 text-sm outline-none"
          />
        </div>
        <select
          value={region}
          onChange={(e) => setRegion(e.target.value as Region | "All")}
          className="h-9 rounded-full border border-border bg-card px-3 text-sm"
        >
          <option value="All">All regions</option>
          {REGIONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          value={coalition}
          onChange={(e) => setCoalition(e.target.value as Coalition | "All")}
          className="h-9 rounded-full border border-border bg-card px-3 text-sm"
        >
          <option value="All">All coalitions</option>
          <option>Kenya Kwanza</option>
          <option>Azimio</option>
          <option>Independent</option>
          <option>Other</option>
        </select>
        <LayoutToggle
          mode={mode}
          onChange={setLayout}
          onHierarchyChange={() => setLayout("hierarchy")}
          onTreeChange={() => setLayout("tree")}
        />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No counties match the current filters.</p>
      ) : mode === "tree" ? (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {filtered.map((county) => (
            <CountyTree
              key={county.code}
              county={county}
              countyName={countyName}
              finance={COUNTY_FINANCE.find((fin) => fin.countyName === county.name)}
              defaultExpanded={false}
              onCitizenInteraction={() =>
                navigate("county", { code: String(county.code) }, { section: "citizen" })
              }
            />
          ))}
        </div>
      ) : mode === "hierarchy" ? (
        <CountyHierarchy
          counties={filtered}
          countyName={countyName}
          onOpen={(code) => navigate("county", { code: String(code) })}
        />
      ) : mode === "list" ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {filtered.map((c) => {
            const fin = COUNTY_FINANCE.find((f) => f.countyName === c.name);
            return (
              <button
                key={c.code}
                onClick={() => navigate("county", { code: String(c.code) })}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
              >
                <span className="w-9 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {String(c.code).padStart(3, "0")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{countyName(c.name)}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.governor.name} · {c.region}
                  </p>
                </div>
                <Badge className={coalitionColor(c.governor.coalition)}>{c.governor.party || c.governor.coalition}</Badge>
                {fin && <AuditBadge opinion={fin.auditOpinion} />}
                <span className="hidden text-xs text-muted-foreground sm:block">
                  {formatPopulation(c.population)}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => {
            const fin = COUNTY_FINANCE.find((f) => f.countyName === c.name);
            return (
              <Card key={c.code} className="p-4" onClick={() => navigate("county", { code: String(c.code) })}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                      County {String(c.code).padStart(3, "0")} · {c.region}
                    </p>
                    <h3 className="font-display text-xl">{countyName(c.name)}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{c.governor.name}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Badge className={coalitionColor(c.governor.coalition)}>{c.governor.party || c.governor.coalition}</Badge>
                      {fin && <AuditBadge opinion={fin.auditOpinion} />}
                    </div>
                  </div>
                  <ScoreRing score={fin?.complianceScore ?? null} size={64} label="CoG" />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">Population</p>
                    <p className="font-medium">{formatPopulation(c.population)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Area</p>
                    <p className="font-medium">{Math.round(c.area).toLocaleString()} km²</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Absorption</p>
                    <p className="font-medium">
                      {fin?.overallAbsorption != null ? `${fin.overallAbsorption}%` : "N/A"}
                    </p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <MapPin className="h-3.5 w-3.5" />
        {t("footer.sources")}
      </p>
    </div>
  );
}
