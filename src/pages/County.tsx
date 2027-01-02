import { Mail, Phone, Globe, ArrowLeft, MapPin, AtSign, Bot } from "lucide-react";
import { COUNTIES, getCounty, flattenCounty, getPerson, getCountyCecms } from "../data/counties";
import { getCountyFinance, getCountyTimeSeries } from "../data/finance";
import { formatKesMillions, formatPct, formatPopulation, formatTermRange } from "../lib/format";
import { useLanguage } from "../lib/i18n";
import { useRouter } from "../lib/router";
import { AuditBadge, Avatar, Badge, Card, CoalitionBadge, DataGap, OfficeholderBadge, PersonRow, ScoreRing, SectionTitle, StatCard } from "../components/ui";
import { useAssistant } from "../components/Assistant";
import { CitizenSection, RatingsSection } from "../components/Contribution";
import { CountyTree } from "../components/CountyTree";
import { repImage } from "../data/rep-images";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useEffect, useState, type ReactNode } from "react";
import { DOMAIN_LABELS, getDomain, domainMeta, type DomainKey } from "../data/domains";
import { BUDGET_ABSORPTION, BUDGET_ABSORPTION_META } from "../data/absorption";
import { AUDIT_OPINIONS_RECORDS, AUDIT_OPINIONS_META } from "../data/audit-opinions";
import { AUDIT_FINDINGS, AUDIT_FINDINGS_META, type AuditFindingRecord } from "../data/audit-findings";
import { PENDING_BILLS_RECORDS, PENDING_BILLS_META } from "../data/pending-bills";
import { PUBLIC_DEBT_META, PUBLIC_DEBT_RECORDS } from "../data/public-debt";
import { CECM_COVERAGE_GAPS, CECM_META } from "../data/cecm";
import { TENDER_ANOMALIES, TENDER_ANOMALIES_META, TENDER_ANOMALY_STATUS_LABELS, TENDER_ANOMALY_TYPE_LABELS } from "../data/tender-anomalies";

