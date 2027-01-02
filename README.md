# Kenya-Eye — Kenya GovDash

Citizen-oversight dashboard for Kenya's 47 counties: budgets, absorption, audit opinions,
representatives and pending bills — non-partisan, source-cited, and transparent about data gaps
(fields not in a published source are null, never estimated).

**Stack:** React 19 + Vite + Tailwind v4 frontend (`src/`) · NestJS API (`server/`) · structured
JSON dataset (`kenya-county-data/data/`) mirrored into the database on first run and refreshed when the source-data revision changes.

## Historical election archive

The app includes a declaration-based archive for 2013, 2017 and 2022 elections. Open `#/elections` or a declaration at `#/election/<declaration-id>`. Representatives and county pages do not currently embed the archive while its validation and exposure are being reviewed. Each record links back to its gazette notice and retains printed provenance, event type and review flags.

See [docs/election-archive.md](docs/election-archive.md) for coverage, known gaps and validation. Validate the bundled dataset with `npm run data:validate:elections`.

See [docs/data-provenance-and-coverage.md](docs/data-provenance-and-coverage.md) for current officeholder sources, finance scopes, evidence tiers, refresh commands and explicit data-coverage gaps.

## Native applications

Separate fully native clients are available in [`native/`](native/README.md):

- `native/android/` — Kotlin + Android platform UI
- `native/ios/` — Swift + SwiftUI

Both reuse the existing Kenya-Eye API and data for county oversight, public debt, structured ratings/reviews, Citizen Voice, authenticated submissions, media, and admin moderation. They are not React Native, Flutter, or WebView wrappers. Native citizens use Firebase Google sign-in; see the native README for Android Studio/Xcode setup, Firebase configuration, local API addresses, and the separate admin flow.

The API has a driver-abstracted database layer (`KYG_DB_DRIVER`, see below): SQLite (sql.js WASM,
zero-config) for local dev, **embedded PostgreSQL (PGlite)** for Postgres-compatible dev/test,
and **real PostgreSQL** (`pg` driver) for production. All queries use portable `$1..$n` placeholders.

## Development

```bash
npm install                     # frontend deps
npm --prefix server install     # API deps

npm run dev                     # frontend → http://localhost:5173
npm run dev:api                 # NestJS API → http://localhost:4000 (watch mode)
```

The Vite dev server proxies `/api` → `http://localhost:4000`, so the browser only ever uses
relative URLs. The API auto-seeds the database from the JSON dataset on first run
(`npm --prefix server run seed` to rebuild explicitly).

The React app prefers live API data and **degrades gracefully** to the bundled dataset +
browser storage when the API is unreachable — it never crashes offline.

## Production

### Build & run

```bash
npm ci && npm --prefix server ci
npm run build                 # frontend → dist/ (single-file SPA)
npm run build:api             # NestJS → server/dist/
npm --prefix server run start:prod   # serves /api on PORT (default 4000)
```

Serve `dist/` from any static host/CDN; route `/api/*` to the NestJS process. The single-file
SPA build means no extra asset pipeline.

### Database

| `KYG_DB_DRIVER` | When | Notes |
| --- | --- | --- |
| `sqlite` (default) | local dev | sql.js WASM, persisted to `kenya-county-data/backend/dev.db` (override with `KYG_DB_FILE`) |
| `pglite` | dev/test with real Postgres semantics | embedded PG (WASM); `KYG_DB_FILE` = data dir (default `kenya-county-data/backend/dev.pglite`; set empty for in-memory, e.g. tests) |
| `pg` | production | set `KYG_DATABASE_URL=postgres://user:pass@host:5432/db` |

`schema.postgres.sql` is used for `pglite`/`pg`; SQLite uses `schema.sql`. The seeder is
dialect-aware and never overwrites existing reference data (it seeds only when `counties` is empty).

### Admin authentication

Admin routes (`GET/PATCH /feedback`, `GET/PATCH /whistleblower`, `GET /alerts`) are protected by
a JWT guard and the API **fails closed (503)** when auth is not configured. To enable:

```bash
npm --prefix server run set-admin-password   # prompts; writes ADMIN_PASSWORD_HASH + JWT_SECRET into .env (0600)
```

Sign in from the Admin console in the UI (or `POST /api/auth/admin-login`). Tokens expire after 12h.
Rate limits: 300 req/min global, 10/min on the login route, 20/min on public form submissions.
Public, non-PII aggregates for the UI live at `GET /api/public-stats` (counts only).

