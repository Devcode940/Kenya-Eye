import { useMemo, useState } from "react";
import { allRepresentatives, COUNTIES } from "../data/counties";
import { CECM_COVERAGE_GAPS, CECM_META, CECM_RECORDS, type CecmRecord } from "../data/cecm";
import { useRouter } from "../lib/router";
import { Avatar, Card, CoalitionBadge, DataGap, Empty, LayoutToggle } from "../components/ui";
import { cn } from "../utils/cn";
import { repImage } from "../data/rep-images";
import type { Coalition, Level } from "../lib/types";
import {
  REPRESENTATIVE_CATEGORIES,
  REPRESENTATIVE_CATEGORY_QUERY,
  representativeCategoryFromQuery,
  type RepresentativeCategory,
} from "../lib/representative-categories";

type Category = RepresentativeCategory;
type LayoutMode = "list" | "grid";

const CATEGORIES: readonly Category[] = REPRESENTATIVE_CATEGORIES;

// Grid is the alternative layout — list is the default; the choice persists.
const STORAGE_KEY = "kyg-layout-reps";

function initialMode(): LayoutMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "list" || stored === "grid") return stored;
  } catch {
    // storage unavailable (private mode) — fall back to the default
  }
  return "list";
}

/** Title-based category match for the representatives dataset. MCAs have no
 * records — the predicate exists so ingested assembly data later lands
 * automatically. "CECMs" never matches persons: that category renders the
 * separately sourced CECM roster (CECM_RECORDS) below. */
function inCategory(title: string, category: Category): boolean {
  switch (category) {
    case "All":
      return true;
    case "MPs":
      return title.startsWith("MP");
    case "Governors":
      return title.startsWith("Governor");
    case "Senators":
      return title.startsWith("Senator");
    case "MCAs":
      return title.startsWith("MCA") || title.includes("Member of County Assembly");
    case "Women's Reps":
      return title.startsWith("Woman");
    case "CECMs":
      return false;
  }
}