function DomainPanel({ countyName, domainKey }: { countyName: string; domainKey: DomainKey }) {
  const data = getDomain<Record<string, unknown>>(domainKey, countyName);
  const meta = domainMeta(domainKey);
  const entries = data
    ? Object.entries(data).filter(([key]) => !["countyCode", "dataAvailable", "partialFields", "_meta"].includes(key))
    : [];
  const publishedCount = entries.filter(([, value]) => value !== null && value !== undefined).length;
  const missingCount = entries.length - publishedCount;
  const status = data?.dataAvailable === false
    ? "pending ingest"
    : publishedCount === 0
      ? "not published"
      : missingCount > 0 || (Array.isArray(data?.partialFields) && data.partialFields.length > 0)
        ? "partially published"
        : "published";
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">{DOMAIN_LABELS[domainKey]}</p>
        <Badge className={status === "published" ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-amber-300 bg-amber-50 text-amber-800"}>{status}</Badge>
      </div>
      {entries.length > 0 ? (
        <>
          <dl className="mt-2 space-y-1 text-xs">
            {entries.slice(0, 6).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-right font-medium">{v === null || v === undefined ? "Not published" : v === false ? "No" : typeof v === "object" ? (v as { name?: string }).name ?? JSON.stringify(v) : String(v)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[10px] text-muted-foreground">{publishedCount} of {entries.length} fields published; {missingCount} unavailable.</p>
        </>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">No published fields in this extract — N/A, not estimated.</p>
      )}
      <p className="mt-2 text-[10px] text-muted-foreground">{meta.source}</p>
    </Card>
  );
}

function AuditFindingBlock({ finding }: { finding: AuditFindingRecord }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">
          {finding.fiscalYear ? `FY ${finding.fiscalYear}` : "Fiscal year not stated in the source"}
        </p>
        <a href={finding.sourceUrl} target="_blank" rel="noreferrer" className="text-xs text-ke-green underline">
          {finding.source}
        </a>
      </div>
      <p className="mt-2 text-sm leading-relaxed">{finding.summary}</p>
      <ul className="mt-2 space-y-1">
        {finding.keyIssues.map((q, i) => (
          <li key={`${finding.id}-${i}`} className="text-xs text-muted-foreground">
            &ldquo;{q}&rdquo;
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[10px] text-muted-foreground">
        Evidence: {finding.sourceTier}/{finding.evidenceMode} · original publisher {finding.originalPublisher} · retrieved via {finding.retrievalMethod} · document {finding.documentVersion} · report date {finding.sourceReportDate} · retrieved {finding.retrievedAt ?? "not recorded"} · dataset updated {finding.lastUpdated}
      </p>
    </div>
  );
}

/**
 * Prominent Auditor-General summary for the selected county: opinion type
 * (joined from the audit-opinions dataset, labelled with its own FY) plus the
 * summarized audit findings with linked source, reporting year and explicit evidence-tier
 * attribution and the national/report-level summaries as context. Missing
 * pieces render explicit gaps — nothing is invented or generalised.
 */
function CountyAuditSummary({ countyName }: { countyName: string }) {
  const opinionRec = AUDIT_OPINIONS_RECORDS.filter((r) => r.level === "county" && r.entity === countyName)
    .slice()
    .sort((a, b) => b.fiscalYear.localeCompare(a.fiscalYear))[0];
  const findings = AUDIT_FINDINGS.filter((r) => r.level === "county" && r.entity === countyName)
    .slice()
    .sort((a, b) => (b.fiscalYear ?? "0").localeCompare(a.fiscalYear ?? "0") || a.id.localeCompare(b.id));
  const national = AUDIT_FINDINGS.filter((r) => r.level === "national");

  return (
    <section>
      <SectionTitle
        kicker="Auditor-General"
        title={`Audit summary — ${countyName}`}
        action={<span className="text-xs text-muted-foreground">findings dataset updated {AUDIT_FINDINGS_META.lastUpdated}</span>}
      />
      <Card className="space-y-3 p-5">
        <div className="rounded-xl border border-border bg-card p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Audit opinion</p>
          {opinionRec ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {opinionRec.opinion ? (
                  <AuditBadge opinion={opinionRec.opinion} />
                ) : (
                  <span className="text-sm text-muted-foreground">N/A</span>
                )}
                <span className="text-xs text-muted-foreground">FY {opinionRec.fiscalYear}</span>
              </div>
              <a href={opinionRec.sourceUrl} target="_blank" rel="noreferrer" className="text-[11px] text-ke-green underline">
                {opinionRec.source} · report date {opinionRec.sourceReportDate ?? "not recorded"} · dataset updated {opinionRec.lastUpdated}
              </a>
            </div>
          ) : (
            <div className="mt-1">
              <DataGap note={`No published audit opinion record for ${countyName} — N/A, not estimated.`} />
            </div>
          )}
        </div>

        {findings.length === 0 ? (
          <DataGap
            note={`No sourced Auditor-General findings are currently available for ${countyName} — N/A, not estimated. Findings appear only where a sourced record exists; each record is labelled as direct or relayed evidence and is not automatically an official verbatim extract. Repeated issue phrases are shared themes, not independent county-specific confirmation.`}
          />
        ) : (
          findings.map((f) => <AuditFindingBlock key={f.id} finding={f} />)
        )}

        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            National &amp; report-level summaries (context)
          </p>
          <div className="space-y-3">
            {national.map((f) => (
              <AuditFindingBlock key={f.id} finding={f} />
            ))}
          </div>
        </div>
      </Card>
    </section>
  );
}

/** One row of a dataset-backed county list: label, value, full provenance note. */
function RecordRow({ label, value, note, href }: { label: string; value: ReactNode; note: string; href?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className="font-medium text-ke-green underline">
            {label}
          </a>
        ) : (
          <span className="font-medium">{label}</span>
        )}
        <span className="shrink-0">{value}</span>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">{note}</p>
    </div>
  );
}

/** Entity forms used by the tender-anomaly dataset for county-level entities. */
function tenderLinkedToCounty(entity: string, countyName: string): boolean {
  return entity === countyName || entity === `${countyName} County` || entity === `County Government of ${countyName}`;
}

/**
 * County oversight: every dataset record that belongs to this county, grouped
 * by dataset (budget absorption, audit opinions, pending bills, tender
 * anomalies). Each row keeps source, source URL, reporting date and the
 * dataset's last-updated stamp; missing datasets render an explicit gap —
 * never an estimated value.
 */
