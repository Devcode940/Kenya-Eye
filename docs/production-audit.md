# Kenya-Eye — Production-Grade Audit Report

**Branch:** `arena/511fdee6-kenya-eye` · **Base:** `f9472ba7` · **Audited:** 2026-11-06 (sandbox clock in command outputs: 2026-12-21)
**Method:** file-by-file inventory, anti-pattern greps, live curl battery against the running API, direct DB inspection, test-suite runs. Every result below is an actual command output.

> **Status update (2027-01-01).** This is a dated snapshot. Items below that
> were later resolved are marked **[Resolved …]** with the repository state they
> refer to. Older findings are kept for history. Where a section still describes
> the pre-fix state, the correction is stated inline.

---

## 1. Architecture Overview (as-built)

```
Browser ──► Vite dev server :5173 (single-file SPA build → dist/)
                │ proxy /api
                ▼
         NestJS API :4000 (helmet, ValidationPipe, throttler, sanitized request logger)
                │  KYG_DB_DRIVER
    ┌───────────┼───────────────┐
    ▼           ▼               ▼
 sqlite      pglite          pg
 (sql.js WASM,        (embedded Postgres,   (production Postgres,
  dev.db file)         real PG engine)        KYG_DATABASE_URL)
    └── schema.sql ──┘          └── schema.postgres.sql ──┘
                ▲
         seeder.ts (seeds only when `counties` empty; dialect-aware)
```

- **Frontend:** React 19 + Tailwind + Vite 7 (single-file), custom router, Supabase Google sign-in (`src/lib/supabase.ts`) with a demo-mode fallback when `VITE_SUPABASE_*` is unset. **[Resolved]** The earlier `src/lib/firebase.ts` no longer exists. Firebase Admin runs only on the server, to verify native-app ID tokens.
- **API:** NestJS 10 (runtime pinned to v10 per project constraint), JWT admin auth (scrypt hash), rate limits (`@nestjs/throttler`), CORS via `KYG_CORS_ORIGIN`.
- **Data:** 47 counties, 613 representatives, 7 domain tables × 47 rows, finance snapshots — real dataset from `kenya-county-data/`.

## 2. Prerequisites (what the audit ran on)

- Node v22.22.3, npm workspaces at repo root and `server/`.
- Live processes: Vite `:5173`, Nest API `:4000` (both running during the audit).
- **No Docker binary in this sandbox** (`docker: command not found`) — container artifacts cannot be booted here; this is recorded as a verification limitation, not assumed working.

## 3. Complete Implementation — file-by-file findings

### 3.1 Anti-pattern sweep (mandate §"Strictly Forbidden")

| Check | Command | Result |
|---|---|---|
| `TODO/FIXME/XXX/HACK` | `grep -rniE "TODO\|FIXME\|XXX\|HACK" src server/src server/test server/scripts scripts .github` | **0 hits** (only match: a UI `placeholder="WB-XXXXXXXX"` input hint) |
| `mock/fake/placeholder/lorem/dummy/stub` in logic | `grep -rniE "\b(mock\|fake\|placeholder\|lorem\|dummy\|stub)\b" src server/src …` | **0 logic hits** — all matches are HTML `placeholder=` attributes; one comment in `server/src/main.ts:41` explains log-injection mitigation |
| `sample` wording | `grep -rniE "\bsample\b" src server/src` | 1 hit: `Home.tsx:63` StatCard label *"Pending bills (sample)"* — honest UI copy (counties with published CoB data), not fake data |
| Empty catch blocks | `grep -rnE "catch\s*\([^)]*\)\s*\{\s*\}" src server/src server/test scripts` | **0 hits** |
| `println` | `grep -rn "println" src server/src` | **0 hits** |
| Hardcoded credentials | `grep -rniE "(password\|secret\|api[_-]?key\|token)\s*[:=]\s*['\"][^'\"]{6,}['\"]"` excluding env reads | 1 hit: doc comment example `ADMIN_PASSWORD='s3cret!'` in `set-admin-password.mjs:7` (usage example, not a live credential) |
| `changeme/xxx` unresolved config | `grep -rniE "changeme\|change-me\|\bxxx\b" src server .env.example README.md` | **0 hits** |
| Secrets committed | `.env` is `0600`, listed in `.gitignore`; README references only `set-admin-password` flow — **no password/secret values in README** (verified by grep) |

**Verdict:** no forbidden anti-patterns in shipped code.

### 3.2 Real data & persistence (mandate §1)

