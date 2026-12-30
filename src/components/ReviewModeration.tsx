import { useCallback, useEffect, useState } from "react";
import { api, ApiError, REVIEW_DIMENSIONS, type ReviewStatus, type ServiceReview } from "../lib/api";
import { Card, DataGap, SectionTitle } from "./ui";
import { StarRating, VoiceMedia, voiceWhen } from "./Contribution";

const statusLabel: Record<ReviewStatus, string> = {
  pending: "Pending moderation",
  published: "Published",
  hidden: "Hidden",
};

/** Pending/hidden media needs an authenticated fetch because img/video tags
 * cannot send the admin bearer header. Object URLs are revoked on cleanup. */
function ProtectedMedia({ review }: { review: ServiceReview }) {
  const [media, setMedia] = useState<ServiceReview["media"]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    const objectUrls: string[] = [];
    Promise.all(
      review.media.map(async (item) => {
        const blob = await api.fetchMedia(item.url);
        const url = URL.createObjectURL(blob);
        objectUrls.push(url);
        return { ...item, url };
      }),
    )
      .then((items) => {
        if (!alive) {
          objectUrls.forEach((url) => URL.revokeObjectURL(url));
          return;
        }
        setMedia(items);
        setErr("");
      })
      .catch((error: unknown) => {
        if (alive) setErr(error instanceof ApiError ? error.message : "Could not load protected media.");
      });
    return () => {
      alive = false;
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [review.id, review.status, review.media]);

  if (review.media.length === 0) return null;
  if (err) return <p className="mt-2 text-xs text-rose-600">{err}</p>;
  if (media.length === 0) return <p className="mt-2 text-xs text-muted-foreground">Loading protected media…</p>;
  return <VoiceMedia post={{ title: review.title, media }} />;
}

function ModerationMedia({ review }: { review: ServiceReview }) {
  return review.status === "published" ? <VoiceMedia post={review} /> : <ProtectedMedia review={review} />;
}

/** Admin-only moderation list for the separate structured review tables. */
export function ReviewModeration() {
  const [status, setStatus] = useState<ReviewStatus | "all">("all");
  const [reviews, setReviews] = useState<ServiceReview[] | null>(null);
  const [err, setErr] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    return api
      .listAdminReviews(status === "all" ? undefined : status)
      .then((rows) => {
        setReviews(rows);
        setErr("");
      })
      .catch((error: unknown) => {
        setReviews([]);
        setErr(error instanceof ApiError ? error.message : "Could not load reviews for moderation.");
      });
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (id: string, next: ReviewStatus) => {
    setBusyId(id);
    setErr("");
    try {
      await api.setReviewStatus(id, next);
      await load();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : "Could not update review moderation.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle kicker="Structured UGC" title="Ratings & Reviews moderation" />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Status
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as ReviewStatus | "all")}
            className="h-9 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          >
            <option value="all">All statuses</option>
            <option value="pending">Pending</option>
            <option value="published">Published</option>
            <option value="hidden">Hidden</option>
          </select>
        </label>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Publishing makes a review visible and includes it in aggregates. Hiding removes it from public feeds and aggregates; returning it to
        pending keeps it private.
      </p>
      {err && <p className="mt-3 text-sm text-rose-600">{err}</p>}
      {reviews === null && !err && <p className="mt-4 text-xs text-muted-foreground">Loading moderation queue…</p>}
      {reviews !== null && !err && reviews.length === 0 && (
        <div className="mt-4"><DataGap note="No structured reviews match this moderation filter." /></div>
      )}
      <div className="mt-4 space-y-3">
        {reviews?.map((review) => (
          <article key={review.id} className="rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{review.countyName ?? "National"}</span>
                  <span className="text-muted-foreground">· {review.author}</span>
                  <span className="text-muted-foreground">· {voiceWhen(review.createdAt)}</span>
                </div>
                <h3 className="mt-2 font-display text-lg">{review.title}</h3>
              </div>
              <span className="rounded-full border border-border px-2 py-0.5 text-[11px]">{statusLabel[review.status]}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{review.body}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {REVIEW_DIMENSIONS.filter((dimension) => review.ratings[dimension.id] != null).map((dimension) => (
                <span key={dimension.id} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                  {dimension.label}: {review.ratings[dimension.id]}/5
                </span>
              ))}
              {review.averageRating != null && <StarRating value={review.averageRating} label="Review average" />}
            </div>
            <ModerationMedia review={review} />
            <div className="mt-4 flex flex-wrap gap-2">
              {(["pending", "published", "hidden"] as const).map((next) => (
                <button
                  key={next}
                  type="button"
                  disabled={busyId === review.id || review.status === next}
                  onClick={() => void changeStatus(review.id, next)}
                  className={`rounded-full border px-3 py-1 text-xs disabled:opacity-40 ${
                    review.status === next ? "border-ke-green bg-ke-green text-white" : "border-border hover:bg-muted"
                  }`}
                >
                  {busyId === review.id ? "Updating…" : next === "published" ? "Publish" : next === "hidden" ? "Hide" : "Return to pending"}
                </button>
              ))}
              <span className="self-center font-mono text-[10px] text-muted-foreground">{review.id}</span>
            </div>
          </article>
        ))}
      </div>
    </Card>
  );
}