### Citizen authentication (Google sign-in)

Citizen writes — creating structured reviews, posts, comments and chat messages — require a
verified Google-backed session. Native Android and iOS apps use **Firebase Google
sign-up/sign-in** and send a Firebase ID token. The API verifies that token with
Firebase Admin and attributes the entry to the verified account; a client-supplied
`author` is ignored. The existing web client continues to use Supabase Auth, whose
tokens are verified against `SUPABASE_URL/auth/v1/user` as a backward-compatible
fallback. Unauthenticated writes return 401, and missing authentication configuration
fails closed with 503 (same pattern as the admin API). Viewing everything stays public.

For native Firebase verification, configure `FIREBASE_SERVICE_ACCOUNT` (JSON) or
`FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` on the server.
Enable the Google provider in Firebase Authentication and supply the native apps' public
client values as described in `native/README.md`; no service-account private key belongs
in either app. The existing web frontend reads `VITE_SUPABASE_URL` /
`VITE_SUPABASE_ANON_KEY`; without them it runs in demo mode (browsing works,
contribution forms stay open for local development). Enable Google in Supabase →
Authentication → Providers → Google for that web workflow.

### Environment

See `.env.example` — Firebase service-account settings for native citizen token
verification (`FIREBASE_*`), Supabase keys for the existing web frontend
(`VITE_SUPABASE_*`) and server fallback (`SUPABASE_*`), plus API settings
`PORT`, `KYG_DB_DRIVER`, `KYG_DB_FILE`, `KYG_DATABASE_URL`,
`ADMIN_PASSWORD_HASH` and `JWT_SECRET`. The legacy `GEMINI_API_KEY` is reserved
for isolated tests; public factual answers remain deterministic.
Root `.env` is loaded automatically on boot (gitignored).

### Deployment (Vercel)

The repo deploys as one Vercel project: the static SPA (`dist/`, hash router —
no fallback rewrites needed) plus two serverless functions under `api/`
(`api/index.js`, `api/[...slug].js`) that share a single Nest app per lambda
instance (`server/src/vercel.ts` → `app-factory.ts`; migrations + seeder run
once per cold start).

**Project settings.** The repo has no `vercel.json`, so these values live in the
Vercel dashboard (Project → Settings → Build & Deployment) and must match:

| Setting | Value | Why |
|---|---|---|
| Framework preset | Other (or Vite) | the SPA is built by Vite |
| Build Command | `npm ci && npm run build && npm --prefix server ci && npm --prefix server run build` | `api/*.js` import `../server/dist/vercel`, so the server must be compiled before the functions are bundled |
| Output Directory | `dist` | the single-file SPA build |
| Install Command | default | the build command installs both the root and `server/` packages itself |

If these drift from the table, the API functions can fail at import time. Check
the build log and a `/api/health` request after changing any of them.

Notes: Vercel caps request bodies at **4.5 MB**, so proof uploads in production
must stay under that (the in-app limit of 25 MB per file applies to self-hosted
deployments). `export const maxDuration = 60` gives first-boot migrations and
Gemini calls headroom.

Runtime env (project settings): `KYG_DB_DRIVER=pg` + `KYG_DATABASE_URL`
(Supabase session pooler), `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY` (voice-media Storage bucket), Firebase
`FIREBASE_SERVICE_ACCOUNT` or the three `FIREBASE_*` service-account fields for
native token verification, `JWT_SECRET`, `KYG_UPLOAD_DIR=/tmp/voice-media`,
optional `GEMINI_API_KEY`. Paystack card/Google Pay checkout additionally uses
`PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET`, and the
optional `PAYSTACK_CALLBACK_URL`; keep the secret and webhook values server-only.
The Vercel entry points preserve the signed webhook's raw body before Express
parsing. The voice uploads go to Supabase Storage (bucket `voice-media`) so
nothing depends on ephemeral lambda disks.

### Hardening already in place

- One-line access log per request (`METHOD /path -> status ms`) — query strings are never logged (they can carry PII) and control characters are escaped (log-injection mitigation)
- `helmet` response headers · CORS configurable via `KYG_CORS_ORIGIN` (default reflects any origin for dev; set an allowlist or `none` in production)
- scrypt password hashing (timing-safe compare) — no plaintext secrets anywhere
- Admin bearer tokens in `sessionStorage` (tab-scoped), never in `localStorage`
- Public feedback is write-only for the public: submissions are triaged privately by admins;
  individual submissions are never listed publicly (aggregate counts only via `/api/public-stats`)