function CountyOversight({ countyName }: { countyName: string }) {
  const absorption = BUDGET_ABSORPTION.filter((r) => r.level === "county" && r.entity === countyName)
    .slice()
    .sort((a, b) => b.fiscalYear.localeCompare(a.fiscalYear) || b.sourceReportDate.localeCompare(a.sourceReportDate));
  const audits = AUDIT_OPINIONS_RECORDS.filter((r) => r.level === "county" && r.entity === countyName)
    .slice()
    .sort((a, b) => b.fiscalYear.localeCompare(a.fiscalYear));
  const pending = PENDING_BILLS_RECORDS.filter((r) => r.level === "county" && r.entity === countyName)
    .slice()
    .sort((a, b) => b.asOf.localeCompare(a.asOf));
  const tenders = TENDER_ANOMALIES.filter((r) => tenderLinkedToCounty(r.entity, countyName))
    .slice()
    .sort((a, b) => b.reportingDate.localeCompare(a.reportingDate));

  return (
    <section>
      <SectionTitle
        kicker="County datasets"
        title={`${countyName} oversight records`}
        action={<span className="text-xs text-muted-foreground">sourced records only — gaps shown, never estimated</span>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle kicker="Controller of Budget" title="Budget absorption" />
            <span className="text-[10px] text-muted-foreground">dataset updated {BUDGET_ABSORPTION_META.lastUpdated}</span>
          </div>
          {absorption.length === 0 ? (
            <DataGap note={`No published CoB BIRR absorption records for ${countyName} in the current extract — N/A, not estimated.`} />
          ) : (
            <div className="space-y-2">
              {absorption.map((r) => (
                <RecordRow
                  key={r.id}
                  label={`FY ${r.fiscalYear} · ${r.reportingPeriod}`}
                  value={`${formatPct(r.overallAbsorption)}${r.developmentAbsorption != null ? ` · dev ${formatPct(r.developmentAbsorption)}` : ""}`}
                  note={`${r.source} · ${formatKesMillions(r.approvedBudget)} approved → ${formatKesMillions(r.actualExpenditure)} actual · report date ${r.sourceReportDate ?? "not recorded"} · dataset updated ${r.lastUpdated}`}
                  href={r.sourceUrl}
                />
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle kicker="Auditor-General" title="Audit opinions" />
            <span className="text-[10px] text-muted-foreground">dataset updated {AUDIT_OPINIONS_META.lastUpdated}</span>
          </div>
          {audits.length === 0 ? (
            <DataGap note={`No published Auditor-General opinion records for ${countyName} yet — N/A, not estimated.`} />
          ) : (
            <div className="space-y-2">
              {audits.map((r) => (
                <RecordRow
                  key={r.id}
                  label={`FY ${r.fiscalYear} · county entities`}
                  value={r.opinion ? <AuditBadge opinion={r.opinion} /> : <span className="text-xs text-muted-foreground">N/A</span>}
                  note={`${r.source} · report date ${r.sourceReportDate ?? "not recorded"} · dataset updated ${r.lastUpdated}`}
                  href={r.sourceUrl}
                />
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle kicker="Controller of Budget" title="Pending bills" />
            <span className="text-[10px] text-muted-foreground">dataset updated {PENDING_BILLS_META.lastUpdated}</span>
          </div>
          {pending.length === 0 ? (
            <DataGap note={`No published pending-bills records for ${countyName} in the current extract — N/A, not estimated.`} />
          ) : (
            <div className="space-y-2">
              {pending.map((r) => (
                <RecordRow
                  key={r.id}
                  label={`FY ${r.fiscalYear} · as of ${r.asOf}`}
                  value={formatKesMillions(r.amountM)}
                  note={`${r.source} · report date ${r.sourceReportDate ?? "not recorded"} · dataset updated ${r.lastUpdated}`}
                  href={r.sourceUrl}
                />
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle kicker="EACC / ODPP / audit findings" title="Tender anomalies" />
            <span className="text-[10px] text-muted-foreground">dataset updated {TENDER_ANOMALIES_META.lastUpdated}</span>
          </div>
          {tenders.length === 0 ? (
            <DataGap note={`No tender-anomaly records linked to ${countyName} in the current extract — N/A, not estimated.`} />
          ) : (
            <div className="space-y-2">
              {tenders.map((r) => (
                <RecordRow
                  key={r.id}
                  label={r.tenderReference ? `${r.entity} · ${r.tenderReference}` : r.entity}
                  value={r.amountKes != null ? `KSh ${r.amountKes.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "N/A"}
                  note={`${TENDER_ANOMALY_TYPE_LABELS[r.anomalyType]} · ${TENDER_ANOMALY_STATUS_LABELS[r.status]} · reported ${r.reportingDate} · ${r.source} · updated ${r.lastUpdated}`}
                  href={r.sourceUrl}
                />
              ))}
            </div>
          )}
        </Card>
      </div>
    </section>
  );
}


/**
 * County-facing debt context. National Treasury stock is shown only as
 * national context; it is never presented as the county's own debt.
 * County exposure is rendered only if a county-scoped official record exists.
 */
function CountyPublicDebt({ countyName, countyCode }: { countyName: string; countyCode: number }) {
  const latestDate = PUBLIC_DEBT_RECORDS.filter((r) => r.kind === "stock")
    .map((r) => r.asOf)
    .sort()
    .at(-1);
  const latestStock = latestDate
    ? PUBLIC_DEBT_RECORDS.filter((r) => r.kind === "stock" && r.asOf === latestDate)
    : [];
  const nationalTotal = latestStock.find((r) => r.label === "Total public debt");
  const domestic = latestStock.find((r) => r.label === "Domestic debt");
  const external = latestStock.find((r) => r.label === "External debt");
  const guarantees = PUBLIC_DEBT_RECORDS.find(
    (r) => r.kind === "creditor" && r.group === "guaranteed" && r.label === "Guaranteed debt (subtotal)" && r.asOf === latestDate,
  );
  const countyExposure = PUBLIC_DEBT_RECORDS.filter(
    (r) => (r as { scope?: string; countyCode?: number | null }).scope === "county" &&
      (r as { countyCode?: number | null }).countyCode === countyCode,
  );

  return (
    <section>
      <SectionTitle
        kicker="Public Debt Management Office"
        title={`Public debt context — ${countyName}`}
        action={<span className="text-xs text-muted-foreground">dataset updated {PUBLIC_DEBT_META.lastUpdated}</span>}
      />
      <Card className="space-y-4 p-5">
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
          National public-debt figures below describe the national government. They are not attributed to {countyName} County.
        </div>
        {countyExposure.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {countyExposure.map((r) => (
              <StatCard key={r.id} label={r.label ?? "County exposure"} value={`KSh ${r.amountB.toLocaleString("en-KE", { maximumFractionDigits: 2 })}B`} hint={`As of ${r.asOf} · ${r.source}`} />
            ))}
          </div>
        ) : (
          <DataGap note={`No county-specific debt stock or borrowing exposure for ${countyName} is published in the current official dataset. County exposure is unavailable — it is not inferred from the national debt total.`} />
        )}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            National context · {latestDate ?? "date unavailable"}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total public debt" value={nationalTotal ? `KSh ${nationalTotal.amountB.toLocaleString("en-KE", { maximumFractionDigits: 2 })}B` : "N/A"} hint="National stock" />
            <StatCard label="Domestic debt" value={domestic ? `KSh ${domestic.amountB.toLocaleString("en-KE", { maximumFractionDigits: 2 })}B` : "N/A"} hint={domestic?.sharePct != null ? `${domestic.sharePct}% of total` : "Share not published"} />
            <StatCard label="External debt" value={external ? `KSh ${external.amountB.toLocaleString("en-KE", { maximumFractionDigits: 2 })}B` : "N/A"} hint={external?.sharePct != null ? `${external.sharePct}% of total` : "Share not published"} />
            <StatCard label="Government guarantees" value={guarantees ? `KSh ${guarantees.amountB.toLocaleString("en-KE", { maximumFractionDigits: 2 })}B` : "N/A"} hint="Published guaranteed-debt subtotal; shown separately" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>{PUBLIC_DEBT_META.source} · report date {PUBLIC_DEBT_META.reportDate}</span>
          <a href={PUBLIC_DEBT_META.sourceUrl} target="_blank" rel="noreferrer" className="text-ke-green underline">Open official bulletin</a>
        </div>
      </Card>
    </section>
  );
}

/**
 * Citizen Voice scoped to this county: fetched from the public API with the
 * county filter (same loading idiom as the Voice page). Empty and error states
 * are explicit gaps — no sample or illustrative posts are ever rendered.
 */
function CountyVoice({ countyName }: { countyName: string }) {
  return <CitizenSection scope="county" county={countyName} title={`Citizen contributions — ${countyName}`} />;
}

export function CountyPage({ code }: { code: string }) {
  const { countyName } = useLanguage();
  const { navigate, route } = useRouter();
  const { openPanel: openAssistant } = useAssistant();
  const county = getCounty(Number(code));
  const citizenRequested = route.query.section === "citizen";

  useEffect(() => {
    if (!county || !citizenRequested) return;
    const timer = window.setTimeout(() => {
      document.getElementById("county-citizen")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [county, citizenRequested]);

  if (!county) {
    return (
      <div className="p-8 text-center">
        <p className="font-display text-2xl">County not found</p>
        <button className="mt-3 underline" onClick={() => navigate("home")}>
          Back home
        </button>
      </div>
    );
  }
  const fin = getCountyFinance(county.name);
  const series = getCountyTimeSeries(county.name);
  const people = flattenCounty(county);
  const countyCecms = getCountyCecms(county.name);
  const leaders = [county.governor, county.deputyGovernor, county.senator, county.womanRep].filter(Boolean);
  const openCitizenSection = () => {
    document.getElementById("county-citizen")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button onClick={() => navigate("counties")} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> All counties
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAssistant}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <Bot className="h-4 w-4" /> Ask AI about this county
          </button>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
          County
          <select
            value={code}
            onChange={(e) => navigate("county", { code: e.target.value })}
            className="h-9 rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            aria-label="Select county"
          >
            {COUNTIES.map((c) => (
              <option key={c.code} value={String(c.code)}>
                {c.name}
              </option>
            ))}
          </select>
          </label>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-3xl border border-border">
        <img src="/images/county-assembly.jpg" alt="" className="h-48 w-full object-cover sm:h-56" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-black/10" />
        <div className="absolute bottom-0 p-6 text-white">
          <p className="text-[11px] uppercase tracking-[0.2em] text-ke-gold">
            County {String(county.code).padStart(3, "0")} · {county.region}
          </p>
          <h1 className="font-display text-4xl">{countyName(county.name)} County</h1>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Population" value={formatPopulation(county.population)} hint="KNBS 2019 Census" />
        <StatCard label="Land area" value={`${Math.round(county.area).toLocaleString()} km²`} hint={`Density ${county.density.toLocaleString()}/km²`} />
        <StatCard label="Absorption FY23/24" value={formatPct(fin?.overallAbsorption)} hint={fin ? "CoB CG-BIRR" : "Not in published extract"} />
        <StatCard label="CoG compliance" value={fin?.complianceScore != null ? String(fin.complianceScore) : "N/A"} hint={fin?.auditOpinion ?? "Audit N/A"} />
      </div>

      <CountyTree
        key={county.code}
        county={county}
        countyName={countyName}
        finance={fin}
        defaultExpanded
        onCitizenInteraction={openCitizenSection}
      />

      <CountyAuditSummary countyName={county.name} />

      <CountyOversight countyName={county.name} />

      <CountyPublicDebt countyName={county.name} countyCode={county.code} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionTitle kicker="Executive" title="County leadership" />
          <div className="grid gap-3 sm:grid-cols-2">
            {leaders.map((p) => (
              <button
                key={p!.id}
                onClick={() => navigate("rep", { id: p!.id })}
                className="flex items-center gap-3 rounded-2xl border border-border p-3 text-left hover:bg-muted/60"
              >
                <Avatar name={p!.name} size="lg" src={p!.image ?? repImage(p!.id)} />
                <div>
                  <p className="font-medium">{p!.name}</p>
                  <p className="text-xs text-muted-foreground">{p!.title}</p>
                  <div className="mt-1 flex gap-1">
                    <CoalitionBadge coalition={p!.coalition} />
                  </div>
                </div>
              </button>
            ))}
          </div>
          {!county.senator && (
            <div className="mt-3">
              <DataGap note="Senator / Woman Rep records for this county are not yet attached from Parliament of Kenya extracts." />
            </div>
          )}
        </Card>
        <Card className="flex flex-col items-center justify-center p-5">
          <ScoreRing score={fin?.complianceScore ?? null} size={120} label="CoG score" />
          <div className="mt-3">{fin ? <AuditBadge opinion={fin.auditOpinion} /> : <span className="text-xs text-muted-foreground">Audit N/A</span>}</div>
          <p className="mt-2 text-center text-xs text-muted-foreground">{fin?.source ?? "Finance snapshot not in current CoB extract"}</p>
        </Card>
      </div>

      {fin && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <SectionTitle kicker="Finance" title={`FY ${fin.fiscalYear} snapshot`} />
            <button onClick={() => navigate("finance-county", { name: county.name })} className="text-sm text-ke-green underline">
              Open finance drill-down
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Approved budget" value={formatKesMillions(fin.approvedBudget)} />
            <StatCard label="Equitable share" value={formatKesMillions(fin.equitableShare)} />
            <StatCard label="OSR collected" value={formatKesMillions(fin.ownSourceRevenue)} hint={`Target ${formatKesMillions(fin.osrTarget)}`} />
            <StatCard label="Pending bills" value={formatKesMillions(fin.pendingBills)} tone="red" />
          </div>
          {series.length > 1 && (
            <div className="mt-6 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <XAxis dataKey="fiscalYear" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} domain={[0, 100]} />
                  <Tooltip />
                  <Line type="monotone" dataKey="overallAbsorption" name="Overall %" stroke="#006b3f" strokeWidth={2} />
                  <Line type="monotone" dataKey="developmentAbsorption" name="Development %" stroke="#bb0000" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
          {fin.notes && <p className="mt-3 text-sm text-muted-foreground">{fin.notes}</p>}
        </Card>
      )}

      <section>
        <SectionTitle kicker="kenya-county-data" title="County data domains" action={<span className="text-xs text-muted-foreground">JSON + API: kenya-county-data/</span>} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(Object.keys(DOMAIN_LABELS) as DomainKey[]).map((k) => (
            <DomainPanel key={k} countyName={county.name} domainKey={k} />
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0 p-5">
          <SectionTitle kicker="National Assembly" title={`Constituency MPs (${county.mps.length})`} />
          {county.mps.length === 0 ? (
            <DataGap note="Constituency MP list for this county is not yet ingested from parliament.go.ke." />
          ) : (
            county.mps.map((mp) => (
              <PersonRow key={mp.id} person={mp} onClick={() => navigate("rep", { id: mp.id })} extra={<CoalitionBadge coalition={mp.coalition} />} />
            ))
          )}
        </Card>
        <Card className="min-w-0 p-5">
          <SectionTitle kicker="County executive" title={`CECMs (${countyCecms.length} sourced)`} />
          <div className="max-h-[420px] overflow-y-auto">
            {countyCecms.length === 0 ? (
              <DataGap note={CECM_COVERAGE_GAPS.includes(county.name) ? `No official CECM roster has been retrieved and verified for ${county.name}. ${CECM_META.countiesCovered} of ${CECM_META.countiesTotal} county rosters are currently sourced. Names are not guessed.` : `No CECM records are published in the current official roster for ${county.name}.`} />
            ) : (
              countyCecms.map((c) => (
                <PersonRow
                  key={c.id}
                  person={c}
                  onClick={() => navigate("rep", { id: c.id })}
                  extra={<span className="text-[10px] text-emerald-600">Official county source</span>}
                />
              ))
            )}
          </div>
        </Card>
      </div>

      <div id="county-citizen" className="space-y-6 scroll-mt-24">
        <RatingsSection scope="county" countyCode={county.code} countyName={county.name} title={`Citizen ratings — ${county.name}`} />
        <CountyVoice countyName={county.name} />
      </div>

      <Card className="p-5">
        <SectionTitle kicker="Directory" title={`All ${people.length} attached officials`} />
        <p className="mb-3 flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="h-3 w-3" /> {countyName(county.name)} · term 2022–2027
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {people.map((p) => (
            <PersonRow key={p.id} person={p} onClick={() => navigate("rep", { id: p.id })} />
          ))}
        </div>
      </Card>
    </div>
  );
}

type OfficialXPost = {
  id: string;
  text: string;
  createdAt: string | null;
  url: string;
  likes: number;
  reposts: number;
  replies: number;
};

type OfficialXFeed = {
  status: "ok" | "unlinked" | "disabled";
  username?: string;
  posts: OfficialXPost[];
  fetchedAt?: string;
};

function isOfficialXFeed(value: unknown): value is OfficialXFeed {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const feed = value as Record<string, unknown>;
  if (!["ok", "unlinked", "disabled"].includes(String(feed.status))) return false;
  if (!Array.isArray(feed.posts) || feed.posts.length > 10) return false;
  if (feed.username !== undefined &&
      (typeof feed.username !== "string" || !/^[A-Za-z0-9_]{1,15}$/.test(feed.username))) return false;
  if (feed.status === "ok" && typeof feed.username !== "string") return false;
  if (feed.status !== "ok" && feed.posts.length !== 0) return false;
  if (feed.fetchedAt !== undefined &&
      (typeof feed.fetchedAt !== "string" || !Number.isFinite(Date.parse(feed.fetchedAt)))) return false;

  return feed.posts.every((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const post = value as Record<string, unknown>;
    if (typeof post.id !== "string" || !/^\d{1,25}$/.test(post.id)) return false;
    if (typeof post.text !== "string" || post.text.length > 10_000) return false;
    if (post.createdAt !== null &&
        (typeof post.createdAt !== "string" || !Number.isFinite(Date.parse(post.createdAt)))) return false;
    if (typeof post.url !== "string") return false;
    try {
      const url = new URL(post.url);
      const match = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})$/.exec(url.pathname);
      if (
        url.protocol !== "https:" ||
        url.hostname !== "x.com" ||
        url.port ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !match ||
        match[1].toLowerCase() !== String(feed.username).toLowerCase() ||
        match[2] !== post.id
      ) return false;
    } catch {
      return false;
    }
    return ["likes", "reposts", "replies"].every((key) =>
      Number.isSafeInteger(post[key]) && Number(post[key]) >= 0
    );
  });
}

function OfficialXFeedPanel({ representativeId }: { representativeId: string }) {
  const [result, setResult] = useState<{
    representativeId: string;
    feed: OfficialXFeed | null;
    error: string | null;
    loading: boolean;
  }>({ representativeId, feed: null, error: null, loading: true });

  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/representatives/${encodeURIComponent(representativeId)}/posts`, { signal: abort.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof payload?.message === "string" ? payload.message : "Could not load X posts.");
        if (!isOfficialXFeed(payload)) throw new Error("The X feed returned an invalid response.");
        return payload;
      })
      .then((payload) => {
        if (!abort.signal.aborted) setResult({ representativeId, feed: payload, error: null, loading: false });
      })
      .catch((reason: unknown) => {
        if (!abort.signal.aborted) {
          setResult({
            representativeId,
            feed: null,
            error: reason instanceof Error ? reason.message : "Could not load X posts.",
            loading: false,
          });
        }
      });
    return () => abort.abort();
  }, [representativeId]);

  const current = result.representativeId === representativeId;
  const feed = current ? result.feed : null;
  const error = current ? result.error : null;
  const loading = !current || result.loading;

  return (
    <Card className="p-5">
      <SectionTitle kicker="Official social updates" title="Posts on X" />
      {loading ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">Loading public posts…</p>
      ) : error ? (
        <DataGap note={error} />
      ) : feed?.status === "disabled" ? (
        <DataGap note="X API integration is not configured on the server. The X Bearer Token must be added as a server-only secret." />
      ) : feed?.status === "unlinked" ? (
        <DataGap note="No verified X account is linked to this official yet. We will not guess accounts from similar names." />
      ) : feed && Array.isArray(feed.posts) && feed.posts.length > 0 ? (
        <div className="space-y-3">
          {feed.posts.map((post) => (
            <article key={post.id} className="rounded-xl border border-border p-3">
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{post.text}</p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>{post.createdAt ? new Date(post.createdAt).toLocaleString() : "Date not supplied by X"}</span>
                <span>{post.likes.toLocaleString()} likes · {post.reposts.toLocaleString()} reposts · {post.replies.toLocaleString()} replies</span>
                <a href={post.url} target="_blank" rel="noopener noreferrer" className="text-ke-green underline">View on X</a>
              </div>
            </article>
          ))}
          <p className="text-[10px] text-muted-foreground">Public posts retrieved through X API v2 · cached briefly · {feed.username ? `@${feed.username}` : ""}</p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No recent public posts were returned by X for this linked account.</p>
      )}
    </Card>
  );
}

export function RepPage({ id }: { id: string }) {
  const { navigate } = useRouter();
  const person = getPerson(id);
  if (!person) {
    return (
      <div className="p-8 text-center">
        <p className="font-display text-2xl">Official not found</p>
        <button className="mt-3 underline" onClick={() => navigate("reps")}>
          Back to directory
        </button>
      </div>
    );
  }
  const county = person.countyCode ? getCounty(person.countyCode) : undefined;
  const fin = county ? getCountyFinance(county.name) : undefined;
  const metrics = [
    { label: "Overall accountability", score: fin?.complianceScore ?? null },
    { label: "Budget absorption", score: fin?.overallAbsorption ?? null },
    { label: "Development delivery", score: fin?.developmentAbsorption ?? null },
    { label: "OSR performance", score: fin && fin.osrTarget != null && fin.ownSourceRevenue != null ? Math.round((fin.ownSourceRevenue / fin.osrTarget) * 100) : null },
    { label: "Manifesto fulfillment", score: null },
    { label: "Legislative oversight", score: null },
    { label: "Public sentiment", score: null },
  ];

  return (
    <div className="space-y-6">
      <button onClick={() => navigate(person.isFormer ? "home" : "reps")} className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <ArrowLeft className="h-4 w-4" /> {person.isFormer ? "Home" : "Directory"}
      </button>
      <Card className="p-6">
        <div className="flex flex-col gap-5 sm:flex-row">
          <Avatar name={person.name} size="xl" src={person.image ?? repImage(person.id)} />
          <div className="flex-1">
            <p className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              {person.level}{person.isFormer ? " · Former officeholder" : ""}
            </p>
            <h1 className="font-display text-3xl">{person.name}</h1>
            <p className="text-muted-foreground">{person.title}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <OfficeholderBadge person={person} />
              {person.party && <span className="rounded-full border border-border px-2 py-0.5 text-[11px]">{person.party}</span>}
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px]">
                {!person.termStart || !person.termEnd
                  ? "Term dates not independently verified"
                  : person.isFormer
                    ? formatTermRange(person.termStart, person.termEnd)
                    : `${person.termStart.slice(0, 4)}–${person.termEnd.slice(0, 4)}`}
              </span>
            </div>
            {person.bio ? (
              <p className="mt-4 text-sm leading-relaxed">{person.bio}</p>
            ) : (
              <div className="mt-4">
                <DataGap note="No citable biography attached. Official county/Parliament bio not ingested." />
              </div>
            )}
            {person.bioSource && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Source: {person.sourceUrl ? (
                  <a href={person.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                    {person.bioSource}
                  </a>
                ) : (
                  person.bioSource
                )}
              </p>
            )}
          </div>
        </div>
        <div className="mt-5 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Contact icon={<Mail className="h-4 w-4" />} label="Email" value={person.email} />
          <Contact icon={<Phone className="h-4 w-4" />} label="Phone" value={person.phone} />
          <Contact icon={<AtSign className="h-4 w-4" />} label="Twitter / X" value={person.twitter} />
          <Contact icon={<Globe className="h-4 w-4" />} label="Website" value={person.website} />
        </div>
      </Card>

      <OfficialXFeedPanel representativeId={person.id} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionTitle kicker="Scorecard" title="Accountability metrics" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {metrics.map((m) => (
              <ScoreRing key={m.label} score={m.score} label={m.label} />
            ))}
          </div>
          <div className="mt-4">
            <DataGap note="Manifesto, ethics and sentiment scores are unpublished in TI-Kenya CGSR extracts used here — shown as N/A." />
          </div>
        </Card>
        <Card className="p-5">
          <SectionTitle kicker="County link" title="Jurisdiction" />
          <p className="text-sm">{person.jurisdiction}</p>
          {county && (
            <button onClick={() => navigate("county", { code: String(county.code) })} className="mt-3 w-full rounded-xl bg-ke-green py-2 text-sm text-white">
              Open {county.name} County
            </button>
          )}
          {fin && county && (
            <button onClick={() => navigate("finance-county", { name: county.name })} className="mt-2 w-full rounded-xl border border-border py-2 text-sm">
              County finance
            </button>
          )}
          {fin && (
            <div className="mt-4 space-y-2 text-sm">
              <div>
                Audit: <AuditBadge opinion={fin.auditOpinion} />
              </div>
              <p>Absorption: {formatPct(fin.overallAbsorption)}</p>
              <p>Pending bills: {formatKesMillions(fin.pendingBills)}</p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Contact({ icon, label, value }: { icon: ReactNode; label: string; value?: string | null }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2">
      {icon}
      <div>
        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
        <p>{value ?? "N/A"}</p>
      </div>
    </div>
  );
}
