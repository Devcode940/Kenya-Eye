import { useState, type ReactNode } from "react";
import { ChevronDown, GitBranch, MessageSquare } from "lucide-react";
import { repImage } from "../data/rep-images";
import { getCountyCecms } from "../data/counties";
import { CECM_META } from "../data/cecm";
import { formatPct, formatPopulation } from "../lib/format";
import type { County, CountyFinance, Person } from "../lib/types";
import { cn } from "../utils/cn";
import { AuditBadge, Avatar, Badge, DataGap } from "./ui";

type TreeAvatarSize = "sm" | "md" | "lg" | "xl";

function TreePerson({
  person,
  size,
  label,
  detail,
}: {
  person: Person;
  size: TreeAvatarSize;
  label: string;
  detail: string;
}) {
  const unverified = person.verified === false;
  const displayName = unverified ? "Name not publicly verified" : person.name;

  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-3" data-tree-person={person.id}>
      <Avatar
        name={unverified ? person.title : person.name}
        size={size}
        src={person.image ?? repImage(person.id)}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ke-green">{label}</p>
        <p className="mt-0.5 text-sm font-medium leading-snug">{displayName}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{detail}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {person.party && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">{person.party}</span>}
          {unverified ? (
            <Badge className="border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              Unverified record
            </Badge>
          ) : (
            <span className="text-[10px] text-muted-foreground">{person.coalition}</span>
          )}
        </div>
      </div>
    </div>
  );
}

function TreeBranchGroup({
  title,
  countLabel,
  children,
  className,
}: {
  title: string;
  countLabel?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className="relative ml-2 border-l-2 border-ke-green/25 pl-3 sm:ml-4 sm:pl-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <GitBranch className="h-4 w-4 shrink-0 text-ke-green" aria-hidden="true" />
        <h4 className="text-xs font-semibold uppercase tracking-[0.12em]">{title}</h4>
        {countLabel && <span className="text-[10px] text-muted-foreground">{countLabel}</span>}
      </div>
      <div className={cn("grid gap-2", className)}>{children}</div>
    </section>
  );
}

/**
 * A visual index of a county, not a reporting-line chart. The county/governor
 * root is largest, constituency MPs and the county Woman Representative are
 * branch heads, and CECMs are smaller executive twigs. MCA records are not
 * present in the current dataset, so no MCA branches or placeholder people are
 * invented here.
 */
