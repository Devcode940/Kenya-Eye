// Shared Citizen Voice building blocks — the contribution form, star ratings,
// media renderer and kind/date helpers used by the Voice page, the National
// view (HomePage) and every county view. The form posts to the existing
// POST /api/voice/posts multipart endpoint (proofs require ≥1 media file,
// reviews require a 1–5 rating); nothing is seeded — every row is a real
// submission. Callers control where it appears; scope is fixed per view so a
// county page only ever posts to that county.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MessageSquare, Send, X } from "lucide-react";
import { COUNTIES } from "../data/counties";
import { api, ApiError, type VoicePost } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Card, DataGap, SectionTitle } from "./ui";
import { cn } from "../utils/cn";

export const VOICE_NAME_KEY = "kgd-voice-name";
export const VOICE_MAX_FILES = 3;
export const VOICE_MAX_FILE_BYTES = 8 * 1024 * 1024;
export const VOICE_MAX_TOTAL_BYTES = 16 * 1024 * 1024;
export const VOICE_ACCEPT = "image/jpeg,image/png,image/webp,video/mp4,video/webm";
export const VOICE_ACCEPT_LABEL = "JPEG/PNG/WebP images · MP4/WebM videos";

export function loadVoiceName(): string {
  try {
    return localStorage.getItem(VOICE_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveVoiceName(name: string): void {
  try {
    localStorage.setItem(VOICE_NAME_KEY, name);
  } catch {
    /* storage unavailable */
  }
}

export function voiceWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
}

export function kindLabel(kind: VoicePost["kind"]): string {
  if (kind === "service_proof") return "Service proof";
  if (kind === "review") return "Review";
  return "Complaint";
}

export function kindChipClass(kind: VoicePost["kind"]): string {
  if (kind === "service_proof") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200";
  if (kind === "review") return "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200";
  return "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200";
}

/** Read-only stars (value) or an interactive 1–5 picker (onChange). */
export function StarRating({
  value,
  onChange,
  className,
}: {
  value: number | null;
  onChange?: (v: number) => void;
  className?: string;
}) {
  if (value == null && !onChange) return null;
  const interactive = typeof onChange === "function";
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role={interactive ? "radiogroup" : "img"} aria-label={interactive ? "Rate" : `Rated ${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) =>
        interactive ? (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            onClick={() => onChange(n)}
            className={cn(
              "px-0.5 text-lg leading-none transition",
              (value ?? 0) >= n ? "text-amber-500" : "text-muted-foreground/40 hover:text-amber-300",
            )}
          >
            ★
          </button>
        ) : (
          <span key={n} className={cn("text-base leading-none", (value ?? 0) >= n ? "text-amber-500" : "text-muted-foreground/30")}>
            ★
          </span>
        ),
      )}
      {!interactive && value != null && <span className="ml-1 text-xs text-muted-foreground">{value}/5</span>}
    </span>
  );
}

/** Images and videos attached to a post (renders nothing when empty). */
export function VoiceMedia({ post }: { post: VoicePost }) {
  if (post.media.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {post.media.map((m) =>
        m.kind === "image" ? (
          <img
            key={m.id}
            src={m.url}
            alt={`Photo attached to ${post.title}`}
            loading="lazy"
            className="max-h-64 w-full rounded-xl border border-border object-cover"
          />
        ) : (
          <video key={m.id} src={m.url} controls preload="metadata" className="max-h-64 w-full rounded-xl border border-border bg-black" />
        ),
      )}
    </div>
  );
}

export interface ContributionFormProps {
  /** The view this form belongs to — posting scope is fixed to it… */
  scope: "national" | "county";
  /** …unless allowScopeToggle lets the user switch (e.g. the global Voice page). */
  allowScopeToggle?: boolean;
  /** Required when scope is "county". */
  county?: string;
  defaultCounty?: string;
  defaultKind?: VoicePost["kind"];
  /** Called after a successful publish (e.g. to refresh the local feed). */
  onPosted?: (post: VoicePost) => void;
  /** Extra content rendered under the header row (e.g. a note). */
  note?: ReactNode;
}

type ComposeKind = VoicePost["kind"];

/**
 * The contribution form: reviews (with required 1–5 rating), service proofs
 * (≥1 image/video) and complaints — plus threaded-comment support on the
 * parent pages. Renders its own success receipt; errors stay inline.
 */
export function ContributionForm({
  scope: scopeProp,
  allowScopeToggle = false,
  county: countyProp,
  defaultCounty = "Nairobi City",
  defaultKind = "service_proof",
  onPosted,
  note,
}: ContributionFormProps) {
  const { user, demoMode, signIn, error: authError } = useAuth();
  const [kind, setKind] = useState<ComposeKind>(defaultKind);
  const [scope, setScope] = useState<"national" | "county">(scopeProp);
  const [county, setCounty] = useState(countyProp ?? defaultCounty);
  const [rating, setRating] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [author, setAuthor] = useState(loadVoiceName);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const chip = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-sm font-medium transition",
      active
        ? "border-ke-green bg-ke-green text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
        : "border-border bg-card text-muted-foreground hover:bg-muted",
    );

  const selectFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    setErr("");
    if (picked.length + files.length > VOICE_MAX_FILES) {
      setErr(`At most ${VOICE_MAX_FILES} media files per post.`);
      return;
    }
    const totalBytes = [...files, ...picked].reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > VOICE_MAX_TOTAL_BYTES) {
      setErr("Combined media size must not exceed 16 MiB.");
      return;
    }
    for (const f of picked) {
      if (f.size > VOICE_MAX_FILE_BYTES) {
        setErr(`"${f.name}" is larger than 8 MiB.`);
        return;
      }
      if (!VOICE_ACCEPT.split(",").includes(f.type)) {
        setErr(`"${f.name}" is not an accepted type — ${VOICE_ACCEPT_LABEL}.`);
        return;
      }
    }
    setFiles((prev) => [...prev, ...picked]);
    e.target.value = "";
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    setReceipt(null);
    try {
      const fd = new FormData();
      // Fixed-scope views always post to their own scope/county (even when the
      // route changes under a mounted form); the toggle uses its own state.
      const targetScope = allowScopeToggle ? scope : scopeProp;
      const targetCounty = allowScopeToggle ? county : (countyProp ?? county);
      fd.set("kind", kind);
      fd.set("scope", targetScope);
      if (targetScope === "county" && targetCounty) fd.set("county", targetCounty);
      fd.set("title", title.trim());
      fd.set("body", body.trim());
      if (kind === "review") {
        if (rating == null) {
          setErr("Choose a star rating (1–5) for your review.");
          setBusy(false);
          return;
        }
        fd.set("rating", String(rating));
      }
      const name = author.trim();
      if (name) fd.set("author", name);
      for (const f of files) fd.append("media", f);
      const post = await api.createVoicePost(fd);
      if (name) saveVoiceName(name);
      setReceipt(post.id);
      setTitle("");
      setBody("");
      setRating(null);
      setFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onPosted?.(post);
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : "Could not publish the post.");
    } finally {
      setBusy(false);
    }
  };

  // Sign-in required to contribute (server enforces this too — see
  // CitizenAuthGuard). Demo mode (no Supabase env) keeps the form open for
  // local development.
  if (!user && !demoMode) {
    return (
      <Card className="p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Citizen contribution</p>
            <p className="text-sm font-medium">Sign in with Google to contribute</p>
          </div>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">verified account · attributed</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Reviews, ratings, service-delivery proofs, complaints, comments and chat are posted from your Google account so
          every contribution is traceable and moderatable. Browsing the dashboard stays open to everyone.
        </p>
        <button
          onClick={() => void signIn()}
          className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-ke-black px-4 text-sm text-white dark:bg-primary dark:text-primary-foreground"
        >
          Sign in with Google
        </button>
        {authError && <p className="mt-2 text-sm text-rose-600">{authError}</p>}
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Citizen contribution</p>
          <p className="text-sm font-medium">
            {allowScopeToggle
              ? "Reviews, ratings, proofs and complaints — for a county or the National view"
              : `Post to ${scopeProp === "county" ? countyProp ?? "the county" : "the National view"} — reviews, ratings, proofs, complaints`}
          </p>
        </div>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">Citizen-submitted · not official data</span>
      </div>
      {note}
      <form onSubmit={submit} className="grid gap-3">
        <div className="flex flex-wrap gap-2">
          {([
            ["review", "Review + rating"],
            ["service_proof", "Service proof"],
            ["complaint", "Complaint"],
          ] as Array<[ComposeKind, string]>).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={kind === id} onClick={() => { setKind(id); setErr(""); }} className={chip(kind === id)}>
              {label}
            </button>
          ))}
          {allowScopeToggle && (
            <>
              <span className="mx-1 hidden w-px bg-border sm:block" />
              {([
                ["national", "National"],
                ["county", "County"],
              ] as Array<["national" | "county", string]>).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)} className={chip(scope === id)}>
                  {label}
                </button>
              ))}
              {scope === "county" && (
                <select
                  value={county}
                  onChange={(e) => setCounty(e.target.value)}
                  className="h-9 rounded-full border border-border bg-card px-3 text-sm"
                  aria-label="County to post to"
                >
                  {COUNTIES.map((c) => (
                    <option key={c.code}>{c.name}</option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>

        {kind === "review" && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background px-3 py-2">
            <span className="text-sm text-muted-foreground">Your rating</span>
            <StarRating value={rating} onChange={setRating} />
            <span className="text-xs text-muted-foreground">{rating == null ? "required (1–5)" : `${rating} of 5`}</span>
          </div>
        )}

        <input
          required
          maxLength={140}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={kind === "review" ? "Title — what are you reviewing" : kind === "service_proof" ? "Title — what happened, where" : "Title — what happened, where"}
          className="h-10 rounded-xl border border-border bg-background px-3"
        />
        <textarea
          required
          maxLength={4000}
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            kind === "service_proof"
              ? "Describe the service delivery you witnessed…"
              : kind === "review"
                ? "Describe your experience — what went well or poorly…"
                : "Describe your complaint…"
          }
          className="rounded-xl border border-border bg-background px-3 py-2"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {user ? (
            <p className="flex h-10 min-w-0 items-center gap-1.5 rounded-xl border border-border bg-muted px-3 text-xs text-muted-foreground">
              Posting as
              <strong className="min-w-0 truncate font-medium text-foreground">{user.displayName}</strong>
            </p>
          ) : (
            <input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              maxLength={60}
              placeholder="Display name (optional)"
              className="h-10 rounded-xl border border-border bg-background px-3"
            />
          )}
          <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background px-3 text-sm text-muted-foreground hover:bg-muted">
            <input ref={fileInputRef} type="file" multiple accept={VOICE_ACCEPT} onChange={selectFiles} className="hidden" />
            Add photos or videos ({files.length}/{VOICE_MAX_FILES})
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          {VOICE_ACCEPT_LABEL} · max {VOICE_MAX_FILES} files, 25 MB each · service proofs need at least one file; reviews and
          complaints may include media.
        </p>
        {files.length > 0 && (
          <ul className="grid gap-1">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="text-muted-foreground">{(f.size / (1024 * 1024)).toFixed(1)} MB</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  className="rounded p-0.5 hover:bg-muted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {err && <p className="text-sm text-rose-600">{err}</p>}
        <div className="flex items-center gap-3">
          <button
            disabled={busy}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-ke-green px-4 text-sm font-medium text-white disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
          >
            <Send className="h-4 w-4" /> {busy ? "Publishing…" : "Publish"}
          </button>
          {receipt && (
            <span className="text-xs text-emerald-700 dark:text-emerald-300">
              Published — live in the feed. Reference: <strong className="font-mono">{receipt}</strong>
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}

/** County picker used by pages that need a county without route context. */
export function CountySelect({ value, onChange, includeAll = false }: { value: string; onChange: (v: string) => void; includeAll?: boolean }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="h-9 rounded-full border border-border bg-card px-3 text-sm">
      {includeAll && <option value="all">All counties</option>}
      {COUNTIES.map((c) => (
        <option key={c.code}>{c.name}</option>
      ))}
    </select>
  );
}

/**
 * The citizen-contribution section embedded in the National view (HomePage)
 * and every county view: contribution form + newest published posts, with the
 * "citizen-submitted — not official data" separation kept explicit. Loading,
 * empty and error states follow the existing DataGap / promise-chain idioms;
 * the feed refreshes in place after each publish.
 */
export function CitizenSection({
  scope,
  county,
  title,
  limit = 5,
}: {
  scope: "national" | "county";
  county?: string;
  title: string;
  limit?: number;
}) {
  const [posts, setPosts] = useState<VoicePost[] | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    return api
      .listVoicePosts(scope === "county" ? { county, limit } : { scope: "national", limit })
      .then((res) => {
        setPosts(res.items);
        setErr("");
      })
      .catch((e: unknown) => {
        setPosts([]);
        setErr(e instanceof ApiError ? e.message : "Could not load citizen posts.");
      });
  }, [scope, county, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const scopeLabel = scope === "county" ? county ?? "this county" : "the National view";

  return (
    <section>
      <SectionTitle
        kicker="Citizen Voice · community submitted"
        title={title}
        action={<span className="text-[10px] font-medium text-muted-foreground">user submissions · not official data</span>}
      />
      <p className="mb-3 max-w-3xl text-xs text-muted-foreground">
        Reviews, ratings, service-delivery proofs, complaints and comments below are written by citizens through this
        app — they are opinions and first-hand accounts, kept separate from the official OAG / CoB figures above. Every
        entry is a real submission; nothing is seeded or invented.
      </p>
      <div className="space-y-4">
        <ContributionForm scope={scope} county={county} onPosted={() => void load()} />
        {posts === null && <p className="text-xs text-muted-foreground">Loading citizen contributions…</p>}
        {posts !== null && err && <p className="text-sm text-rose-600">{err}</p>}
        {posts !== null && !err && posts.length === 0 && (
          <DataGap
            note={`No citizen submissions yet for ${scopeLabel} — posts appear only when citizens publish them; nothing here is ever invented.`}
          />
        )}
        {posts !== null && !err && posts.length > 0 && (
          <div className="space-y-3">
            {posts.map((p) => (
              <Card key={p.id} className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={cn("rounded-full px-2 py-0.5 font-medium", kindChipClass(p.kind))}>{kindLabel(p.kind)}</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{p.countyName ?? "National"}</span>
                  <span className="text-muted-foreground">· {p.author}</span>
                  <span className="text-muted-foreground">· {voiceWhen(p.createdAt)}</span>
                  {p.rating != null && <StarRating value={p.rating} />}
                </div>
                <div>
                  <p className="text-sm font-medium">{p.title}</p>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{p.body}</p>
                </div>
                <VoiceMedia post={p} />
                <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <MessageSquare className="h-3 w-3" />
                  {p.commentCount} comment{p.commentCount === 1 ? "" : "s"}
                  {p.media.length > 0 ? ` · ${p.media.length} media attachment${p.media.length === 1 ? "" : "s"}` : ""} · citizen-published
                </p>
              </Card>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
