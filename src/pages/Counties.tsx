import { useMemo, useState } from "react";
import { ChevronRight, Filter, MapPin } from "lucide-react";
import { COUNTIES, REGIONS } from "../data/counties";
import { COUNTY_FINANCE } from "../data/finance";
import { coalitionColor, formatPopulation } from "../lib/format";
import { useLanguage } from "../lib/i18n";
import { useRouter } from "../lib/router";
import { AuditBadge, Badge, Card, LayoutToggle, ScoreRing, SectionTitle } from "../components/ui";
import type { Coalition, Region } from "../lib/types";

type LayoutMode = "list" | "grid";

// Grid is the alternative layout — list is the default; the choice persists.
const STORAGE_KEY = "kyg-layout-counties";

function initialMode(): LayoutMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "list" || stored === "grid") return stored;
  } catch {
    // storage unavailable (private mode) — fall back to the default
  }
  return "list";
}

/**
 * All 47 counties (CoK 2010 Sch. 4) with region/governor/coalition filters and a
 * list ⇄ grid layout toggle. Every figure comes from the county master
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
        <LayoutToggle mode={mode} onChange={setLayout} />
      </div>

      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No counties match the current filters.</p>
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
