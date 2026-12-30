import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Send, X } from "lucide-react";
import { COUNTIES } from "../data/counties";
import {
  api,
  ApiError,
  REVIEW_DIMENSIONS,
  type ReviewDimension,
  type ServiceReview,
  type ServiceReviewAggregate,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { useRouter } from "../lib/router";
import { useSupporterMediaLimits } from "../lib/supporter";
import { cn } from "../utils/cn";
import { Card, DataGap, SectionTitle } from "./ui";
import {
  loadVoiceName,
  saveVoiceName,
  StarRating,
  VoiceMedia,
  VOICE_ACCEPT,
  VOICE_ACCEPT_LABEL,
  voiceWhen,
} from "./Contribution";

const emptyRatings = (): Record<ReviewDimension, number | null> => ({
  serviceQuality: null,
  transparency: null,
  responsiveness: null,
  valueForMoney: null,
});

function formatAverage(value: number | null): string {
  return value == null ? "N/A" : `${value.toFixed(2)} / 5`;
}

export interface ReviewFormProps {
  scope: "national" | "county";
  county?: string;
  allowScopeToggle?: boolean;
  onSubmitted?: (review: ServiceReview) => void;
}

/** Authenticated, moderated review composer. Scores are optional individually,
 * but at least one dimension is required; media is optional for every review. */
export function ReviewForm({ scope: scopeProp, county: countyProp, allowScopeToggle = false, onSubmitted }: ReviewFormProps) {
  const { user, demoMode, signIn, error: authError } = useAuth();
  const [scope, setScope] = useState<"national" | "county">(scopeProp);
  const [county, setCounty] = useState(countyProp ?? "Nairobi City");
  const [ratings, setRatings] = useState<Record<ReviewDimension, number | null>>(emptyRatings);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [author, setAuthor] = useState(loadVoiceName);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaLimits = useSupporterMediaLimits();

  const chip = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1 text-sm font-medium transition",
      active
        ? "border-ke-green bg-ke-green text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
        : "border-border bg-card text-muted-foreground hover:bg-muted",
    );

  const selectFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    setErr("");
    if (picked.length + files.length > mediaLimits.files) {
      setErr(`At most ${mediaLimits.files} media files per review.`);
      return;
    }
    for (const file of picked) {
      if (file.size > mediaLimits.fileBytes) {
        setErr(`"${file.name}" is larger than ${mediaLimits.fileBytes / (1024 * 1024)} MiB.`);
        return;
      }
      if (!VOICE_ACCEPT.split(",").includes(file.type)) {
        setErr(`"${file.name}" is not an accepted type — ${VOICE_ACCEPT_LABEL}.`);
        return;
      }
    }
    const totalBytes = [...files, ...picked].reduce((sum, file) => sum + file.size, 0);
    if (totalBytes > mediaLimits.totalBytes) {
      setErr(`Combined media size must not exceed ${mediaLimits.totalBytes / (1024 * 1024)} MiB.`);
      return;
    }
    setFiles((previous) => [...previous, ...picked]);
    event.target.value = "";
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setErr("");
    setReceipt(null);
    try {
      const supplied = Object.values(ratings).filter((score): score is number => score != null);
      if (supplied.length === 0) {
        setErr("Choose at least one dimension rating from 1 to 5.");
        setBusy(false);
        return;
      }
      const targetScope = allowScopeToggle ? scope : scopeProp;
      const targetCounty = allowScopeToggle ? county : countyProp ?? county;
      const fd = new FormData();
      fd.set("scope", targetScope);
      if (targetScope === "county") fd.set("county", targetCounty);
      fd.set("title", title.trim());
      fd.set("body", body.trim());
      for (const dimension of REVIEW_DIMENSIONS) {
        const score = ratings[dimension.id];
        if (score != null) fd.set(dimension.id, String(score));
      }
      const name = author.trim();
      if (name) fd.set("author", name);
      for (const file of files) fd.append("media", file);
      const review = await api.createReview(fd);
      if (name) saveVoiceName(name);
      setReceipt(review.id);
      setTitle("");
      setBody("");
      setRatings(emptyRatings());
      setFiles([]);
      if (fileInputRef.current) fileInputRef.current.value = "";
      onSubmitted?.(review);
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : "Could not submit the review.");
    } finally {
      setBusy(false);
    }
  };

  if (!user && !demoMode) {
    return (
      <Card className="p-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Structured review</p>
        <p className="mt-2 text-sm font-medium">Sign in with Google to write a moderated review</p>
        <p className="mt-2 text-xs text-muted-foreground">
          Your account provides attribution. Reviews start pending and are not included in public aggregates until an admin publishes them.
        </p>
        <button
          type="button"
          onClick={() => void signIn()}
          className="mt-3 inline-flex h-10 items-center rounded-xl bg-ke-black px-4 text-sm text-white dark:bg-primary dark:text-primary-foreground"
        >
          Sign in with Google
        </button>
        {authError && <p className="mt-2 text-sm text-rose-600">{authError}</p>}
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ke-red">Ratings & Reviews</p>
          <p className="mt-1 text-sm font-medium">Write a structured review with dimension scores</p>
        </div>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">moderated · pending first</span>
      </div>
      <form onSubmit={submit} className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {allowScopeToggle && (
            <>
              {(["national", "county"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)} className={chip(scope === id)}>
                  {id === "national" ? "National" : "County"}
                </button>
              ))}
              {scope === "county" && (
                <select
                  value={county}
                  onChange={(event) => setCounty(event.target.value)}
                  className="h-9 rounded-full border border-border bg-card px-3 text-sm"
                  aria-label="County for this review"
                >
                  {COUNTIES.map((item) => (
                    <option key={item.code}>{item.name}</option>
                  ))}
                </select>
              )}
            </>
          )}
          {!allowScopeToggle && (
            <span className="text-xs text-muted-foreground">Scope: {scopeProp === "county" ? countyProp ?? "this county" : "National"}</span>
          )}
        </div>

        <fieldset className="rounded-xl border border-border p-3">
          <legend className="px-1 text-sm font-medium">Dimension scores</legend>
          <p className="mb-3 text-xs text-muted-foreground">Optional individually; choose at least one. Each score is from 1 to 5.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {REVIEW_DIMENSIONS.map((dimension) => (
              <div key={dimension.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2">
                <span className="text-sm">{dimension.label}</span>
                <div className="flex items-center gap-2">
                  <StarRating
                    value={ratings[dimension.id]}
                    onChange={(value) => setRatings((previous) => ({ ...previous, [dimension.id]: value }))}
                    label={dimension.label}
                  />
                  {ratings[dimension.id] != null && (
                    <button
                      type="button"
                      aria-label={`Clear ${dimension.label} score`}
                      onClick={() => setRatings((previous) => ({ ...previous, [dimension.id]: null }))}
                      className="rounded p-1 text-muted-foreground hover:bg-background"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2">
          <label htmlFor="review-title" className="text-sm font-medium">Review title</label>
          <input
            id="review-title"
            required
            maxLength={140}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="What are you reviewing?"
            className="h-10 rounded-xl border border-border bg-background px-3"
          />
        </div>
        <div className="grid gap-2">
          <label htmlFor="review-body" className="text-sm font-medium">Written review</label>
          <textarea
            id="review-body"
            required
            maxLength={4000}
            rows={5}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder="Describe your experience, including what worked and what did not…"
            className="rounded-xl border border-border bg-background px-3 py-2"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {user ? (
            <p className="flex h-10 min-w-0 items-center gap-1.5 rounded-xl border border-border bg-muted px-3 text-xs text-muted-foreground">
              Posting as <strong className="min-w-0 truncate font-medium text-foreground">{user.displayName}</strong>
            </p>
          ) : (
            <input
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              maxLength={60}
              placeholder="Display name (optional)"
              aria-label="Review display name"
              className="h-10 rounded-xl border border-border bg-background px-3"
            />
          )}
          <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background px-3 text-sm text-muted-foreground hover:bg-muted">
            <input ref={fileInputRef} type="file" multiple accept={VOICE_ACCEPT} onChange={selectFiles} className="hidden" />
            Add optional photos or videos ({files.length}/{mediaLimits.files})
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          {VOICE_ACCEPT_LABEL} · max {mediaLimits.files} files, {mediaLimits.fileBytes / (1024 * 1024)} MiB each · {mediaLimits.totalBytes / (1024 * 1024)} MiB total. Media is optional for written reviews.
        </p>
        {files.length > 0 && (
          <ul className="grid gap-1">
            {files.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="text-muted-foreground">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFiles((previous) => previous.filter((_, indexToRemove) => indexToRemove !== index))}
                  className="rounded p-0.5 hover:bg-muted"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {err && <p className="text-sm text-rose-600">{err}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button
            disabled={busy}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-ke-green px-4 text-sm font-medium text-white disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
          >
            <Send className="h-4 w-4" /> {busy ? "Submitting…" : "Submit for moderation"}
          </button>
          {receipt && (
            <span className="text-xs text-emerald-700 dark:text-emerald-300">
              Submitted for moderation — not public yet. Reference: <strong className="font-mono">{receipt}</strong>
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Pending and hidden reviews are excluded from public feeds and aggregates.</p>
      </form>
    </Card>
  );
}

export interface RatingsSectionProps {
  scope?: "national" | "county" | "all";
  county?: string;
  title?: string;
  limit?: number;
  showOpenLink?: boolean;
}

/** Published aggregate + recent reviews, embedded on National and County pages. */
export function RatingsSection({
  scope = "all",
  county,
  title = "Ratings & Reviews",
  limit = 3,
  showOpenLink = true,
}: RatingsSectionProps) {
  const { navigate } = useRouter();
  const [reviews, setReviews] = useState<ServiceReview[] | null>(null);
  const [aggregate, setAggregate] = useState<ServiceReviewAggregate | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => {
    const params = {
      scope: scope === "all" ? undefined : scope,
      county: scope === "national" ? undefined : county,
      limit,
    };
    return Promise.all([api.listReviews(params), api.getReviewAggregate(params)])
      .then(([feed, totals]) => {
        setReviews(feed.items);
        setAggregate(totals);
        setErr("");
      })
      .catch((error: unknown) => {
        setReviews([]);
        setAggregate(null);
        setErr(error instanceof ApiError ? error.message : "Could not load ratings and reviews.");
      });
  }, [scope, county, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const scopeLabel =
    scope === "national" ? "the National view" : county ? county : scope === "county" ? "this county" : "all scopes";
  const openRatings = () =>
    navigate(
      "ratings",
      {},
      scope === "all" ? {} : scope === "county" && county ? { scope, county } : { scope },
    );

  return (
    <section aria-label={title} className="space-y-4">
      <SectionTitle
        kicker="Ratings & Reviews · citizen submitted"
        title={title}
        action={
          showOpenLink ? (
            <button type="button" onClick={openRatings} className="text-xs font-medium text-ke-green underline dark:text-primary">
              Open Ratings & Reviews
            </button>
          ) : undefined
        }
      />
      <p className="max-w-3xl text-xs text-muted-foreground">
        Written reviews and multi-dimension scores are citizen opinions, separate from free-form Citizen Voice and from official OAG / CoB
        figures. Only published reviews appear below; pending and hidden submissions are excluded from every aggregate.
      </p>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium">Published review aggregate</p>
          {aggregate && <span className="text-xs text-muted-foreground">{aggregate.reviewCount} published review{aggregate.reviewCount === 1 ? "" : "s"}</span>}
        </div>
        {aggregate === null && !err && <p className="mt-3 text-xs text-muted-foreground">Loading published aggregates…</p>}
        {aggregate && aggregate.reviewCount === 0 && (
          <div className="mt-3">
            <DataGap note={`No published reviews for ${scopeLabel} yet. Pending submissions are not included; nothing is estimated.`} />
          </div>
        )}
        {aggregate && aggregate.reviewCount > 0 && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl bg-muted/40 p-3">
              <div>
                <p className="text-xs text-muted-foreground">Overall average across supplied dimension scores</p>
                <p className="mt-1 font-display text-2xl text-ke-green">{formatAverage(aggregate.overallAverage)}</p>
              </div>
              <p className="text-xs text-muted-foreground">{aggregate.ratingCount} dimension score{aggregate.ratingCount === 1 ? "" : "s"}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {REVIEW_DIMENSIONS.map((dimension) => {
                const value = aggregate.dimensions?.[dimension.id] ?? { average: null, count: 0 };
                return (
                  <div key={dimension.id} className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted-foreground">{dimension.label}</p>
                    <p className="mt-1 font-display text-xl">{value.average == null ? "No scores" : formatAverage(value.average)}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{value.count} review{value.count === 1 ? "" : "s"}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <p className="mt-3 text-[11px] text-muted-foreground">Averages are calculated from published citizen scores, not official statistics.</p>
      </Card>

      {err && <p className="text-sm text-rose-600">{err}</p>}
      {reviews === null && !err && <p className="text-xs text-muted-foreground">Loading recent published reviews…</p>}
      {reviews !== null && !err && reviews.length === 0 && (
        <DataGap note={`No recent published reviews for ${scopeLabel}. Write one above or open the full Ratings & Reviews page.`} />
      )}
      {reviews !== null && !err && reviews.length > 0 && (
        <div className="space-y-3">
          {reviews.map((review) => (
            <Card key={review.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{review.countyName ?? "National"}</span>
                <span className="text-muted-foreground">· {review.author}</span>
                <span className="text-muted-foreground">· {voiceWhen(review.createdAt)}</span>
                {review.averageRating != null && <StarRating value={review.averageRating} label="Review average" />}
              </div>
              <div>
                <h3 className="font-display text-lg leading-snug">{review.title}</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {REVIEW_DIMENSIONS.filter((dimension) => review.ratings[dimension.id] != null).map((dimension) => (
                    <span key={dimension.id} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                      {dimension.label}: {review.ratings[dimension.id]}/5
                    </span>
                  ))}
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{review.body}</p>
              </div>
              <VoiceMedia post={review} />
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