Direct inspection of `kenya-county-data/backend/dev.db` via sql.js:

```
counties: 47          representatives: 613   (County 571 + Constituency 42)
finance_snapshots: 38 national_finance: 4
domain_health/education/agriculture/infrastructure/projects/procurement/environment: 47 rows each
tables: 18 (admin_sessions, cecm_verification, counties, devolution_history,
            7× domain_*, feedback, finance_alerts, finance_snapshots,
            national_finance, representatives, whistleblower_envelopes, …)
dev.db: 368,640 bytes
```

Postgres path is exercised for real by the smoke suite (PGlite = actual Postgres engine, WASM-embedded) — 13/13 below. Production path is `pg` driver + `KYG_DATABASE_URL` (`server/src/database.service.ts`).

### 3.3 Configuration (mandate §3)

- `.env.example` documents every knob with real defaults: `PORT`, `KYG_DB_DRIVER`, `KYG_DB_FILE`, `KYG_DATABASE_URL`, `KYG_CORS_ORIGIN`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET`, `VITE_SUPABASE_*` — **no placeholder values left in code**; empty values are documented as fail-closed (admin API → 503 without auth config). **[Resolved]** `.env.example` now also documents the optional `GEMINI_BASE_URL`, `KYG_BACKUP_KEEP`, `KYG_SOURCE_ARCHIVE_DIR`, `KYG_PDF_ARCHIVE_DIR` and `KYG_UPLOAD_DIR`.
- CORS semantics verified live: `Access-Control-Allow-Origin: https://example.org` reflected (dev default), allowlist/`none` modes documented.
- CI: `.github/workflows/ci.yml` — **[Resolved, current]** frontend job (`npm ci`, `eslint`, `tsc --noEmit`, `npm test`, `vite build`), API job (`npm ci`, lint, `nest build`, `npm test`, PGlite smoke), Node 24 (API pinned to 24.9.0), real lockfile caches. The text above that says Node 22 and Jest-only frontend is superseded.

### 3.4 Migrations (mandate "Real migrations")

**[Resolved — current state]** The earlier finding (no migration runner, `migrations/` unused) is no longer accurate.

- Runner: `server/src/migrations.ts` keeps a `schema_migrations` ledger. On an empty database it applies the squashed `schema.sql` (SQLite) or `schema.postgres.sql` (PGlite/pg) as `0000_baseline`. On an existing database it only records the baseline. It then applies each file in `kenya-county-data/database/migrations/<dialect>/` once, in filename order, with its ledger row in the same transaction.
- Files: `0001_…` to `0018_…` in both `sqlite/` and `postgres/`. Versions are full filenames, so the legacy duplicate prefixes `0014`–`0018` are distinct versions. The test `server/test/migrations.e2e-spec.ts` fails if the two dialect lists drift or a new duplicate prefix appears.
- Atomicity and guards: a failing migration rolls back and is not recorded. SQLite `foreign_keys` is set before `BEGIN` and restored after `COMMIT`. Migrations may not contain transaction-control statements, and only `journal_mode` and `foreign_keys` PRAGMAs are accepted.
- `admin_sessions`: **[Resolved]** dropped by `0001_drop_admin_sessions.sql`.
- Remaining gap: the two full-schema files are still maintained by hand alongside the migrations. Dialect drift is caught only for the migration file lists, not for the full schema.

## 4. Real Data Setup (seed path — verified)

- `server/src/seeder.ts` seeds the full county/representative/finance dataset only when `counties` is empty; dialect-aware (sqlite vs postgres schema file); never overwrites reference data.
- `npm --prefix server run set-admin-password` → interactive/`ADMIN_PASSWORD=` scrypt hash + random JWT secret written to `.env` (0600). Admin routes **fail closed (503)** when unset.
- Backup: `npm --prefix server run db:backup` → ran successfully this audit:
  `backup ok: …/server/backups/dev.db-2026-12-21T21-23-53-636Z (360 KiB, keeping last 10)` with integrity check; prod `pg_dump` one-liner documented in script header + README.

## 5. Run Instructions (existing README — commands verified working)

```bash
npm ci && npm --prefix server ci
npm run dev            # Vite :5173 (allowedHosts:true, proxies /api)
npm run dev:api        # Nest watch :4000
npm run build && npm run build:api
npm --prefix server run start:prod
npm --prefix server run set-admin-password
npm --prefix server run db:backup
```

## 6. Test Suite (exact results)