- Whistleblower reports are ciphertext-only end to end (AES-256-GCM, RSA-OAEP wrapped key) —
  the server never sees plaintext or the private key

### Tests & CI

```bash
npx tsc --noEmit && npm run build     # frontend type-check + build
npm --prefix server run build         # API compile
npm --prefix server test              # e2e API suite (jest, throwaway SQLite)
npm --prefix server run test:smoke    # embedded-Postgres smoke test (PGlite)
```

`.github/workflows/ci.yml` runs all of the above on every push/PR to `main`.

### Data ingest — Senate roster

The Senate roster on the Senate page is **generated, not hand-edited**:

```bash
npm run data:senate        # fetch OpenSanctions ke_senate → src/data/senate-roster.ts
# offline / reproducible from the committed snapshot:
node scripts/fetch-senate.mjs --input kenya-county-data/ingestion/opensanctions/entities.ftm.json --generated-at 2026-11-23T14:38:07
```

The script verifies byte size and entity structure (133 records → 66 Person ⋈ Occupancy
joins), fails hard on any referential-integrity problem, records both the computed and
published SHA-1 in the generated provenance block, and rewrites
`src/data/senate-roster.ts`. The verified snapshot lives at
`kenya-county-data/ingestion/opensanctions/entities.ftm.json`.

Senate Hansard content is served by the API's `GET /api/hansard` proxy to the DSpace 7
REST API on `hansardsn.parliament.go.ke` (the repository sets no CORS headers; the proxy
adds an 8 s timeout and degrades to a clean HTTP 502 when the upstream is down).

### Data ingest — Budget absorption

National and county **budget absorption** (approved budget, actual expenditure, overall /
recurrent / development absorption rates) comes only from official Controller of Budget
National Government and County Governments Budget Implementation Review Reports (BIRR).
The dataset is normalised **at build time** — the browser never fetches government domains:

```bash
npm run data:absorption   # verbatim CoB extracts + finance.json → absorption dataset
```

`kenya-county-data/ingestion/treasury/fetch_cob_absorption.mjs` machine-extracts every
figure from the committed verbatim source text in
`kenya-county-data/ingestion/treasury/cob-birr-sources/` (a pattern that does not match
throws — nothing is invented or defaulted), cross-checks each published absorption rate
against actual/approved (≤ 0.6 pp of the published rounding) plus the published
development+recurrent budget splits, and writes **both** storage layers in one run:

- `kenya-county-data/data/absorption/absorption.json` — canonical storage, seeded into
  the `budget_absorption` table (schema.sql + forward migration `0002_budget_absorption`)
- `src/data/absorption.ts` — typed module imported directly by the Finance page

Every record carries `source`, `sourceUrl`, `sourceReportDate` (nullable when the underlying report publication date is not recorded) and `lastUpdated` (dataset update timestamp, never a substitute for the report date). Periods or rates the CoB has not published stay absent or `null` — never estimated.
Structural checks live in `node kenya-county-data/ingestion/validation/validate.mjs`.

### Data ingest — Tender anomalies

**Tender anomalies / procurement red flags** — entity-level records citing findings from
the Auditor-General (OAG), EACC/ODPP investigations, Public Procurement Administrative
Review Board (PPARB) decisions and PPRA non-compliance reports. The dataset is normalised
**at build time** — the browser never fetches government domains:

```bash
npm run data:tender-anomalies   # verbatim official-source extracts → tender-anomalies dataset
```

`kenya-county-data/ingestion/tender-anomalies/fetch_tender_anomalies.mjs` reads the
committed verbatim source extracts in `kenya-county-data/ingestion/tender-anomalies/sources/`
and asserts every amount and tender reference against them with an exact-figure regex
(a pattern that does not match throws — nothing is invented or defaulted), validates
anomaly-type/status enums, county-entity resolution against the county master list and
reporting-date formats, and writes **both** storage layers in one run:

- `kenya-county-data/data/tender-anomalies/tender-anomalies.json` — canonical storage,
  seeded into the `tender_anomalies` table (schema.sql + forward migration
  `0003_tender_anomalies`)
- `src/data/tender-anomalies.ts` — typed module imported directly by the Civic page

