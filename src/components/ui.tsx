import { useState, type ReactNode } from "react";
import { GitBranch, LayoutGrid, List, ListTree } from "lucide-react";
import { cn } from "../utils/cn";
import { formatTermYears, initials } from "../lib/format";
import type { AuditOpinion, Coalition, Person } from "../lib/types";
import { auditBg, coalitionColor } from "../lib/format";
import { repImage } from "../data/rep-images";

export function Avatar({ name, size = "md", className, src }: { name: string; size?: "sm" | "md" | "lg" | "xl"; className?: string; src?: string | null }) {
  const dim = { sm: "h-8 w-8 text-[10px]", md: "h-11 w-11 text-xs", lg: "h-16 w-16 text-base", xl: "h-24 w-24 text-2xl" }[size];
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
        className={cn("shrink-0 rounded-full bg-muted object-cover object-top shadow-inner", dim, className)}
      />
    );
  }
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-ke-green to-ke-black font-semibold text-white shadow-inner",
        dim,
        className,
      )}
    >
      {initials(name)}
    </div>
  );
}

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium tracking-wide", className)}>
      {children}
    </span>
  );
}

export function AuditBadge({ opinion }: { opinion: AuditOpinion }) {
  return <Badge className={auditBg(opinion)}>{opinion}</Badge>;
}

export function CoalitionBadge({ coalition }: { coalition: Coalition }) {
  return <Badge className={coalitionColor(coalition)}>{coalition}</Badge>;
}

/** Current affiliations and historical terms need different labels. */
export function OfficeholderBadge({ person }: { person: Person }) {
  if (person.isFormer) {
    return (
      <Badge className="border-border bg-transparent text-muted-foreground">
        Former · {formatTermYears(person.termStart, person.termEnd)}
      </Badge>
    );
  }
  return <CoalitionBadge coalition={person.coalition} />;
}

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "rounded-2xl border border-border bg-card text-card-foreground shadow-sm",
        onClick && "cursor-pointer transition hover:-translate-y-0.5 hover:shadow-md",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
  tone?: "default" | "green" | "red" | "gold";
}) {
  const tones = {
    default: "from-card to-card",
    green: "from-emerald-50 to-card dark:from-emerald-950/40",
    red: "from-rose-50 to-card dark:from-rose-950/40",
    gold: "from-amber-50 to-card dark:from-amber-950/40",
  };
  return (
    <Card className={cn("overflow-hidden bg-gradient-to-br p-4", tones[tone])}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
          <p className="mt-1 font-display text-2xl font-semibold tracking-tight">{value}</p>
          {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {icon && <div className="text-ke-green/80 dark:text-primary">{icon}</div>}
      </div>
    </Card>
  );
}

export function ScoreRing({ score, size = 72, label }: { score: number | null | undefined; size?: number; label?: string }) {
  const v = score ?? 0;
  const r = 28;
  const c = 2 * Math.PI * r;
  const offset = c - (Math.min(100, Math.max(0, v)) / 100) * c;
  const color = v >= 80 ? "#006b3f" : v >= 60 ? "#c5a572" : v > 0 ? "#bb0000" : "#9ca3af";
  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size} viewBox="0 0 72 72">
        <circle cx="36" cy="36" r={r} fill="none" stroke="currentColor" strokeWidth="6" className="text-muted" />
        <circle
          cx="36"
          cy="36"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeDasharray={c}
          strokeDashoffset={score == null ? c : offset}
          strokeLinecap="round"
          transform="rotate(-90 36 36)"
        />
        <text x="36" y="40" textAnchor="middle" className="fill-foreground" fontSize="14" fontWeight="700">
          {score == null ? "—" : Math.round(score)}
        </text>
      </svg>
      {label && <p className="mt-1 text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>}
    </div>
  );
}

export function PersonRow({ person, onClick, extra }: { person: Person; onClick?: () => void; extra?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-2 text-left transition hover:bg-muted/70"
    >
      <Avatar name={person.name} src={person.image ?? repImage(person.id)} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{person.name}</p>
        <p className="truncate text-xs text-muted-foreground">{person.title}</p>
      </div>
      {extra}
    </button>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border p-8 text-center">
      <p className="font-display text-lg">{title}</p>
      {body && <p className="mt-1 text-sm text-muted-foreground">{body}</p>}
    </div>
  );
}

export function SectionTitle({ kicker, title, action }: { kicker?: string; title: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        {kicker && <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">{kicker}</p>}
        <h2 className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function DataGap({ note }: { note?: string }) {
  return (
    <p className="text-xs italic text-muted-foreground">
      {note ?? "Data not publicly available in the latest OAG / CoB / TI-Kenya reports. Marked N/A rather than estimated."}
    </p>
  );
}

/** List ⇄ grid layout switch, with optional hierarchy and county-tree modes
 * for callers that need additional presentations. The caller owns persistence
 * so the choice survives navigation; Representatives keeps the original
 * two-mode toggle. */
export function LayoutToggle({
  mode,
  onChange,
  listLabel = "List",
  gridLabel = "Grid",
  hierarchyLabel = "Hierarchy",
  treeLabel = "Tree",
  onHierarchyChange,
  onTreeChange,
}: {
  mode: "list" | "grid" | "hierarchy" | "tree";
  onChange: (mode: "list" | "grid") => void;
  listLabel?: string;
  gridLabel?: string;
  hierarchyLabel?: string;
  treeLabel?: string;
  onHierarchyChange?: () => void;
  onTreeChange?: () => void;
}) {
  return (
    <div className="flex max-w-full flex-wrap overflow-hidden rounded-2xl border border-border text-xs font-semibold sm:rounded-full" role="group" aria-label="Layout">
      <button
        type="button"
        onClick={() => onChange("list")}
        aria-pressed={mode === "list"}
        className={cn(
          "flex items-center gap-1.5 px-3 py-1.5",
          mode === "list" ? "bg-ke-green text-white dark:bg-primary dark:text-primary-foreground" : "text-muted-foreground hover:bg-muted",
        )}
      >
        <List className="h-3.5 w-3.5" />
        {listLabel}
      </button>
      <button
        type="button"
        onClick={() => onChange("grid")}
        aria-pressed={mode === "grid"}
        className={cn(
          "flex items-center gap-1.5 px-3 py-1.5",
          mode === "grid" ? "bg-ke-green text-white dark:bg-primary dark:text-primary-foreground" : "text-muted-foreground hover:bg-muted",
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        {gridLabel}
      </button>
      {onHierarchyChange && (
        <button
          type="button"
          onClick={onHierarchyChange}
          aria-pressed={mode === "hierarchy"}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5",
            mode === "hierarchy" ? "bg-ke-green text-white dark:bg-primary dark:text-primary-foreground" : "text-muted-foreground hover:bg-muted",
          )}
        >
          <ListTree className="h-3.5 w-3.5" />
          {hierarchyLabel}
        </button>
      )}
      {onTreeChange && (
        <button
          type="button"
          onClick={onTreeChange}
          aria-pressed={mode === "tree"}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5",
            mode === "tree" ? "bg-ke-green text-white dark:bg-primary dark:text-primary-foreground" : "text-muted-foreground hover:bg-muted",
          )}
        >
          <GitBranch className="h-3.5 w-3.5" />
          {treeLabel}
        </button>
      )}
    </div>
  );
}
