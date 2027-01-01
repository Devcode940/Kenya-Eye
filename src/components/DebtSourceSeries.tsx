import { useState } from "react";
import { ArrowUpRight, FileWarning } from "lucide-react";
import { DEBT_RECONCILIATIONS, DEBT_SOURCE_META, DEBT_SOURCE_RECORDS } from "../data/debt-source-series";
import { useRouter } from "../lib/router";
import type { DebtReconciliationRecord, DebtSourceRecord, DebtSourceSide } from "../lib/types";
import { Badge, Card, SectionTitle } from "./ui";

function number(value: number, places = 2): string {
  return value.toLocaleString("en-KE", { maximumFractionDigits: places });
}

function amountText(amount: number | null, unit: string, sharePct: number | null = null): string {
  if (amount === null) return sharePct !== null ? `${number(sharePct)}%` : "N/A";
  if (unit === "Ksh millions") return `KSh ${number(amount)}M`;
  if (unit === "Ksh billions") return `KSh ${number(amount)}B`;
  if (unit === "USD billions") return `USD ${number(amount)}B`;
  if (unit === "USD millions") return `USD ${number(amount)}M`;
  return `${number(amount)}%`;
}

function recordAmount(record: DebtSourceRecord | undefined): string {
  return record ? amountText(record.amount, record.unit, record.sharePct) : "N/A";
}

function sideAmount(side: DebtSourceSide | null): string {
  return side ? amountText(side.amount, side.unit, null) : "Not published";
}

function differenceText(row: DebtReconciliationRecord): string {
  if (row.differenceKshBillions === null) return "N/A";
  const value = row.differenceKshBillions;
  return `${value > 0 ? "+" : ""}${number(value, 6)} KSh B`;
}

function statusClass(status: DebtReconciliationRecord["status"]): string {
  if (status === "material difference") return "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100";
  if (status === "match") return "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100";
  return "border-border bg-muted/30 text-muted-foreground";
}

function SourceLink({ side }: { side: DebtSourceSide | null }) {
  if (!side) return <span className="text-xs text-muted-foreground">No counterpart in the registered extracts</span>;
  return (
    <a href={side.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
      {side.source} · {side.sourceReportDate}
    </a>
  );
}

function Provisional({ active }: { active: boolean }) {
  return active ? <Badge className="border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">PROVISIONAL</Badge> : null;
}

function StockSourceCard({ title, records }: { title: string; records: DebtSourceRecord[] }) {
  const first = records[0];
  const groups = [
    ["total", "Total public debt"],
    ["domestic", "Domestic debt"],
    ["external", "External debt"],
  ] as const;
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold">{title}</p>
        {first && <Provisional active={records.some((record) => record.provisional)} />}
      </div>
      <div className="mt-3 space-y-2">
        {groups.map(([group, label]) => {
          const record = records.find((row) => row.group === group && row.kind === "stock");
          return (
            <div key={group} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-muted-foreground">{label}</span>
              <span className="font-semibold">{recordAmount(record)}</span>
            </div>
          );
        })}
      </div>
      {first && (
        <div className="mt-3 border-t border-border pt-2">
          <SourceLink side={{
            observationId: first.id,
            source: first.source,
            sourceUrl: first.sourceUrl,
            sourceReportDate: first.sourceReportDate,
            lastUpdated: first.lastUpdated,
            asOf: first.asOf,
            amount: first.amount,
            unit: first.unit,
            provisional: first.provisional,
            basis: first.basis,
          }} />
        </div>
      )}
    </Card>
  );
}

function ReconciliationSummary({ row }: { row: DebtReconciliationRecord | undefined }) {
  if (!row) return <p className="text-sm text-muted-foreground">Reconciliation data is unavailable.</p>;
  return (
    <div className="rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{row.topic}</p>
        <Badge className={statusClass(row.status)}>{row.status}</Badge>
      </div>
      <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
        <div><span className="text-muted-foreground">Left: </span><strong>{sideAmount(row.left)}</strong><Provisional active={row.left?.provisional ?? false} /></div>
        <div><span className="text-muted-foreground">Right: </span><strong>{sideAmount(row.right)}</strong><Provisional active={row.right?.provisional ?? false} /></div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Difference (right − left): <strong>{differenceText(row)}</strong></p>
    </div>
  );
}