| Suite | Command | Result |
|---|---|---|
| API e2e (supertest, throwaway sqlite) | `npm --prefix server test` | **17/17 passed** in 5.4s — health, counties, domains, finance CSV, search, reports, 401 anon, login wrong/right, feedback create→list→triage, whistleblower submit→status→triage, alerts PII guard, public-stats, validation 400 |
| Postgres-path smoke (PGlite) | `npm --prefix server run test:smoke` | **13/13 passed** — postgres dialect, seed, domain rows, CSV, auth 401/200, feedback round-trip, public-stats |
| Frontend type-check | `npx tsc --noEmit` | **0 errors** |
| Frontend build | `npm run build` | **✓ 1,200.46 kB** (gzip 307.85 kB) |
| API build | `npm --prefix server run build` | **exit 0** |

**Live curl battery (26 checks) — all as expected:**

```
GET  /api/health                     → {"ok":true,"db":"sqlite(dev.db)","counties":47}
GET  /api/counties                   → 47          GET /api/counties/47 → 200
GET  /api/counties/47/projects       → 200
GET  /api/finance?county=Nakuru&format=csv → header + real row (16300, 90.8, Qualified, 79, 2300)
GET  /api/representatives?q=kitui    → sen-15 Enoch Wambua (Wiper/Azimio)
GET  /api/search?q=mombasa           → counties+people payload
GET  /api/public-stats               → {counties:47, representatives:613, …} (non-PII)
POST /api/feedback                   → 201 {id, status:"Received"}
GET  /api/feedback  (anon)           → 401         (Bearer → 200 + history)
PATCH /api/feedback/:id {"status":"Reviewed"}   → 400 (correct: IsIn enum reject)
PATCH /api/feedback/:id {"status":"Under review"} → 200 + history round-trip ✓
POST /api/auth/admin-login wrong pw  → 401        right pw → token (148 chars)
POST /api/alerts                     → 201        GET anon → 401   GET Bearer → 200
POST /api/whistleblower              → 201 {ticket:"WB-41AA0518"}
GET  status?ticket=WB-41AA0518       → 200        unknown ticket → 404
GET  /api/whistleblower (anon)       → 401
POST /api/feedback bad payload       → 400        GET /api/nope → 404
CORS Origin: https://example.org     → Access-Control-Allow-Origin echoed
Via proxy :5173                      → /api/health 200, /reps/pres-ruto.jpg 200 image/jpeg
Rate limit: 11× rapid bad logins     → 401×8 then 429×3  (throttler live)
```

Test data used realistic English content ("Audit Probe" feedback, `audit.probe@example.com` alert) — no lorem/foo/bar. Three probe rows remain in dev.db (1 feedback "Under review", 1 alert, 1 WB envelope); they double as demo data and can be deleted with the tables if unwanted.

**Missing test types (gap):** no frontend unit/component tests (`test script: NONE`), no separate unit-test layer (all API tests are e2e), no contract tests (`@nestjs/swagger`/OpenAPI absent → no contract to test), no load tests (no k6/Gatling), no Testcontainers/real-Postgres CI job (PGlite smoke is a real Postgres engine but WASM-embedded, not a containerized PG service).

## 7. Deployment (gap)

| Artifact | Status |
|---|---|
| Dockerfile | ❌ absent |
| docker-compose.yml | ❌ absent |
| Kubernetes manifests | ❌ absent |
| Health endpoint | ✅ `GET /api/health` → `{ok, db, dialect, time, counties}` (usable as readiness) |
| Graceful shutdown | ❌ **no `SIGTERM`/`SIGINT` handler or `enableShutdownHooks`** (`grep` → empty) |
| Liveness vs readiness split | ⚠️ single combined endpoint |
| Sandbox verification | ❌ `docker: command not found` — compose can be delivered + YAML-linted here but not booted in this environment |

README "Production" covers bare-metal build/run (`start:prod`, serve `dist/` from any static host) with working commands — but there is no container story.

## 8. Monitoring & Observability (gap)

