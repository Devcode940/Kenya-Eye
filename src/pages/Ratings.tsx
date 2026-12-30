import { useState } from "react";
import { MessageSquareText } from "lucide-react";
import { COUNTIES } from "../data/counties";
import { RatingsSection, ReviewForm } from "../components/Ratings";
import { Card } from "../components/ui";
import { useRouter } from "../lib/router";

type ScopeFilter = "all" | "national" | "county";

export function RatingsPage() {
  const { route, navigate } = useRouter();
  const queryScope = route.query.scope;
  const initialScope: ScopeFilter = queryScope === "national" || queryScope === "county" ? queryScope : "all";
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>(initialScope);
  const [countyFilter, setCountyFilter] = useState(route.query.county ?? "all");
  const formScope: "national" | "county" = queryScope === "county" ? "county" : "national";
  const formCounty = countyFilter !== "all" ? countyFilter : route.query.county ?? "Nairobi City";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Citizen Tools · structured UGC</p>
          <h1 className="mt-1 flex items-center gap-2 font-display text-3xl sm:text-4xl">
            <MessageSquareText className="h-7 w-7 text-ke-green dark:text-primary" aria-hidden="true" />
            Ratings & Reviews
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Written reviews with optional 1–5 scores for service quality, transparency, responsiveness, and value for money. Reviews are
            moderated before publication and are kept separate from free-form Citizen Voice proofs and complaints.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate("voice")}
          className="rounded-full border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted"
        >
          Open Citizen Voice
        </button>
      </div>

      <ReviewForm scope={formScope} county={formCounty} allowScopeToggle />

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            Review scope
            <select
              value={scopeFilter}
              onChange={(event) => setScopeFilter(event.target.value as ScopeFilter)}
              className="h-10 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
            >
              <option value="all">All scopes</option>
              <option value="national">National</option>
              <option value="county">County</option>
            </select>
          </label>
          {scopeFilter !== "national" && (
            <label className="grid gap-1 text-xs font-medium text-muted-foreground">
              County
              <select
                value={countyFilter}
                onChange={(event) => setCountyFilter(event.target.value)}
                className="h-10 min-w-48 rounded-xl border border-border bg-card px-3 text-sm text-foreground"
              >
                <option value="all">All counties</option>
                {COUNTIES.map((county) => (
                  <option key={county.code} value={county.name}>{county.name}</option>
                ))}
              </select>
            </label>
          )}
          <p className="pb-2 text-xs text-muted-foreground">Public aggregates and recent reviews update after admin publication.</p>
        </div>
      </Card>

      <RatingsSection
        scope={scopeFilter}
        county={countyFilter === "all" ? undefined : countyFilter}
        title="Published reviews"
        limit={20}
        showOpenLink={false}
      />
    </div>
  );
}
