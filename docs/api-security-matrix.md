# API Authentication and Authorization Matrix

Status: source-reviewed on PR #23 branch `feature/kenya-eye-security-debt-ratings`. This is a route classification from controller decorators, not a penetration test of the deployed environment.

## Authentication boundaries

| Boundary | Credential / enforcement | Intended use |
|---|---|---|
| Public read | No user credential; public datasets only | County, national finance, audit, reports, official-source and public-statistics data |
| Citizen write | Supabase access token verified server-side by `CitizenAuthGuard`; subject attached from the verified response | Citizen Voice post/comment/chat writes and structured ratings submission |
| Admin | Signed JWT verified by `AdminAuthGuard`; HS256 only, issuer `kenya-eye-admin`, audience `kenya-eye-api`, `role=admin` required | Feedback, whistleblower, Citizen Voice and ratings moderation |
| Secret-gated public tracking | High-entropy ticket reference + separate 256-bit tracking secret; server stores only SHA-256 verifier | Whistleblower status; returns minimal status fields |
| Metrics | `Authorization: Bearer <KYG_METRICS_TOKEN>` in production; constant-time comparison | Prometheus scrape endpoint |
| Public write | No identity required by design; route throttled and DTO-validated | Feedback, alert subscription, encrypted whistleblower intake, assistant query, admin login |

## Route inventory

### Admin-only

| Controller | Route | Data / action |
|---|---|---|
| Feedback | `GET /api/feedback` | Feedback triage list |
| Feedback | `PATCH /api/feedback/:id` | Change feedback status |
| Alerts | `GET /api/alerts` | Subscriber emails and alert settings |
| Whistleblower | `GET /api/whistleblower` | Encrypted report envelopes and triage metadata |
| Whistleblower | `PATCH /api/whistleblower/:id` | Change report status |
| Citizen Voice | `GET /api/voice/admin/posts` | All post statuses and moderation queue |
| Citizen Voice | `GET /api/voice/admin/comments` | Comment moderation queue |
| Citizen Voice | `GET /api/voice/admin/chat` | Chat moderation queue |
| Citizen Voice | `PATCH /api/voice/posts/:id` | Publish/hide a post |
| Citizen Voice | `PATCH /api/voice/comments/:id` | Publish/hide a comment |
| Citizen Voice | `PATCH /api/voice/chat/:id` | Publish/hide a chat message |
| Ratings | `GET /api/ratings/admin` | Pending/published/rejected moderation list |
| Ratings | `PATCH /api/ratings/admin/:id` | Publish or reject a structured rating |

### Citizen-authenticated writes

| Controller | Route | Required identity |
|---|---|---|
| Citizen Voice | `POST /api/voice/posts` | Verified Supabase citizen |
| Citizen Voice | `POST /api/voice/posts/:id/comments` | Verified Supabase citizen |
| Citizen Voice | `POST /api/voice/chat` | Verified Supabase citizen |
| Ratings | `POST /api/ratings` | Verified Supabase citizen; server HMACs the verified subject before persistence |

### Public reads

Public read routes are intentionally unauthenticated because they expose published or non-PII public-interest information: `/api/health`, `/api/counties`, `/api/finance`, `/api/reports`, `/api/representatives`, `/api/search`, `/api/public-stats`, `/api/hansard`, `/api/budget-absorption`, `/api/tender-anomalies`, `/api/cecm`, `/api/sources`, `/api/public-debt`, `/api/audit-opinions`, `/api/pending-bills`, `/api/audit-findings`, `/api/verified-sources`, `/api/crosschecks`, `/api/gazette`, `GET /api/voice/posts`, `GET /api/voice/posts/:id`, `GET /api/voice/chat`, `GET /api/ratings/aggregates`, and `GET /api/ratings/reviews`.

Public media `GET /api/voice/media/:file` additionally verifies that the file belongs to a published post before reading it from local storage or the private Supabase bucket.

### Public writes with protection

| Route | Protection |
|---|---|
| `POST /api/auth/admin-login` | 5 requests/minute per throttler key; password hash verification; returns scoped 12-hour admin JWT |
| `POST /api/feedback` | DTO validation + 20/min route throttle |
| `POST /api/alerts` | DTO validation + 20/min route throttle |
| `POST /api/whistleblower` | Encrypted envelope only + 20/min route throttle |
| `POST /api/whistleblower/status` | Ticket + independent tracking secret + 20/min route throttle |
| `POST /api/assistant/ask` | DTO validation + 20/min route throttle |

All routes also pass the global Nest throttler. Express proxy trust is configured using `KYG_TRUST_PROXY_HOPS`; production defaults to one hop and must be set to match the real ingress.

## Negative authorization tests

The E2E suite verifies that:
- Anonymous users cannot create Citizen Voice posts/comments/chat or submit ratings.
- Anonymous users cannot moderate Citizen Voice content, feedback, whistleblower records or structured ratings.
- Invalid/old whistleblower ticket references and incorrect tracking secrets return the same generic not-found response.
- Public rating reads never include pending/rejected submissions.
- Admin tokens with the expected issuer/audience/algorithm/role are accepted; other JWT configurations are rejected by the guard.

## Remaining hardening

1. Replace process-local throttler storage with a shared Redis or atomic database-backed limiter for multi-instance/serverless global quotas.
2. Add moderator identity and append-only moderation events for ratings, feedback, Citizen Voice and whistleblower status transitions.
3. Add concurrency tests for simultaneous whistleblower/feedback status transitions; current history append logic remains read/append/write and can lose updates.
4. Validate production Supabase private-bucket ACLs and deployment environment values outside source control.
5. Run a live deployment authorization test with real Supabase tokens and the production ingress topology; CI cannot prove deployed configuration.