| Capability | Status | Evidence |
|---|---|---|
| Request logging | ✅ sanitized (log-injection hardened), probes excluded | `server/src/observability.ts` (`sanitizePath` escapes control chars, strips query, truncates) |
| Structured JSON logs | ✅ **REMEDIATED 2026-11-06** — `JsonLogger` + JSON access lines (`KYG_LOG_FORMAT=text` opts out) | live: `{"ts":…,"level":"info","msg":"http","trace_id":…,"path":"/api/counties/11",…}`; e2e asserts parseability |
| Prometheus metrics | ✅ **REMEDIATED** — prom-client 15.1.3 at `GET /api/metrics` (HTTP counters/histogram by route pattern, process/event-loop/GC defaults, optional `KYG_METRICS_TOKEN` gate) | live scrape: `http_requests_total{method="GET",route="/api/counties/:code",status="200"} 1`, duration histogram buckets, 9 `process_*` series |
| Distributed tracing (OTel) | ✅ W3C trace-context hook — incoming `traceparent` honored, ids in every log line, `x-request-id` echoed (OTLP export is a collector-config away) | live: sent `traceparent: 00-4bf9…4736-00f0…02b7-01` → logged `trace_id=4bf9…4736`, `span_id=00f0…02b7`, header echoed `x-request-id: audit-live-1` |
| Test coverage of observability | ✅5 new e2e +4 new smoke checks | jest **22/22** (17 old + 5 new), smoke **17/17** (13 old +4 new) |
| Linter (eslint/prettier) | ❌ neither package has one; CI does not lint | `eslint in dev: []` |

---

## Gap register (ranked)

| # | Priority | Gap | Effort | Notes |
|---|---|---|---|---|
| 1 | **P0** | No Docker/compose + no graceful shutdown | M | Multi-stage Dockerfile (node:22), compose (api + web + `postgres:16` w/ healthchecks), `SIGTERM` handler, liveness/readiness split. **Cannot be booted in this sandbox (no docker)** — deliverable would be lint-verified only, needs a real host to prove `docker-compose up`. |
| 2 | ~~P0~~ **DONE** | ~~No structured JSON logs, no `/metrics`, no tracing~~ | — | Shipped 2026-11-06: `server/src/observability.ts` + `MetricsController`; jest 22/22, smoke 17/17, live-verified (see §8). |
| 3 | ~~P1~~ **[Resolved]** | No linter in CI | S | ESLint runs in the frontend and API CI jobs. |
| 4 | **P1** (partly **[Resolved]**) | Test depth: frontend unit tests now exist (`npm test`, Vitest) and migrations/payment races have specs. Still open: no contract tests, no load tests, no containerized-PG CI job | M–L | Cheapest real-PG win: CI `services: postgres:16` job running smoke with `KYG_DB_DRIVER=pg`. Then k6 script against local API; OpenAPI via `@nestjs/swagger` + a contract assertion; vitest for frontend utils. |
| 5 | ~~P1~~ **[Resolved]** | No versioned migration runner; `migrations/` unused; dual full-schema sync (see §3.4; the full-schema sync is still manual) | M | Adopt a runner (e.g. node-pg-migrate for pg, or delete `migrations/` and document schema.sql-as-canonical honestly). Also drop dead `admin_sessions` or use it. |
| 6 | **P2** (partly **[Resolved]**) | Unused root deps. **[Resolved]** `react-router-dom` is no longer a dependency. **Still open:** `sql.js` is in the root `package.json` but nothing in `src/` or `scripts/` imports it. `@types/sql.js` is no longer listed. Firebase is not a root dependency; it is used only by the server. | S | `npm rm sql.js` and refresh the lockfile. |
| 7 | **P2** | Clutter: `kenya-govdash-repository-link.zip` in root (gitignored but unclean) | S | move out or delete. |

**Assumptions:** PGlite counts as "real Postgres semantics" but not as "Testcontainers-grade" — flagged honestly in #4. Probe rows left in dev.db are intentional realistic demo data. The audit did not hammer rate limits beyond one controlled window.

**Bottom line:** the application is real end-to-end — real DB chain, real auth, real tests (30 green), real CI, real data, zero forbidden anti-patterns. What's missing is the *ops* layer: containers, graceful shutdown, metrics/JSON logs, lint, and deeper test types.


---

## 7. Security reassessment — 2026-12-25 (PR #23)

**Scope:** static source review of the current `main` revision `4d80ae5931dfc945da5201f0f6210afd47c02992`, followed by a first remediation slice on `feature/kenya-eye-security-debt-ratings`. This addendum supersedes older configuration and migration observations above where they conflict. Production environment variables, Supabase bucket ACLs, and deployed database behavior still require operator verification.

### Confirmed findings