function ReconciliationTable({ rows }: { rows: DebtReconciliationRecord[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[1050px] text-left text-xs">
        <thead className="bg-muted/40 uppercase tracking-wider text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Topic / basis</th>
            <th className="px-3 py-2 font-medium">Left (published)</th>
            <th className="px-3 py-2 font-medium">Right (published)</th>
            <th className="px-3 py-2 font-medium">Right − left</th>
            <th className="px-3 py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border align-top">
              <td className="max-w-[330px] px-3 py-3">
                <p className="font-medium text-foreground">{row.topic}</p>
                <p className="mt-1 leading-relaxed text-muted-foreground">{row.basisNote}</p>
              </td>
              <td className="px-3 py-3">
                <p className="font-semibold">{sideAmount(row.left)}</p>
                <div className="mt-1"><Provisional active={row.left?.provisional ?? false} /></div>
                <div className="mt-1"><SourceLink side={row.left} /></div>
              </td>
              <td className="px-3 py-3">
                <p className="font-semibold">{sideAmount(row.right)}</p>
                <div className="mt-1"><Provisional active={row.right?.provisional ?? false} /></div>
                <div className="mt-1"><SourceLink side={row.right} /></div>
              </td>
              <td className="px-3 py-3 font-semibold">{differenceText(row)}</td>
              <td className="px-3 py-3"><Badge className={statusClass(row.status)}>{row.status}</Badge></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function FiscalPanel() {
  const byId = (id: string) => DEBT_SOURCE_RECORDS.find((record) => record.id === id);
  const mei = (table: string, group: string, asOf = "2026-09-30") =>
    DEBT_SOURCE_RECORDS.find((record) => record.series === `cbk-mei-2026-09-table-${table}` && record.group === group && record.asOf === asOf);
  const treasuryExternal = byId("treasury-sep-fiscal-external-service-cumulative");
  const treasuryExternalMonth = byId("treasury-sep-fiscal-external-service-month");
  const treasuryFinancing = byId("treasury-sep-fiscal-domestic-net-financing");
  const treasuryFinancingTarget = byId("treasury-sep-fiscal-domestic-financing-target");
  const meiRevenue = mei("6.1", "total-revenue-including-grants");
  const meiExpenditure = mei("6.2", "total-expenditure");
  const meiFinancing = mei("6.3", "total");
  const meiForeign = mei("6.3", "foreign");
  const julyGrants = mei("6.1", "grants", "2026-07-31");
  return (
    <Card className="p-5">
      <SectionTitle kicker="Published flows · not stock changes" title="Fiscal and financing context" />
      <p className="mt-1 text-xs text-muted-foreground">Cumulative FY2026/27 figures start in July. Monthly and cumulative measures are labelled separately; no flow is inferred from a stock change.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Treasury external debt service" value={`${recordAmount(treasuryExternal)} cumulative`} hint={`September: ${recordAmount(treasuryExternalMonth)}`} />
        <Metric label="Treasury net domestic financing" value={recordAmount(treasuryFinancing)} hint={`FY target: ${recordAmount(treasuryFinancingTarget)}`} />
        <Metric label="MEI revenue / expenditure" value={`${recordAmount(meiRevenue)} / ${recordAmount(meiExpenditure)}`} hint="Cumulative to September; commitment basis for expenditure" />
        <Metric label="MEI deficit financing" value={recordAmount(meiFinancing)} hint={`Domestic ${recordAmount(mei("6.3", "domestic"))} · foreign ${recordAmount(meiForeign)}`} />
      </div>
      <div className="mt-4 flex gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-3 text-xs text-muted-foreground">
        <FileWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>July FY2026/27 grants are published as a dash and remain <strong>null / N/A</strong>, not zero. The September grants value is {recordAmount(mei("6.1", "grants"))}.</p>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">July grants observation: {julyGrants?.id ?? "not found"} · sources: National Treasury and CBK MEI.</p>
    </Card>
  );
}

function SourceRegister() {
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState("all");
  const seriesNames = [...new Set(DEBT_SOURCE_RECORDS.map((record) => record.series))].sort();
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = DEBT_SOURCE_RECORDS.filter((record) => {
    if (series !== "all" && record.series !== series) return false;
    if (!normalizedQuery) return true;
    return [record.id, record.label, record.series, record.source, record.basis, record.asOf, record.period]
      .filter((value): value is string => typeof value === "string")
      .some((value) => value.toLowerCase().includes(normalizedQuery));
  });

  return (
    <details className="rounded-xl border border-border">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
        Browse all {DEBT_SOURCE_RECORDS.length} source observations
      </summary>
      <div className="space-y-3 border-t border-border p-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-muted-foreground">
            <span className="sr-only">Search source observations</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search id, label, source or basis"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            <span className="sr-only">Filter by source series</span>
            <select
              value={series}
              onChange={(event) => setSeries(event.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              <option value="all">All source series</option>
              {seriesNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          {filtered.length} of {DEBT_SOURCE_RECORDS.length} observations · published units and basis are shown; no values are blended.
        </p>
        <div className="max-h-[32rem] overflow-auto rounded-xl border border-border">
          <table className="w-full min-w-[1000px] text-left text-xs">
            <thead className="bg-muted/40 uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Observation</th>
                <th className="px-3 py-2 font-medium">Series</th>
                <th className="px-3 py-2 font-medium">Date / period</th>
                <th className="px-3 py-2 font-medium">Published value</th>
                <th className="px-3 py-2 font-medium">Basis &amp; provenance</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((record) => (
                <tr key={record.id} className="border-t border-border align-top">
                  <td className="px-3 py-3">
                    <p className="font-medium text-foreground">{record.label}</p>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">{record.id}</p>
                    {record.provisional && <div className="mt-1"><Provisional active /></div>}
                  </td>
                  <td className="max-w-[220px] px-3 py-3 text-muted-foreground">{record.series}</td>
                  <td className="px-3 py-3">
                    <p>{record.asOf ?? "No daily observation date"}</p>
                    {record.period && <p className="mt-1 text-muted-foreground">{record.period}</p>}
                  </td>
                  <td className="px-3 py-3 font-semibold">
                    {recordAmount(record)}
                    {record.amount !== null && record.sharePct !== null && <span className="font-normal text-muted-foreground"> · {number(record.sharePct)}%</span>}
                  </td>
                  <td className="max-w-[360px] px-3 py-3">
                    <p className="leading-relaxed text-muted-foreground">{record.basis}</p>
                    <a href={record.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-muted-foreground underline underline-offset-2 hover:text-foreground">
                      {record.source} · {record.sourceReportDate}
                    </a>
                    <p className="mt-1 font-mono text-[10px] text-muted-foreground">{record.extract}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && <p className="p-4 text-sm text-muted-foreground">No observations match these filters.</p>}
        </div>
      </div>
    </details>
  );
}

/** Full source register for Finance/national debt, or a compact national-context
 * summary for the national public-debt and national-home surfaces. County views
 * keep their explicit no-allocation gap rather than presenting national debt as county exposure. */
export function DebtSourceSeriesPanel({ compact = false }: { compact?: boolean }) {
  const { navigate } = useRouter();
  const septemberTreasury = DEBT_SOURCE_RECORDS.filter((record) => record.series === "treasury-bulletin-2026-09" && record.asOf === "2026-09-30" && record.kind === "stock");
  const septemberCbk = DEBT_SOURCE_RECORDS.filter((record) => record.series === "cbk-weekly-2026-12-24-table-10" && record.asOf === "2026-09-30" && record.kind === "stock");
  const septemberMei = DEBT_SOURCE_RECORDS.filter((record) => record.series === "cbk-mei-2026-09-table-7.1" && record.asOf === "2026-09-30" && record.kind === "stock");
  const augustDifference = DEBT_RECONCILIATIONS.find((row) => row.id === "recon-treasury-cbk-2026-08-domestic");
  const septemberDifference = DEBT_RECONCILIATIONS.find((row) => row.id === "recon-treasury-cbk-2026-09-total");

  if (compact) {
    return (
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionTitle kicker="Source-specific national context" title="Debt figures are not blended" />
          <button type="button" onClick={() => navigate("finance")} className="inline-flex items-center gap-1 text-xs font-medium text-ke-green underline">
            Full register <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Treasury, PDMO and CBK values retain their own dates, units and provisional flags. National debt is not allocated to counties.
        </p>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <ReconciliationSummary row={augustDifference} />
          <ReconciliationSummary row={septemberDifference} />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{DEBT_SOURCE_META.recordCount} observations · {DEBT_SOURCE_META.reconciliationCount} explicit reconciliations · no averaging.</p>
      </Card>
    );
  }

  return (
    <section className="space-y-4" aria-label="Source-specific debt and fiscal register">
      <SectionTitle
        kicker="Treasury · PDMO · CBK · source-specific"
        title="Debt & fiscal source register"
        action={<span className="text-xs text-muted-foreground">generated {DEBT_SOURCE_META.lastUpdated}</span>}
      />
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-medium">September 2026 stock — published side by side</p>
            <p className="mt-1 text-xs text-muted-foreground">No canonical or averaged value is selected. CBK Table 10 marks September provisional.</p>
          </div>
          <Badge className="border-border bg-transparent text-muted-foreground">NATIONAL ONLY</Badge>
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <StockSourceCard title="Treasury September bulletin" records={septemberTreasury} />
          <StockSourceCard title="CBK Weekly Bulletin Table 10" records={septemberCbk} />
          <StockSourceCard title="CBK MEI Table 7.1" records={septemberMei} />
        </div>
      </Card>
      <FiscalPanel />
      <SourceRegister />
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Source-pair reconciliations</p>
            <p className="mt-1 text-xs text-muted-foreground">Difference is right minus left in KSh billions. The 0.1 KSh-billion rule only labels published rounding; it never changes a value.</p>
          </div>
          <Badge className="border-border bg-transparent text-muted-foreground">{DEBT_RECONCILIATIONS.length} CHECKS</Badge>
        </div>
        <div className="mt-4"><ReconciliationTable rows={DEBT_RECONCILIATIONS} /></div>
      </Card>
      <p className="text-xs text-muted-foreground">
        {DEBT_SOURCE_META.recordCount} observations · {DEBT_SOURCE_META.reconciliationCount} reconciliations · {DEBT_SOURCE_META.notes[0]}
      </p>
    </section>
  );
}