export function CountyTree({
  county,
  countyName = (name) => name,
  finance,
  defaultExpanded = true,
  onCitizenInteraction,
}: {
  county: County;
  countyName?: (name: string) => string;
  finance?: CountyFinance;
  defaultExpanded?: boolean;
  onCitizenInteraction: () => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const displayCountyName = countyName(county.name);
  const treeId = `county-tree-${county.code}`;
  const sourcedCecms = getCountyCecms(county.name);
  const countyAssembly = [county.womanRep, county.senator].filter((person): person is Person => Boolean(person));
  const metrics = [
    { label: "Population", value: formatPopulation(county.population) },
    { label: "Area", value: `${Math.round(county.area).toLocaleString()} km²` },
    {
      label: "Absorption",
      value: finance?.overallAbsorption != null ? formatPct(finance.overallAbsorption) : "N/A",
    },
    {
      label: "CoG compliance",
      value: finance?.complianceScore != null ? String(finance.complianceScore) : "N/A",
    },
  ];

  return (
    <section
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
      aria-label={`${displayCountyName} County tree`}
      data-county-tree={county.code}
    >
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
        aria-controls={treeId}
        aria-label={`${expanded ? "Collapse" : "Expand"} ${displayCountyName} County tree`}
        className="block w-full p-4 text-left transition hover:bg-muted/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ke-green sm:p-5"
      >
        <div className="flex items-start gap-4">
          <Avatar
            name={county.governor.name}
            size="xl"
            src={county.governor.image ?? repImage(county.governor.id)}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ke-green">
                  County {String(county.code).padStart(3, "0")} · {county.region} · root
                </p>
                <h3 className="mt-1 font-display text-xl font-semibold sm:text-2xl">
                  {displayCountyName} County
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {county.governor.name} · Governor
                </p>
              </div>
              <ChevronDown
                className={cn("mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")}
                aria-hidden="true"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge className="border-border bg-muted/60">{county.governor.coalition}</Badge>
              {finance && <AuditBadge opinion={finance.auditOpinion} />}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {metrics.map((metric) => (
                <div key={metric.label} className="rounded-lg bg-muted/40 px-2.5 py-2">
                  <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{metric.label}</dt>
                  <dd className="mt-0.5 text-sm font-semibold">{metric.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </button>

      {expanded && (
        <div id={treeId} className="border-t border-border bg-muted/10 p-3 sm:p-4">
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <MessageSquare className="h-4 w-4 text-ke-green" aria-hidden="true" />
                Citizen Voice &amp; ratings
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Submit or view county-level complaints, service proofs, reviews and ratings. Representative-specific citizen submissions are not available in this workflow.
              </p>
            </div>
            <button
              type="button"
              onClick={onCitizenInteraction}
              className="shrink-0 rounded-xl bg-ke-green px-4 py-2 text-sm font-medium text-white transition hover:bg-ke-green/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ke-green focus-visible:ring-offset-2"
              aria-label={`Open ${displayCountyName} County citizen Voice and ratings`}
            >
              Open county Voice
            </button>
          </div>

          <div className="space-y-4">
            <TreeBranchGroup
              title="Constituencies · main branches"
              countLabel={`${county.mps.length} sourced ${county.mps.length === 1 ? "branch" : "branches"}`}
              className="sm:grid-cols-2"
            >
              {county.mps.length > 0 ? (
                county.mps.map((mp) => (
                  <TreePerson
                    key={mp.id}
                    person={mp}
                    size="lg"
                    label={mp.jurisdiction}
                    detail={`Constituency MP · ${mp.title}`}
                  />
                ))
              ) : (
                <DataGap note={`No sourced constituency MP records for ${county.name}; constituency branches are not inferred.`} />
              )}
            </TreeBranchGroup>

            <TreeBranchGroup
              title="County-level National Assembly"
              countLabel={`${countyAssembly.length} sourced ${countyAssembly.length === 1 ? "record" : "records"}`}
            >
              {countyAssembly.length > 0 ? (
                countyAssembly.map((person) => (
                  <TreePerson
                    key={person.id}
                    person={person}
                    size="lg"
                    label={person.title.startsWith("Woman") ? "Woman Representative · county-wide" : "Senator · county-wide"}
                    detail={person.title}
                  />
                ))
              ) : (
                <DataGap note={`No sourced county Woman Representative or Senator record for ${county.name}.`} />
              )}
            </TreeBranchGroup>

            <TreeBranchGroup
              title="County executive · CECM twigs"
              countLabel={`${sourcedCecms.length} sourced records`}
              className="sm:grid-cols-2"
            >
              {county.deputyGovernor && (
                <TreePerson
                  person={county.deputyGovernor}
                  size="md"
                  label="Deputy Governor"
                  detail={county.deputyGovernor.title}
                />
              )}
              {sourcedCecms.length > 0 ? (
                sourcedCecms.map((cecm) => (
                  <TreePerson
                    key={cecm.id}
                    person={cecm}
                    size="sm"
                    label="CECM twig"
                    detail={cecm.title.replace(/^CECM — /, "")}
                  />
                ))
              ) : (
                <DataGap note={`No sourced CECM roster is currently available for ${county.name}. ${CECM_META.countiesCovered} of ${CECM_META.countiesTotal} county rosters are sourced; no names are inferred.`} />
              )}
            </TreeBranchGroup>
          </div>

          <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
            Visual grouping only — not a reporting-line chart. MCA branches are omitted because this dataset has no sourced MCA roster. Unverified CECM entries are shown as gaps, not confirmed names.
          </p>
        </div>
      )}
    </section>
  );
}