| ID | Severity | Area | Evidence / exploit path | Remediation state |
|---|---|---|---|---|
| WB-01 | High | Whistleblower tracking | Public status lookup previously required only a truncated 32-bit ticket reference and returned category, county and history. Guessing/enumeration could disclose report metadata. | Fixed on PR branch: 128-bit reference + independent 256-bit one-time secret; SHA-256 verifier only in DB; POST lookup; minimal status projection; legacy short tickets are not publicly trackable. |
| CORS-01 | High | CORS | `app-factory.ts` previously reflected arbitrary origins when `KYG_CORS_ORIGIN` was absent or `true`. | Fixed on PR branch: production startup fails closed unless an exact allowlist or explicit `none` is configured; development uses explicit localhost origins. |
| MEDIA-01 | High | Citizen media | Uploads previously allowed six in-memory files up to 25 MiB each; declared MIME was checked only by broad media kind; configured Supabase objects were exposed with public URLs. | Partially fixed on PR branch: 3 files, 8 MiB each, 16 MiB aggregate, strict declared/sniffed MIME equality, route throttling, server-side media proxy, published-post check. Operator must set the Supabase bucket to **private**; code cannot retroactively revoke already-public object URLs. |
| INIT-01 | Medium | Vercel startup | A rejected cached initialization promise remained cached for the life of a warm lambda instance. | Fixed on PR branch: rejected promise is cleared and partially initialized Nest app is closed so later requests can retry. |
| AUTH-01 | High | Admin JWT | Admin JWT verification previously relied on signature/secret and did not enforce algorithm, issuer, audience or role claim. | Fixed on PR branch: HS256 allowlist, fixed issuer/audience and explicit `role=admin`; login issues matching claims. |

### Residual issues — not yet closed

1. **Distributed abuse controls:** Nest throttling is process-local by default. Serverless instances do not share counters. Sensitive anonymous routes need a shared limiter (Redis or an atomic DB-backed implementation) and trustworthy client-IP derivation behind the deployment proxy.
2. **Whistleblower status transition concurrency:** admin status updates still use read/append/write history. Concurrent triage updates can overwrite history. Replace with a transaction or append-only status-event table and atomic current-status update.
3. **Media bucket ACL:** confirm the configured `voice-media` (or `KYG_STORAGE_BUCKET`) bucket is private in Supabase Storage. Review existing objects and revoke public access. The service-role key must remain server-only.
4. **Authorization inventory:** complete a controller-by-controller route matrix and negative tests for every admin, citizen and internal route. In particular, review metrics exposure and any route relying on a caller-supplied identity or scope.
5. **Serverless/database concurrency:** test cold-start races, duplicate migration attempts, initialization retry, SQLite/sql.js persistence behavior, concurrent writes and pool exhaustion against the actual deployment driver.
6. **Dependency and secret scanning:** run root and server dependency audits plus repository history secret scanning; rotate any credential found in history, not merely remove it from the current tree.
7. **Structured ratings and public debt UI:** remain separate feature work. Existing Citizen Voice `review` is a single-score post and is not the proposed multi-dimension moderated rating system.

### Verification status

- PR #23 CI is the executable gate for the current branch. Early attempts failed lint due to two unused imports; those imports were removed and a newer run was started. Do not treat the branch as verified until the newest CI run completes successfully.
- No live Supabase ACL inspection or production serverless concurrency test was performed in this session.
- No production secrets were printed or changed during this review.

### Operator action required before production rollout

- Set `KYG_CORS_ORIGIN` to exact deployed SPA origins, or `none` for same-origin deployment. Production startup now intentionally fails if this is unset or `true`.
- Set the Supabase media bucket to private and audit previously uploaded objects/public URLs.
- Deploy both SQLite and PostgreSQL migration `0014_whistleblower_tracking.sql` through the repository's normal migration path before deploying the updated API. Existing legacy tickets will remain admin-visible but cannot be publicly tracked without a newly issued credential.
- Ensure the frontend and API are deployed together because whistleblower tracking changed from GET query parameters to POST credentials.


## 8. Public Debt and structured Ratings — implementation slice on PR #23

### Public Debt UI

- County pages show county-specific exposure only if an official county-scoped record exists. The current source dataset contains national debt records, not verified county borrowing exposures, so the county view explicitly shows an unavailable-data notice.
- County pages show national domestic/external stock and the published guaranteed-debt subtotal only as national context. It is explicitly labelled as not belonging to the county.
- National Finance view shows latest published national stock, domestic/external split, guarantees separately and external creditor group subtotals, with source bulletin, report date and source link.
- No borrowing/repayment flows or county guarantees are calculated where the source dataset does not publish them.

### Structured Ratings API and UI

