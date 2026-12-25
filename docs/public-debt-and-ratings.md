# Public Debt and Structured Citizen Ratings

Status: implementation slice on PR #23. This document describes the current branch contract; it is not a claim that the branch has been merged or deployed.

## 1. Public Debt

### Source of truth

The first vertical slice reuses the existing typed dataset in `src/data/public-debt.ts`, generated/maintained from `kenya-county-data/data/debt/public-debt.json`, and the existing `GET /api/public-debt` endpoint. Every value must retain the source label, source URL, report date, as-of date, unit and grouping from the underlying record.

Amounts are KSh billions. Do not combine values from different `asOf` dates. Guarantees/contingent exposure are not added to central-government debt stock.

### National view-model

The UI projects the latest available stock date into:

```ts
interface NationalDebtSnapshot {
  asOf: string | null;
  totalDebtB: number | null;
  domesticDebtB: number | null;
  externalDebtB: number | null;
  guaranteedDebtB: number | null; // separate contingent exposure, never added to totalDebtB
  creditorGroups: Array<{
    group: string;
    label: string;
    amountB: number;
    source: string;
    sourceUrl: string;
    reportDate: string;
  }>;
  source: string;
  sourceUrl: string;
  reportDate: string;
  lastUpdated: string;
}
```

A missing source row maps to `null`/empty list and a visible data gap, never a computed estimate.

### County view-model

```ts
interface CountyDebtExposure {
  countyCode: number;
  countyName: string;
  available: boolean;
  amountB: number | null;
  asOf: string | null;
  source: string | null;
  sourceUrl: string | null;
  gapReason: string | null;
}
```

Current source coverage does not establish county-level debt exposure. The County page therefore says that county exposure is unavailable and separately labels the national figures as national context. It must never allocate national debt across counties or imply that national debt is county borrowing.

### UI locations

- `src/pages/Finance.tsx`: national stock, domestic/external split, guarantees kept separate, creditor groups, source bulletin and report date.
- `src/pages/County.tsx`: explicit county data gap plus national context cards with a clear non-attribution warning.

Borrowing/repayment flows, county guarantees and county exposure are not added until authoritative source rows are available and validated.

## 2. Structured Ratings

Structured ratings are a separate feature from existing Citizen Voice review posts. They are not a replacement for the existing single-score review post kind.

### Domain contract

```ts
type RatingScope = "national" | "county";
type RatingDimension =
  | "budgetTransparency"
  | "projectDelivery"
  | "serviceDelivery"
  | "responsiveness";
type RatingScore = 1 | 2 | 3 | 4 | 5;
type RatingStatus = "pending" | "published" | "rejected";

interface CreateRatingRequest {
  scope: RatingScope;
  countyCode?: number; // required for county; forbidden for national
  period: string; // YYYY-Q1 through YYYY-Q4 (calendar quarter)
  budgetTransparency: RatingScore;
  projectDelivery: RatingScore;
  serviceDelivery: RatingScore;
  responsiveness: RatingScore;
  review?: string; // max 2,000 characters
}

interface RatingSubmission {
  id: string;
  scope: RatingScope;
  countyCode: number | null;
  period: string;
  scores: Record<RatingDimension, RatingScore>;
  review: string | null;
  status: RatingStatus;
  createdAt: string;
  moderatedAt?: string;
  moderationNote?: string;
}

interface RatingDimensionAggregate {
  average: number | null;
  count: number;
  distribution: Record<RatingScore, number>;
}

interface RatingAggregate {
  scope: RatingScope;
  targetKey: string; // "national" or "county:<code>"
  period: string;
  totalReviews: number;
  dimensions: Record<RatingDimension, RatingDimensionAggregate>;
}
```

### API contract

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| POST | `/api/ratings` | Verified citizen | Submit four scores and optional text review |
| GET | `/api/ratings/aggregates?scope=...&countyCode=...&period=...` | Public | Read published-only dimension aggregates |
| GET | `/api/ratings/reviews?scope=...&countyCode=...&period=...` | Public | Read published-only review text and scores |
| GET | `/api/ratings/admin?status=pending` | Admin JWT | Load moderation queue |
| PATCH | `/api/ratings/admin/:id` | Admin JWT | Publish or reject a submission |

POST response:
```json
{
  "id": "server-generated UUID",
  "scope": "county",
  "countyCode": 32,
  "period": "2026-Q4",
  "status": "pending"
}
```

### Persistence and abuse resistance

- Migration `0015_structured_ratings.sql` creates the same logical table for SQLite and PostgreSQL.
- Database checks enforce score range 1–5, status values, target/scope consistency and unique `(target_key, reviewer_hash, period)`.
- `target_key` is non-null (`national` or `county:<code>`) to avoid SQL NULL uniqueness semantics for national submissions.
- `reviewer_hash` is HMAC-SHA256 of the verified Supabase subject using `KYG_RATING_HASH_SECRET`; raw user IDs are not persisted. Keep this secret stable across instances and deployments. It must contain at least 32 bytes.
- Calendar quarter is the reporting period. One verified account may submit once per target per quarter. The unique index, not a pre-check, is the race-safe authority.
- New submissions are `pending`. Public reviews and aggregates query only `published` rows.
- Admin moderation is protected by `AdminAuthGuard`.

### UI locations

- `src/components/Contribution.tsx`: reusable ratings form and aggregate/review panel.
- `src/pages/County.tsx`: county-scoped ratings.
- `src/pages/Voice.tsx`: national ratings.
- `src/pages/Civic.tsx`: admin moderation queue.

### Explicit follow-up gaps

The first slice supports scores and optional text only. Optional rating-media upload, a dedicated moderator event/audit table (including moderator identity), citizen edit/re-submission, and cross-quarter trend charts are not implemented. Do not expose these as available capabilities until they are built, tested and moderated safely.