function CecmRows({ rows, mode }: { rows: readonly CecmRecord[]; mode: LayoutMode }) {
  if (mode === "list") {
    return (
      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
        {rows.map((r) => (
          <div key={r.id} className="flex w-full items-center gap-3 px-4 py-3">
            <Avatar name={r.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{r.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {r.portfolio}
                {r.appointmentDate ? ` · appointed ${r.appointmentDate}` : ""}
              </p>
            </div>
            <span className="hidden truncate text-xs text-muted-foreground sm:block">{r.county}</span>
            <a
              href={r.sourceUrl}
              target="_blank"
              rel="noreferrer"
              title={`${r.source} · last updated ${r.lastUpdated}`}
              className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted"
            >
              Source
            </a>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
          <Avatar name={r.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.name}</p>
            <p className="truncate text-xs text-muted-foreground">{r.portfolio}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{r.county}</span>
              <a
                href={r.sourceUrl}
                target="_blank"
                rel="noreferrer"
                title={`${r.source} · last updated ${r.lastUpdated}`}
                className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted"
              >
                Source
              </a>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function RepsPage() {
  const { navigate, route } = useRouter();
  const [q, setQ] = useState("");
  const category = representativeCategoryFromQuery(route.query.category);
  const [level, setLevel] = useState<Level | "All">("All");
  const [coalition, setCoalition] = useState<Coalition | "All">("All");
  const [county, setCounty] = useState("All");
  const [mode, setMode] = useState<LayoutMode>(initialMode);
  const [page, setPage] = useState(0);
  const pageSize = 30;

  const selectCategory = (next: Category) => {
    setPage(0);
    navigate("reps", {}, next === "All" ? {} : { category: REPRESENTATIVE_CATEGORY_QUERY[next] });
  };

  const setLayout = (next: LayoutMode) => {
    setMode(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage unavailable — the in-memory state still applies
    }
  };

  const isCecms = category === "CECMs";
  const all = useMemo(() => allRepresentatives(), []);

  // Person categories: title/level/coalition/county/q over the representatives
  // dataset. The CECMs category: q + county over the sourced CECM roster —
  // level and coalition are person attributes and do not apply. Two typed
  // memos (never one union) so each render branch stays strongly typed.
  const personFiltered = useMemo(() => {
    if (isCecms) return [];
    return all.filter((p) => {
      if (!inCategory(p.title, category)) return false;
      if (level !== "All" && p.level !== level) return false;
      if (coalition !== "All" && p.coalition !== coalition) return false;
      if (county !== "All" && p.countyCode !== Number(county)) return false;
      if (q) {
        const s = `${p.name} ${p.title} ${p.party} ${p.jurisdiction}`.toLowerCase();
        if (!s.includes(q.toLowerCase())) return false;
      }
      return true;
    });
  }, [all, q, category, level, coalition, county, isCecms]);

  const cecmFiltered = useMemo(() => {
    if (!isCecms) return [];
    const countyName = county === "All" ? null : (COUNTIES.find((c) => c.code === Number(county))?.name ?? null);
    return CECM_RECORDS.filter((r) => {
      if (countyName && r.county !== countyName) return false;
      if (q) {
        const s = `${r.name} ${r.portfolio} ${r.county}`.toLowerCase();
        if (!s.includes(q.toLowerCase())) return false;
      }
      return true;
    });
  }, [q, county, isCecms]);

  const filtered = isCecms ? cecmFiltered : personFiltered;
  const personSlice = personFiltered.slice(page * pageSize, (page + 1) * pageSize);
  const cecmSlice = cecmFiltered.slice(page * pageSize, (page + 1) * pageSize);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));

  const governors = all.filter((p) => p.title.startsWith("Governor")).length;
  const senators = all.filter((p) => p.title.startsWith("Senator")).length;
  const wrs = all.filter((p) => p.title.startsWith("Woman")).length;
  const mps = all.filter((p) => p.title.startsWith("MP")).length;
  const mcas = all.filter((p) => p.title.startsWith("MCA") || p.title.includes("Member of County Assembly")).length;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Parliament · County offices · Official sources</p>
        <h1 className="font-display text-3xl sm:text-4xl">Representatives directory</h1>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Representative categories">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            aria-pressed={category === c}
            onClick={() => selectCategory(c)}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
              category === c
                ? "border-ke-green bg-ke-green text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-muted",
            )}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Governors", governors],
          ["Senators", senators],
          ["Women Reps", wrs],
          ["MPs (occupied / 290 seats)", mps],
          ["MCA records (not ingested)", mcas],
          ["CECMs (sourced)", CECM_RECORDS.length],
        ].map(([l, v]) => (
          <Card key={String(l)} className="p-3 text-center">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">{l}</p>
            <p className="font-display text-2xl">{v}</p>
          </Card>
        ))}
      </div>
      <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
        <p><strong className="text-foreground">Directory coverage:</strong> 289 of 290 constituency MP seats are occupied in the Parliament roster; Isiolo South is listed vacant. All 47 county senators link to Parliament member profiles. The sourced CECM directory has {CECM_META.recordCount} records across {CECM_META.countiesCovered} of 47 counties. No sourced MCA roster has been ingested; an empty MCA result does not mean county assembly seats are vacant.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder={isCecms ? "Search by name, department, or county…" : "Search by name, county, or party…"}
          className="h-10 min-w-[200px] flex-1 rounded-full border border-border bg-card px-4 text-sm"
        />
        {!isCecms && (
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value as Level | "All");
              setPage(0);
            }}
            className="h-10 rounded-full border border-border bg-card px-3 text-sm"
          >
            <option value="All">All levels</option>
            <option>National</option>
            <option>County</option>
            <option>Constituency</option>
          </select>
        )}
        {!isCecms && (
          <select
            value={coalition}
            onChange={(e) => {
              setCoalition(e.target.value as Coalition | "All");
              setPage(0);
            }}
            className="h-10 rounded-full border border-border bg-card px-3 text-sm"
          >
            <option value="All">All coalitions</option>
            <option>Kenya Kwanza</option>
            <option>Azimio</option>
            <option>Independent</option>
            <option>Other</option>
          </select>
        )}
        <select
          value={county}
          onChange={(e) => {
            setCounty(e.target.value);
            setPage(0);
          }}
          className="h-10 rounded-full border border-border bg-card px-3 text-sm"
        >
          <option value="All">All counties</option>
          {COUNTIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="ml-auto">
          <LayoutToggle mode={mode} onChange={setLayout} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {filtered.length} {isCecms ? "sourced CECMs" : "county officeholders"} · page {page + 1} / {pages}
        {isCecms && ` · ${CECM_META.countiesCovered} of ${CECM_META.countiesTotal} counties covered · last updated ${CECM_META.lastUpdated}`}
      </p>
      {!isCecms && (category === "All" || category === "MPs") && (
        <DataGap note={`${mps} current constituency MPs are sourced from the Parliament of Kenya 13th Parliament roster captured 12 August 2026. The roster shows 289 occupied seats and one vacancy (Isiolo South); the 2022 IEBC archive remains historical, not a current officeholder roster.`} />
      )}
      {!isCecms && (category === "All" || category === "Senators") && (
        <DataGap note="All 47 elected county senators and 20 nominated senators are linked to individual Parliament of Kenya member profiles captured 1 January 2027. Exact effective dates are shown only where separate Gazette or Hansard evidence supports them; otherwise dates remain not recorded. The 2022 IEBC declarations remain historical election records." />
      )}
      {isCecms && CECM_COVERAGE_GAPS.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs font-medium">
            No retrieved official listing — {CECM_COVERAGE_GAPS.length} of {CECM_META.countiesTotal} counties
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {CECM_COVERAGE_GAPS.join(", ")} — these counties have no sourced official CECM roster yet (official
            county listings or Kenya Gazette notices only), so no records are shown rather than placeholders.
          </p>
        </div>
      )}
      {filtered.length === 0 ? (
        isCecms ? (
          <Empty
            title="No sourced CECMs match the current filters"
            body="County rosters are published only where an official listing was retrieved — missing counties show no records rather than invented ones. Clear the county filter or try another county."
          />
        ) : category === "MCAs" ? (
          <div className="space-y-3">
            <DataGap note="County Assembly members (MCAs) are not held in this dataset. Verified source (IEBC gazette / assembly service records) required before publication — no records are invented." />
            <Empty title="No MCA records yet" body="Pick another category above, or help source the county assembly rosters." />
          </div>
        ) : (
          <Empty title="No representatives match the current filters" body="Try a different category, level, coalition or county." />
        )
      ) : isCecms ? (
        <CecmRows rows={cecmSlice} mode={mode} />
      ) : mode === "list" ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {personSlice.map((p) => (
            <button
              key={p.id}
              onClick={() => navigate("rep", { id: p.id })}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
            >
              <Avatar name={p.name} src={p.image ?? repImage(p.id)} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.name}</p>
                <p className="truncate text-xs text-muted-foreground">{p.title}</p>
                {p.identityReviewStatus === "unresolved" && <p className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-400">Identity review pending</p>}
                {p.effectiveDate && <p className="mt-0.5 text-[10px] text-muted-foreground">Effective from {p.effectiveDate}</p>}
              </div>
              <span className="hidden truncate text-xs text-muted-foreground sm:block">{p.jurisdiction}</span>
              <CoalitionBadge coalition={p.coalition} />
            </button>
          ))}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {personSlice.map((p) => (
            <button
              key={p.id}
              onClick={() => navigate("rep", { id: p.id })}
              className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left hover:shadow-md"
            >
              <Avatar name={p.name} src={p.image ?? repImage(p.id)} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.name}</p>
                <p className="truncate text-xs text-muted-foreground">{p.title}</p>
                {p.identityReviewStatus === "unresolved" && <p className="mt-0.5 text-[10px] text-amber-700 dark:text-amber-400">Identity review pending</p>}
                <div className="mt-1">
                  <CoalitionBadge coalition={p.coalition} />
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      {filtered.length > 0 && (
        <div className="flex justify-center gap-2">
          <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-full border border-border px-3 py-1 text-sm disabled:opacity-40">
            Prev
          </button>
          <button disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-full border border-border px-3 py-1 text-sm disabled:opacity-40">
            Next
          </button>
        </div>
      )}
    </div>
  );
}