- New `rating_submissions` table in migration `0015_structured_ratings.sql` for both SQLite and PostgreSQL.
- Four required dimensions: budget transparency, project delivery, service delivery and responsiveness; each constrained to integer 1–5 in DTO validation and database checks.
- One submission per verified Supabase account, target and calendar quarter. The unique key uses non-null `target_key` (`national` or `county:<code>`) plus an HMAC-SHA256 reviewer pseudonym and period; raw Supabase user IDs are not stored.
- New submissions default to `pending`. Public reviews and aggregates include only `published` rows. Admin moderation queue can publish or reject a pending entry.
- County page and National Citizen Voice page show separate four-dimension aggregates and allow signed-in citizens to submit. Existing Citizen Voice single-score review posts remain unchanged and separate.
- Current first slice accepts text reviews only. Optional media attachments, moderator identity/audit-event history, and editing/re-submission flows remain follow-up work; do not advertise them as implemented.
- Server must be configured with `KYG_RATING_HASH_SECRET` (random value, at least 32 bytes) before rating submissions can be accepted. The sample environment file documents this.

### Request protection update

- Express `trust proxy` is configured using `KYG_TRUST_PROXY_HOPS` (production default 1) so throttling uses the expected client IP behind a trusted ingress. Set the hop count to match the real deployment topology.
- Public feedback and alert-subscription submissions now have per-route throttles; whistleblower submission/status, citizen media and ratings writes are also throttled.
- These Nest throttles remain in-process and therefore are not a distributed/serverless-wide quota. A shared Redis or atomic database limiter is still required for a hard global abuse budget.

### Verification notes

- Frontend lint, type-check and build passed on the earlier security/media slice. Later commits adding ratings, debt UI, metrics hardening and migrations are under CI verification; check the latest PR run before merging.
- PostgreSQL smoke initially exposed a malformed quarter CHECK expression in the first 0015 migration draft. The PostgreSQL migration was corrected to use a full-string `SIMILAR TO` constraint; the latest run must confirm it.
- Ratings e2e coverage exercises pending visibility, admin moderation, aggregate publication and duplicate rejection. A successful latest CI run is required before merge.


## 9. Dependency and secret scan results — 2026-12-25

- Frontend `npm audit`: **0 vulnerabilities** after updating the locked transitive `es-toolkit` version from 1.52.0 to 1.54.0.
- API `npm audit`: **0 high/critical**, with three moderate findings for `@nestjs/core` and related Nest packages, all associated with GHSA-36xv-jgw5-4q75 / CVE-2026-35515. The advisory concerns unsanitized SSE `message.type` and `message.id` fields and is patched in Nest 11.1.18. Current API route inventory contains no SSE controller or `SseStream` usage, so the vulnerable path is not currently exposed by this application. The project remains on Nest 10; a major Nest 11 upgrade is deferred to a dedicated compatibility change rather than forced into this security/product PR. Reassess before adding SSE functionality.
- Gitleaks PR commit-range scan: **no leaks found**.
- Initial full branch-history scan reported two findings: a Supabase `anon` public client JWT in `.env.example` and a PEM serialization template in `src/lib/crypto.ts`. The JWT payload was verified to have role `anon`, not `service_role`; it has been replaced with a placeholder. The PEM line only formats a generated in-memory key and contains no key material; it is annotated and its historical fingerprint is documented in `.gitleaksignore`.
- Full-history Gitleaks 8.30.1 scan: **no leaks found** after documenting the two historical false positives in `.gitleaksignore`. The PR commit-range scan also reports no leaks. The sample environment file now contains only a placeholder for the public Supabase anon key.

Advisory reference: https://github.com/advisories/GHSA-36xv-jgw5-4q75


## 10. Final CI verification

Latest branch head `fe42368c0409aa31f13a6c1b1f94bcdaaaa2f4a3` completed all required checks successfully on 2026-12-25:

- Frontend lint, TypeScript check and production build.
- API lint, production build, E2E tests (including rating uniqueness/moderation and Vercel initialization retry) and PostgreSQL/PGlite migration smoke.
- Frontend and API dependency audit gates.
- Gitleaks PR-range scan and full branch-history scan.
- CodeQL analysis for JavaScript/TypeScript and GitHub Actions.

The API dependency audit still reports three moderate Nest SSE advisory findings. They are recorded as a deferred major-version upgrade because the current API has no SSE controller or `SseStream` usage. Do not add SSE functionality until the Nest dependency upgrade is completed.