Every record carries `entity` (MDA or county), `tenderReference` (null when the source
states none), `anomalyType`, `amountKes` (null when no KES figure is stated), `status`
(`under_investigation` / `charged` / `resolved` / `flagged_in_audit`), `reportingDate`,
`source`, `sourceUrl` and `lastUpdated`. Filter at runtime via
`GET /api/tender-anomalies?type=&status=&q=&entity=` or the Tender Anomalies panel on
the Civic page. Structural checks live in `node kenya-county-data/ingestion/validation/validate.mjs`.

### Data ingest — CECM roster

**County Executive Committee Members (CECMs)** — name, portfolio/department and county as
published by official county government listings. Ingested **at build time** — the browser
never fetches county or government domains:

```bash
npm run data:cecm   # verbatim county-site extracts → cecm dataset
```

`kenya-county-data/ingestion/cecm/fetch_cecm.mjs` reads the committed verbatim extracts in
`kenya-county-data/ingestion/cecm/sources/` and asserts every name and portfolio against
them with an exact-substring check (a missing name or portfolio throws — nothing is
invented or defaulted), validates each county against the county master list, and writes
**both** storage layers in one run:

- `kenya-county-data/data/cecm/cecm.json` — canonical storage, seeded into the
  `cecm_records` table (schema.sql + forward migration `0004_cecm_records`)
- `src/data/cecm.ts` — typed module imported directly by the Reps page (CECMs category)

Every record carries `county`, `name` (exactly as published, honorifics included),
`portfolio` (verbatim, including acting designations), `appointmentDate` (null unless the
cited extract states an appointment or last-reassignment date), `source`, `sourceUrl` and
`lastUpdated`. Counties with no retrieved official listing are absent — never filled with
placeholders. Filter at runtime via `GET /api/cecm?county=&q=` or the CECMs category on
the Representatives page. Structural checks live in
`node kenya-county-data/ingestion/validation/validate.mjs`.

### Citizen Voice (public UGC)

`/voice` — citizens publish **service-delivery proofs** (photos/videos) and
**complaints** scoped to a county or national, comment on posts, and chat in
`national` / `county:<code>` channels. This is runtime user content, not a
dataset: **nothing is seeded and nothing is invented** — tables start empty and
every row comes from a real submission.

- `POST /api/voice/posts` (multipart: `kind`, `scope`, `county`/`countyCode`,
  `title`, `body`, `rating?` for reviews, up to 6 `media` files) — **requires a
  signed-in Google session** (Bearer token; the author comes from the account,
  not the request); service proofs require at least one file; files are validated
  by **magic bytes** (JPEG/PNG/WebP, MP4/WebM), stored under
  `server/uploads/voice/` (gitignored) with a generated UUID name — and pushed
  to the Supabase Storage `voice-media` bucket when configured — then served
  back via `GET /api/voice/media/:file` (or the public Storage URL) with Range
  support for video.
- `GET /api/voice/posts?kind=&scope=&county=&q=` · `GET /api/voice/posts/:id` ·
  `POST /api/voice/posts/:id/comments` (one reply level).
- `GET/POST /api/voice/chat?channel=` — REST polling (no WebSocket dependency;
  deploys behind any HTTP proxy).
- Moderation: public reads only return `published` rows; admins list and hide
  posts/comments/messages through `GET /api/voice/admin/*` + `PATCH
  /api/voice/{posts,comments,chat}/:id` (admin bearer, same as `/api/feedback`).
- Schema: `citizen_posts`, `citizen_post_media`, `citizen_comments`,
  `citizen_chat_messages` (squashed schema + migration `0005_citizen_voice`).

The UI lives at `/voice` (Citizen Voice): Feed, Complaints and Chat tabs reusing
the established pills/list/filter patterns. Structural checks are covered by the
jest e2e suite and the Postgres smoke test.

### Source archive (PDFs + videos)

The verbatim extracts and the app both cite official sources — PDF reports
(OAG Green Books, CoB BIRRs, county audit papers) **and videos** (Parliament
of Kenya sittings/explainers, county-assembly proceedings). They are archived
locally at build time — the browser never downloads them:

```bash
npm run sources:fetch           # download every cited source not yet archived
node scripts/download-sources.mjs --dry-run    # print the plan, fetch nothing
node scripts/download-sources.mjs --self-test  # offline e2e proof (local fixture server)
```

