import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, CalendarDays, ExternalLink, RefreshCw, TrendingUp } from "lucide-react";
import { NATIONAL_FINANCE } from "../data/finance";
import { PUBLIC_DEBT_META } from "../data/public-debt";
import {
  api,
  type CbkCategoryFeed,
  type CbkFeedResponse,
  type CbkExchangeRatesResponse,
  type GovDashActivityResponse,
} from "../lib/api";
import { formatKesBillions, formatKesMillions } from "../lib/format";
import { latestNationalDebtStocks } from "../lib/public-debt";
import { useRouter } from "../lib/router";
import { Badge, Card, SectionTitle, StatCard } from "./ui";
import { DebtSourceSeriesPanel } from "./DebtSourceSeries";

const PRIMARY_CBK_SLUGS = ["banking-sector", "monetary-policy", "events"] as const;

function messageFor(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Small shared loader keeps each source's loading/error state independent. */
function usePublicFeed<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  const retry = useCallback(() => {
    setLoading(true);
    setError("");
    setReload((value) => value + 1);
  }, []);

  useEffect(() => {
    let active = true;
    load()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError("");
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(messageFor(reason, "The public feed could not be loaded."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load, reload]);

  return { data, loading, error, retry };
}

function formatPublished(value: string | null): string {
  if (!value) return "Date not supplied";
  // CBK's date_gmt has no zone suffix; it is GMT, so make that explicit.
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value) ? `${value}Z` : value;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/20 p-4 text-sm text-muted-foreground" role="status">
      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
      {label}
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-100" role="alert">
      <p className="font-medium">This public feed is unavailable right now.</p>
      <p className="mt-1 text-xs opacity-80">{message}</p>
      <button type="button" onClick={onRetry} className="mt-3 rounded-full border border-current px-3 py-1 text-xs font-medium">
        Try again
      </button>
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">{children}</p>;
}

function RefreshButton({ loading, onClick, label }: { loading: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      aria-label={label}
      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium transition hover:bg-muted disabled:opacity-50"
    >
      <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
      Refresh
    </button>
  );
}

function CbkCategoryPanel({ category, onRetry, compact = false }: { category: CbkCategoryFeed; onRetry: () => void; compact?: boolean }) {
  if (category.status === "error") {
    return <ErrorState message={category.error ?? "CBK did not return this category."} onRetry={onRetry} />;
  }
  if (category.status === "empty" || category.items.length === 0) {
    return <EmptyState>No CBK updates are currently published in {category.name}.</EmptyState>;
  }
  const items = compact ? category.items.slice(0, 2) : category.items;
  return (
    <div className="space-y-3">
      {items.map((item) => (
        <article key={item.id} className="rounded-xl border border-border p-3.5 transition hover:bg-muted/30">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <a href={item.url} target="_blank" rel="noreferrer" className="font-medium leading-snug text-foreground underline decoration-transparent underline-offset-4 hover:text-ke-green hover:decoration-current">
                {item.title}
              </a>
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                {formatPublished(item.publishedAt)}
              </p>
            </div>
            <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.title} on CBK`} className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          {!compact && item.excerpt && <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground">{item.excerpt}</p>}
        </article>
      ))}
    </div>
  );
}

function CbkFeedCard() {
  const load = useCallback(() => api.cbkFeed(), []);
  const feed = usePublicFeed<CbkFeedResponse>(load);
  const [selectedSlug, setSelectedSlug] = useState<string>(PRIMARY_CBK_SLUGS[0]);
  const categories = feed.data?.categories ?? [];
  const primary = categories.filter((category) => PRIMARY_CBK_SLUGS.includes(category.slug as (typeof PRIMARY_CBK_SLUGS)[number]));
  const selected = categories.find((category) => category.slug === selectedSlug) ?? primary[0];
  const more = categories.filter((category) => !PRIMARY_CBK_SLUGS.includes(category.slug as (typeof PRIMARY_CBK_SLUGS)[number]));

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <SectionTitle kicker="Central Bank of Kenya · live public feed" title="CBK updates" />
        <RefreshButton loading={feed.loading} onClick={feed.retry} label="Refresh CBK updates" />
      </div>
      <p className="-mt-2 mb-4 text-xs leading-relaxed text-muted-foreground">
        Banking Sector, Monetary Policy and Events, plus the other public CBK national financial topics.
      </p>

      {feed.loading && !feed.data ? (
        <LoadingState label="Loading CBK Banking Sector, Monetary Policy, Events and more…" />
      ) : feed.error && !feed.data ? (
        <ErrorState message={feed.error} onRetry={feed.retry} />
      ) : (
        <>
          {feed.loading && feed.data && <p className="mb-3 text-xs text-muted-foreground" role="status">Refreshing CBK updates…</p>}
          {feed.error && <p className="mb-3 text-xs text-rose-700 dark:text-rose-300" role="alert">Refresh failed: {feed.error}</p>}
          {primary.length > 0 && (
            <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="CBK update categories">
              {primary.map((category) => (
                <button
                  key={category.slug}
                  type="button"
                  role="tab"
                  aria-selected={selected?.slug === category.slug}
                  onClick={() => setSelectedSlug(category.slug)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${selected?.slug === category.slug ? "border-ke-green bg-ke-green text-white" : "border-border text-muted-foreground hover:bg-muted"}`}
                >
                  {category.name}
                  <span className="ml-1.5 opacity-75">{category.items.length}</span>
                </button>
              ))}
            </div>
          )}
          {selected ? <CbkCategoryPanel category={selected} onRetry={feed.retry} /> : <EmptyState>No CBK category data is available.</EmptyState>}

          {more.length > 0 && (
            <details className="mt-5 rounded-xl border border-border bg-muted/10 p-3">
              <summary className="cursor-pointer text-sm font-medium">
                More CBK national financial topics <span className="font-normal text-muted-foreground">({more.length})</span>
              </summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {more.map((category) => (
                  <div key={category.slug} className="rounded-lg border border-border bg-card p-3">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">{category.name}</h3>
                      <Badge className="border-border bg-transparent text-muted-foreground">{category.items.length}</Badge>
                    </div>
                    <CbkCategoryPanel category={category} onRetry={feed.retry} compact />
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>{feed.data ? `Source snapshot ${formatPublished(feed.data.fetchedAt)}` : "Official CBK source"}</span>
        <a href="https://www.centralbank.go.ke/news/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ke-green underline">
          CBK news <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
    </Card>
  );
}

function GovDashActivityCard() {
  const load = useCallback(() => api.govDashActivity(), []);
  const activity = usePublicFeed<GovDashActivityResponse>(load);
  const dashboardMode = activity.data?.mode === "dashboard";
  const activityDescription = dashboardMode
    ? "Quick links to recent public Kenya GovDash dashboard feed updates. No private user or admin activity is exposed."
    : activity.data
      ? "The deployed dashboard feed is unavailable, so these are clearly labelled public project commits from Kenya GovDash."
      : "Quick links to recent public Kenya GovDash dashboard and project activity.";
  const activitySource = dashboardMode
    ? `Source: Kenya GovDash public live feeds${activity.data?.status ? ` · ${activity.data.status}` : ""}`
    : "Source: public GitHub commits · dashboard fallback";

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <SectionTitle kicker="Kenya GovDash · public dashboard activity" title="Recent dashboard activity" />
        <RefreshButton loading={activity.loading} onClick={activity.retry} label="Refresh Kenya GovDash activity" />
      </div>
      <p className="-mt-2 mb-4 text-xs leading-relaxed text-muted-foreground">{activityDescription}</p>

      {activity.loading && !activity.data ? (
        <LoadingState label="Loading recent Kenya GovDash activity…" />
      ) : activity.error && !activity.data ? (
        <ErrorState message={activity.error} onRetry={activity.retry} />
      ) : activity.data && activity.data.items.length === 0 ? (
        <EmptyState>No public Kenya GovDash activity has been published yet.</EmptyState>
      ) : (
        <div className="space-y-3">
          {activity.loading && activity.data && <p className="text-xs text-muted-foreground" role="status">Refreshing Kenya GovDash activity…</p>}
          {activity.error && <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">Refresh failed: {activity.error}</p>}
          {activity.data?.items.map((item) => (
            <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="group flex items-start justify-between gap-3 rounded-xl border border-border p-3.5 transition hover:bg-muted/40">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ke-green">{item.kind === "dashboard-feed" ? "Dashboard update" : "Public commit"}</p>
                <p className="mt-1 text-sm font-medium leading-snug group-hover:text-ke-green">{item.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatPublished(item.publishedAt)}</p>
              </div>
              <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-ke-green" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>{activitySource}</span>
        <a href={activity.data?.source ?? "https://github.com/Devcode940/Kenya-GovDash"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ke-green underline">
          Kenya GovDash <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
    </Card>
  );
}

function NationalFinanceCard() {
  const { navigate } = useRouter();
  // The FY2024/25 row in this legacy dataset explicitly describes county
  // governments. Use the national FY2023/24 row for national headlines.
  const national = NATIONAL_FINANCE.find((row) => row.fiscalYear === "2023/24");
  const debt = latestNationalDebtStocks();

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle
        kicker="National financial data · sourced snapshots"
        title="National budget & public debt"
        action={
          <button type="button" onClick={() => navigate("finance")} className="text-xs font-medium text-ke-green underline">
            Open Finance & Audit
          </button>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="National budget FY2023/24" value={national ? formatKesMillions(national.approvedBudget) : "N/A"} hint={national ? `${national.overallAbsorption}% absorption · ${national.auditOpinion}` : "No national row"} tone="green" />
        <StatCard label="National expenditure" value={national ? formatKesMillions(national.actualExpenditure) : "N/A"} hint={national ? `FY ${national.fiscalYear} · National Treasury / OAG` : "Not published"} />
        <StatCard label="Pending bills" value={national ? formatKesMillions(national.pendingBills) : "N/A"} hint={national ? `FY ${national.fiscalYear} · published record` : "Not published"} tone="gold" />
        <StatCard label="Total public debt" value={debt.total ? formatKesBillions(debt.total.amountB) : "N/A"} hint={debt.asOf ? `Stock as at ${debt.asOf} · Treasury / PDMO` : "No complete national stock"} tone="red" />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>{national?.source ?? "National finance record unavailable"}{debt.asOf ? ` · Public debt report ${PUBLIC_DEBT_META.reportDate}` : ""}</span>
        <a href={PUBLIC_DEBT_META.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ke-green underline">
          Official debt bulletin <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Amounts retain their published units. County-only FY2024/25 figures are not presented as national headlines.</p>
    </Card>
  );
}

function ExchangeRatesCard() {
  const load = useCallback(() => api.cbkExchangeRates(), []);
  const exchange = usePublicFeed<CbkExchangeRatesResponse>(load);

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <SectionTitle kicker="Central Bank of Kenya · daily market data" title="KES exchange rates" />
        <RefreshButton loading={exchange.loading} onClick={exchange.retry} label="Refresh CBK exchange rates" />
      </div>
      <p className="-mt-2 mb-4 text-xs leading-relaxed text-muted-foreground">
        Rates are reproduced from CBK’s daily table. CBK explains that it does not set the exchange rate; it is market determined.
      </p>
      {exchange.loading && !exchange.data ? (
        <LoadingState label="Loading the official CBK daily exchange-rate table…" />
      ) : exchange.error && !exchange.data ? (
        <ErrorState message={exchange.error} onRetry={exchange.retry} />
      ) : exchange.data && exchange.data.rates.length === 0 ? (
        <EmptyState>No daily exchange rates were found in the current CBK table.</EmptyState>
      ) : (
        <>
          {exchange.loading && exchange.data && <p className="mb-3 text-xs text-muted-foreground" role="status">Refreshing CBK exchange rates…</p>}
          {exchange.error && <p className="mb-3 text-xs text-rose-700 dark:text-rose-300" role="alert">Refresh failed: {exchange.error}</p>}
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 font-medium">Currency</th><th className="px-3 py-2 text-right font-medium">KES rate</th></tr>
              </thead>
              <tbody>
                {exchange.data?.rates.map((rate) => (
                  <tr key={`${rate.date}-${rate.code}`} className="border-t border-border">
                    <td className="px-3 py-2 text-xs text-muted-foreground">{rate.date}</td>
                    <td className="px-3 py-2"><span className="font-medium">{rate.currency}</span> <span className="text-xs text-muted-foreground">({rate.code})</span></td>
                    <td className="px-3 py-2 text-right font-semibold">{rate.rate.toLocaleString("en-KE", { maximumFractionDigits: 4 })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>Official CBK daily table · values not estimated</span>
        <a href={exchange.data?.sourceUrl ?? "https://www.centralbank.go.ke/exchange-rates/"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-ke-green underline">
          CBK exchange rates <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>
    </Card>
  );
}

/** National Home insertion point for live official updates and financial context. */
export function NationalUpdates() {
  return (
    <section className="space-y-5" aria-label="National financial updates">
      <SectionTitle kicker="National pulse · official sources" title="CBK, GovDash & financial data" action={<TrendingUp className="h-5 w-5 text-ke-green" aria-hidden="true" />} />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <CbkFeedCard />
        <GovDashActivityCard />
      </div>
      <NationalFinanceCard />
      <DebtSourceSeriesPanel compact />
      <ExchangeRatesCard />
    </section>
  );
}
