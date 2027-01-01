import type { ReactNode } from "react";
import { ArrowUpRight, FileWarning } from "lucide-react";
import { PUBLIC_DEBT_META, PUBLIC_DEBT_RECORDS } from "../data/public-debt";
import { formatKesBillions } from "../lib/format";
import { guaranteedDebtSubtotal, latestNationalDebtStocks } from "../lib/public-debt";
import { useRouter } from "../lib/router";
import type { PublicDebtRecord } from "../lib/types";
import { Badge, Card, SectionTitle } from "./ui";
import { DebtSourceSeriesPanel } from "./DebtSourceSeries";

export type PublicDebtView = "county" | "national";

function DebtGap({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-dashed border-border bg-muted/20 p-4">
      <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div>
        <p className="text-sm font-semibold">Data gap: {title}</p>
        <div className="mt-1 text-sm text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}

function DebtCard({
  label,
  record,
  shareBasis = "total public debt",
}: {
  label: string;
  record: PublicDebtRecord | null;
  shareBasis?: string;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl text-ke-green">{record ? formatKesBillions(record.amountB) : "N/A"}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        {record?.sharePct != null ? `Published share of ${shareBasis}: ${record.sharePct}%` : "Published share: not stated"}
      </p>
    </div>
  );
}

function SourceNote({ record }: { record: PublicDebtRecord | null }) {
  if (!record) return <p className="text-xs text-muted-foreground">No published record in the bundled dataset.</p>;
  return (
    <p className="text-xs text-muted-foreground">
      Source:{" "}
      <a href={record.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-foreground underline">
        {record.source}
      </a>{" "}
      · published {record.sourceReportDate} · dataset updated {record.lastUpdated}.
    </p>
  );
}

function NationalStockContext({ countyContext = false }: { countyContext?: boolean }) {
  const latest = latestNationalDebtStocks();
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle
            kicker={countyContext ? "National context · not county exposure" : "National Treasury / PDMO · sourced stock"}
            title="Latest national public debt stock"
          />
          <p className="mt-1 text-xs text-muted-foreground">Stock as at {latest.asOf || "N/A"}</p>
        </div>
        <Badge className="border-border bg-transparent text-muted-foreground">NATIONAL</Badge>
      </div>
      {!latest.total && (
        <div className="mt-4">
          <DebtGap title="no complete national stock snapshot">
            The bundled dataset does not contain total, domestic, and external stock records for one published date.
          </DebtGap>
        </div>
      )}
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <DebtCard label="Total public debt" record={latest.total} />
        <DebtCard label="Domestic debt" record={latest.domestic} />
        <DebtCard label="External debt" record={latest.external} />
      </div>
      <div className="mt-4">
        <SourceNote record={latest.total} />
        <p className="mt-2 text-xs text-muted-foreground">
          National Treasury / PDMO bulletin figures. CBK year-end anchors are retained in the complete debt register. Guarantees are already
          included in external debt.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Confidence note: source-cited published values only — no estimates, county allocations, or derived shares. {PUBLIC_DEBT_META.notes[1]}
        </p>
      </div>
    </Card>
  );
}

function OpenDebtRegister() {
  const { navigate } = useRouter();
  return (
    <button
      type="button"
      onClick={() => navigate("oversight", { section: "public-debt" })}
      className="inline-flex items-center gap-1 text-sm font-medium text-ke-green underline"
    >
      Open the complete sourced debt register <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

/**
 * Source-cited Public Debt section for County and National views. The current
 * generated dataset is national-level and has no county identifier or flow
 * period. Those gaps stay explicit; national debt is never allocated to a county.
 */
export function PublicDebtSection({ view }: { view: PublicDebtView }) {
  if (view === "county") {
    return (
      <section aria-label="County public debt" className="space-y-4">
        <SectionTitle kicker="Public debt · County view" title="County exposure and borrowing" />
        <DebtGap title="county debt exposure is not available in the bundled source dataset">
          <p>
            No public-debt record carries a county identifier. The current National Treasury and Central Bank of Kenya series is national-level.
            We do not allocate national debt across counties or derive county borrowing from changes in stock.
          </p>
          <p className="mt-2">Next published input: a county-linked debt or guaranteed-loan record with amount, reporting date, and official source.</p>
        </DebtGap>
        <DebtGap title="county new borrowing and repayments">
          <p>No sourced borrowing-flow records are available. Future flow records must state their period and gross or net semantics.</p>
        </DebtGap>
        <NationalStockContext countyContext />
        <div>
          <OpenDebtRegister />
          <p className="mt-1 text-xs text-muted-foreground">
            {PUBLIC_DEBT_RECORDS.length} records · {PUBLIC_DEBT_META.unit} · updated {PUBLIC_DEBT_META.lastUpdated}.
          </p>
        </div>
      </section>
    );
  }

  const latest = latestNationalDebtStocks();
  const guarantee = guaranteedDebtSubtotal(latest.asOf);
  return (
    <section aria-label="National public debt" className="space-y-4">
      <SectionTitle kicker="Public debt · National view" title="National debt stock and guarantees" />
      <NationalStockContext />
      <DebtSourceSeriesPanel compact />

      <Card className="p-5">
        <SectionTitle kicker="Contingent liabilities" title="Government guaranteed debt" />
        {guarantee ? (
          <>
            <div className="mt-4 max-w-sm">
              <DebtCard label={guarantee.label ?? "Guaranteed debt"} record={guarantee} shareBasis="external debt" />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Published guarantee subtotal as at {guarantee.asOf}. This is part of external debt, not an additional amount to add to total public
              debt. Named creditor rows are not summed here because their subtotal is already published.
            </p>
            <div className="mt-3">
              <SourceNote record={guarantee} />
            </div>
          </>
        ) : (
          <div className="mt-4">
            <DebtGap title="no guarantee subtotal for this stock date">
              The bundled dataset does not contain a matching guarantee row.
            </DebtGap>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <DebtGap title="county allocation and exposure">
          <p>
            The dataset has no county identifier. County exposure is <strong>not available</strong>; national debt is not allocated to counties.
          </p>
        </DebtGap>
        <DebtGap title="new borrowing and repayments by period">
          <p>
            Borrowing flows are <strong>not available</strong>. They will not be inferred from stock changes; each sourced flow must state a
            reporting period and whether it is gross or net.
          </p>
        </DebtGap>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Complete sourced debt register</p>
            <p className="mt-1 text-xs text-muted-foreground">
              All {PUBLIC_DEBT_RECORDS.length} stock, creditor, guarantee, holder and instrument records · {PUBLIC_DEBT_META.unit} · updated{" "}
              {PUBLIC_DEBT_META.lastUpdated}.
            </p>
          </div>
          <OpenDebtRegister />
        </div>
      </Card>
    </section>
  );
}