Discovery is automatic: every archivable `# url:` header (`.pdf`/`.mp4`/
`.webm`/`.mkv` or a YouTube/Vimeo page) under
`kenya-county-data/ingestion/**/sources/*.txt` plus the explicit entries in
`kenya-county-data/sources/sources_manifest.json` (sources cited in code
arrays such as the Reports & Portals list, plus curated video sources),
deduplicated by URL. Each download must pass an HTTP check, a per-entry byte
cap (200 MB default, 512 MB ceiling via `maxBytes`) and magic bytes —
`%PDF-` for pdf, EBML or `ftyp` for video — so an HTML error page is never
archived. Files land in `kenya-county-data/sources/media/<id>.<ext>`
(gitignored) with a `<id>.<ext>.meta.json` sidecar recording url, kind,
sha256, bytes and provenance; already-verified files are skipped unless
`--force`. Exit code is non-zero if any source fails.

**YouTube/Vimeo** entries run through [yt-dlp](https://github.com/yt-dlp/yt-dlp)
(`pip install yt-dlp`) — single-file progressive format up to `maxHeight`
(default 480p), never playlists or live streams; a missing binary fails those
entries with an install hint. The seeded video sources (Parliament of Kenya
official channel ×3, Kericho pending-bills proceedings ×1) carry per-entry
`maxBytes`/`maxHeight` tuned to their runtime.

**Integrity pins.** A manifest entry may carry `sha256`, enforced on every
download *and* on skip (a stale or tampered archive file is re-downloaded; a
content mismatch fails the run). `node scripts/download-sources.mjs
--update-pins` writes the verified hash of every successful fetch back into
the manifest — the **Sources archive workflow**
(`.github/workflows/sources-archive.yml`, **daily** 03:17 UTC + manual
dispatch) runs exactly that on a runner with real egress (installing yt-dlp
first), commits refreshed pins, and uploads the fetched archive as a
90-day `source-archive` artifact. PR CI only runs the offline `--self-test`
(fixture HTTP server), so required checks stay deterministic.

**Consumed by the app.** `GET /api/sources/media` lists the archive with
provenance and `kind`; `GET /api/sources/media/:id` serves the bytes as
`application/pdf` or `video/*` (slug-validated ids, `nosniff`; the legacy
`/api/sources/pdfs` routes remain as aliases). The Reports & Portals cards
show a `local copy` chip next to any source that exists in the local archive —
without one, they keep linking to the official host as before.

### Backups

```bash
npm --prefix server run db:backup   # timestamped copy of dev.db → server/backups/ (integrity-checked, keeps last 10)
```

For production Postgres use `pg_dump "$KYG_DATABASE_URL" | gzip > backups/govdash-$(date -u +%Y%m%dT%H%M%SZ).sql.gz`.

### Dependency advisories

`npm audit` is clean on the frontend. On the server only the `@nestjs/core` log-injection
advisory (GHSA-36xv-jgw5-4q75, moderate) remains — it has no fix on the Nest 10 line (fixed in
Nest 12) and is mitigated by the sanitized access log above. Remaining transitive advisories are
pinned via `overrides` in `server/package.json` (body-parser, multer, qs, file-type, glob, minimatch).

### Observability

- **Structured logs** — every request and Nest lifecycle event is one JSON line on stdout:
  `{"ts":"…","level":"info","msg":"http","event":"http","trace_id":"…","span_id":"…","request_id":"…","method":"GET","path":"/api/counties/11","route":"/api/counties/:code","status":200,"ms":7.8}`.
  Query strings are never logged (PII) and paths stay control-char-escaped
  (log-injection mitigation). `KYG_LOG_FORMAT=text` switches back to plain lines.
- **Trace context** — incoming W3C `traceparent` is honored (trace/span ids land in every
  log line), otherwise ids are generated; responses echo `x-request-id` for correlation.
  Logs are directly scrapable into an OTel collector without code changes.
- **Prometheus metrics** — `GET /api/metrics` exposes `http_requests_total{method,route,status}`,
  `http_request_duration_seconds` histogram (route *patterns*, never raw URLs) and the
  prom-client process/event-loop/GC defaults. Health/metrics probes are excluded from both
  logs and counters. Set `KYG_METRICS_TOKEN` to require a Bearer token on the endpoint.

```bash
curl -s http://localhost:4000/api/metrics | head        # Prometheus text exposition
```

```yaml
# prometheus.yml scrape target (production)
scrape_configs:
  - job_name: kenya-eye-api
    metrics_path: /api/metrics
    static_configs: [{ targets: ["api:4000"] }]
```

### Portraits

`public/reps/` holds portrait photos for the 143 elected heads (47 governors, 47 senators, 47
woman representatives, the President and the Deputy President). Each was found via web image
search and accepted only after the source page title matched the person and role;
`public/reps/sources.json` records the manifest, method and source pool. All other
representatives fall back to the initials avatar. Photos are served from this origin — if a
portrait looks wrong for someone, replace the file named after their id and open a PR.

## API (selected routes — all under `/api`)

| Route | Description |
| --- | --- |
| `GET /health` | service + DB status, engine dialect, county count |
| `GET /counties?limit=&offset=&countyCode=` · `GET /counties/:code?limit=&offset=` | list / one county (+ current representatives) |
| `GET /counties/:code/:domain` | per-county domain rows (health, finance, projects, …) |
| `GET /finance?county=&fy=&format=csv` | national + county finance snapshots, CSV export |
| `GET /devolution` · `GET /reports` | devolution history & FY report portal index |
| `GET /representatives?q=&type=&countyCode=&limit=&offset=` | current roster search (senators / governors / women-reps) |
| `GET /historical-officeholders?q=&level=&countyCode=&limit=&offset=` | separate former-officeholder read model |
| `GET /search?q=&countyCode=&limit=&offset=` | current counties + people + finance |
| `GET /hansard?q=&page=&size=` | Senate Hansard search via DSpace proxy (8 s timeout, graceful 502) |
| `GET /cbk/feed?category=&limit=` | Official CBK posts, queried one category at a time with per-category empty/error results |
| `GET /cbk/exchange-rates` | CBK daily KES exchange-rate table via the same fixed-origin, 8 s timeout proxy |
| `GET /govdash/activity?limit=` | Public Kenya GovDash dashboard feeds, with an explicitly marked public-commit fallback (never private/admin activity) |
| `GET /budget-absorption?level=&fy=&period=&county=` | CoB BIRR budget absorption (national + county, all published periods) |
| `GET /tender-anomalies?type=&status=&q=&entity=` | Tender anomalies / procurement red flags (OAG, EACC/ODPP, PPARB, PPRA citations) |
| `GET /cecm?county=&q=` | Sourced CECM roster — County Executive Committee Members from official county listings |
| `GET /voice/posts?kind=&scope=&county=&q=` | Citizen Voice feed — service-delivery proofs & complaints (county or national, with media) |
| `GET /voice/chat?channel=` | Citizen Voice chat channels (`national` or `county:<code>`), polled by the UI |
| `GET /public-stats` | public, non-PII counts (counties, reps, submissions) |
| `POST /auth/admin-login` | admin sign-in → 12h JWT (rate-limited) |
| `POST /feedback` | public feedback submission (write-only for the public) |
| `GET /feedback` · `PATCH /feedback/:id` | admin triage (JWT required) |
| `POST /whistleblower` · `GET /whistleblower/status?ticket=` | encrypted report submit + public status lookup |
| `GET /whistleblower` · `PATCH /whistleblower/:id` | admin review/triage (JWT required) |
| `POST /alerts` · `GET /alerts` | public alert subscribe · admin list (JWT required, emails are PII) |
| `POST /supporter/stk-push` · `GET /supporter/status` | authenticated M-Pesa Supporter initiation and private status |
| `POST /supporter/mpesa/callback` | Daraja callback; activation also requires STK Query verification |
| `POST /supporter/paystack/initialize` · `POST /supporter/paystack/verify` | authenticated Paystack card/Google Pay checkout and server-side verification |
| `POST /supporter/paystack/webhook` | signed Paystack events; activation still requires transaction verification |
| `GET /supporter/admin` | owner-only fund balances and active subscriptions |

The current representative/county list routes accept `limit` (1–500), `offset` (0–100000), and
`countyCode` (1–47; a county name is also accepted as `county`). Search text is limited to 200
characters. `/representatives` and `/counties` retain their array responses and return
`X-Total-Count`, `X-Limit`, and `X-Offset` headers. `/search` retains its `counties`, `people`, and
`finance` arrays and adds per-group totals under `pagination`. `/historical-officeholders` returns
`{ items, total, limit, offset }`; it never feeds the current roster, search people, or representative
statistics.

See [Supporter subscriptions](docs/supporter-subscriptions.md) for M-Pesa and Paystack plan prices, entitlement limits, configuration, and payment-state rules.

## Verify

```bash
curl http://localhost:4000/api/health
curl http://localhost:5173/api/health     # through the Vite proxy
```

See `kenya-county-data/README.md` for the dataset layout, ingestion pipelines and validation,
and `LICENSE` for licensing.
