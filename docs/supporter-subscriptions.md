# Supporter subscriptions

This is the server-side M-Pesa and Paystack payment/entitlement implementation. It does not add or seed payment/subscription rows. A row is created only when a verified citizen actually requests an M-Pesa STK Push or a Paystack card/Google Pay checkout; pending, failed, active, and expired states are runtime states.

## Plans and ledger

| API plan id | Price | Confirmed duration | Service Fund (60%) | Owner Profit (40%) |
| --- | ---: | ---: | ---: | ---: |
| `three_month` | KSh 49 | 3 calendar months | KSh 29.40 | KSh 19.60 |
| `one_year` | KSh 149 | 12 calendar months | KSh 89.40 | KSh 59.60 |

`supporter_subscriptions` stores integer KSh cents in `plan_amount_minor`, `amount_paid_minor`, `service_fund_minor`, and `owner_profit_minor`. The last three are null until confirmed payment. Confirmation writes the amount and both portions together, with `confirmed_at`, `expires_at`, the M-Pesa receipt or Paystack provider receipt, gateway references, and `active` status. The two pools are never combined.

Amounts are calendar-based access periods, **not automatic recurring billing**. Daraja receives KSh 49/149 as its major-unit amount while the ledger uses integer minor units: **4900/14900**. Paystack also receives the amount in subunits: **KES 4900/14900**. The exact accounting splits are 2940/1960 and 8940/5960 minor units.

The schema migrations are `0016_supporter_subscriptions.sql` and `0017_supporter_paystack.sql` in both the SQLite and Postgres migration directories. Existing rows default to `payment_method='mpesa'`; Paystack rows use `payment_method='paystack'` and do not collect an M-Pesa phone number.

## Configuration

Copy the placeholders in `.env.example` into the server environment. Payment credentials are server-only; never put secret values in `VITE_*` variables, the React bundle, native client configuration, or git.

### M-Pesa / Daraja

- `MPESA_ENV=sandbox` or `production`
- `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`
- `MPESA_SHORTCODE`, `MPESA_PASSKEY`
- `MPESA_CALLBACK_URL`: public HTTPS URL for `POST /api/supporter/mpesa/callback`
- `MPESA_TRANSACTION_TYPE=CustomerPayBillOnline` (or `CustomerBuyGoodsOnline` for a till)
- Optional `MPESA_PARTY_B` (defaults to the shortcode) and `MPESA_BASE_URL` (a controlled test-gateway override)

The callback endpoint also accepts `/api/supporter/callback`. Valid Daraja envelopes receive HTTP 200; the JSON `ResultCode` is 0 only for an accepted/idempotent callback and 1 for a rejected binding or verification result. The standard Daraja JSON body parser is sufficient; `rawBody` is retained by the shared Nest factory for inspection. Daraja STK callbacks are not signed, so raw-body parsing alone is not treated as proof of payment.

### Paystack card / Google Pay

Enable **Card** and **Google Pay** for the Paystack business in **Paystack Dashboard → Developers → Google Pay**. Google Pay availability can require Paystack eligibility/approval and depends on the customer's device and card; card checkout remains available. The integration uses Paystack-hosted InlineJS v2 Checkout, not a custom card form or a custom Google Pay token flow.

Configure these server variables with keys from the **same Paystack test or live mode**:

- `PAYSTACK_SECRET_KEY`: server-only `sk_test_…` or `sk_live_…` key.
- `PAYSTACK_PUBLIC_KEY`: matching `pk_test_…` or `pk_live_…` key. The server returns this public value to the authenticated checkout initializer; it is not a secret, but the secret key must never be returned.
- `PAYSTACK_WEBHOOK_SECRET`: the Dashboard's `whsec_…` webhook signing secret for the same mode. It is used for current `Paystack-Signature` events.
- `PAYSTACK_CALLBACK_URL`: optional public HTTPS return URL for redirect checkout. InlineJS popup checkout uses the access code and does not require it.
- `PAYSTACK_BASE_URL`: optional controlled API override for an approved local test double; leave it unset for the real Paystack API.

In the Paystack Dashboard, set the webhook URL to:

```text
https://your-public-domain/api/supporter/paystack/webhook
```

The endpoint verifies the exact raw request bytes using the timestamped `Paystack-Signature` HMAC-SHA512 scheme (including a 300-second timestamp tolerance). It also retains support for the deprecated `X-Paystack-Signature` header using the Paystack secret key. Invalid signatures receive 401. Transient Paystack verification or confirmation failures receive 503 so the signed event can be retried; invalid bindings do not grant access. A signed webhook is only a trigger: the server still calls Paystack's authenticated transaction verification endpoint and validates the transaction before granting access.

On Vercel, both API entry points preserve the webhook stream before Express parses it, including runtimes that restore a consumed request body. If exact bytes are unavailable, the endpoint fails closed instead of signing `JSON.stringify(req.body)`. A deployment must provide the raw request stream; do not disable helpers project-wide or replace raw-body verification with a reserialized JSON object. The deployed signed-webhook check is part of production validation.

## Flow

### M-Pesa / Daraja

1. A verified citizen calls `POST /api/supporter/stk-push` (alias `/api/supporter/subscribe`) with `{ "plan": "three_month", "phoneNumber": "0712345678" }`. The server normalizes the phone number, inserts a pending attempt, and calls Daraja STK Push. HTTP 202 means the prompt was accepted, **not** that money moved.
2. Daraja posts to the callback URL. The server matches the checkout and merchant references to the original attempt, validates the successful amount, receipt, phone, and metadata, and calls the authenticated STK Query API. A missing, mismatched, pending, or failed verification leaves the attempt unpaid. A verified non-zero result can mark it `failed` without creating fund portions.
3. Only a matching successful STK Query result activates the row. `confirmed_at` is the server's confirmation time; expiry is 3 or 12 calendar months from that timestamp. The Daraja transaction timestamp is retained separately as `gateway_transaction_at`. A unique receipt constraint and a conditional pending-row update make retries idempotent.
4. `GET /api/supporter/status` returns the verified citizen's own entitlement and payment history. The web UI is available at `#/supporter`; it starts STK Push and polls private status, but never marks a payment active in the browser. There is no client-accessible “mark paid” endpoint. Owner fund portions are included only in the owner response, not subscriber history.

The STK Query response does not itself return the receipt or amount, so both the authenticated query and the original checkout/amount/receipt/phone binding are required. Verification never relies on a browser-supplied confirmation.

### Paystack card / Google Pay

1. A verified citizen calls `POST /api/supporter/paystack/initialize` with `{ "plan": "three_month" }` (or `one_year`). The server uses the verified account's email, the server-owned plan amount, a unique reference, and ownership metadata. It creates a pending ledger row and calls Paystack's initialize endpoint with `card` and `google_pay` channels. HTTP 202 means checkout was initialized, **not** that money moved.
2. The React UI opens that server-created transaction with InlineJS `checkout({ accessCode })`. The access-code-only options verify the existing transaction and surface Paystack's hosted Google Pay/card form; the browser supplies no payment amount, email, reference, or metadata. Paystack presents Google Pay where supported and card payment otherwise. Kenya Eye never receives the card number or the Paystack secret key.
3. The browser may call `POST /api/supporter/paystack/verify` with the returned reference. The server first checks that the attempt belongs to the authenticated citizen, then verifies the transaction with Paystack. It requires matching reference, successful status, exact KES amount, customer email, subscription/citizen/account metadata, and a `card` or `google_pay` channel. Pending, failed, mismatched, or unverifiable payments do not activate the row.
4. Signed `charge.success` and `charge.failed` webhooks call the same verification path. The event's amount or status is never trusted without the authenticated verification response. A matching successful verification activates the row with the same exact 60/40 accounting and calendar-month expiry as M-Pesa. Conditional row updates and unique provider receipts make retries idempotent. If an initialization response is lost, only the initialization-failure state can be reconciled, and only after the same successful Paystack verification and binding checks; other failed or cancelled rows stay closed.
5. `GET /api/supporter/status` returns only the citizen's own entitlement/history and does not expose owner fund portions. Browser checkout callbacks alone never grant access; there is no client-accessible “mark paid” endpoint.

## Entitlements and free access

- Official government datasets and other public read routes remain public; no supporter guard was added to them.
- Free AI remains 20 requests/minute; an active Supporter gets 100 requests/minute. Verified citizens keep the same counter if their tier changes, so expiry cannot reset usage through a new key.
- Free media remains 3 files, 8 MiB/file, 16 MiB total. Active Supporters get 6 files, 20 MiB/file, 60 MiB total, with the same magic-byte and declared-MIME checks.
- Active Supporters can use `GET /api/ratings/mine` and `GET /api/reviews/mine` for their own full moderation history, and private media URLs for their own reviews. These routes do not auto-publish content. Free citizens can still create ratings/reviews under the existing rules, and admin moderation remains mandatory.
- Expiry is swept every minute while the Nest app is running and checked lazily on entitlement, status, and owner reads. Expired rows become `expired`; entitlement immediately falls back to free even if a worker is paused.

## Owner view

`GET /api/supporter/admin` (alias `/api/supporter/admin/overview`) requires the existing admin/owner JWT. It returns separate Service Fund and Owner Profit balances in minor units and KSh, plus currently active subscription rows. Confirmed funds from expired subscriptions remain in the historical balances; only unexpired rows appear in the active list. Phone numbers are not included in the owner response.

## Production validation and handoff

Run the local checks before deploying:

```bash
npx tsc --noEmit && npm run lint && npm run build
npm --prefix server run lint && npm --prefix server run build
npm --prefix server test -- --runInBand
npm --prefix server run test:smoke
```

Then complete these live-environment steps; they cannot be proven by the local Paystack mock:

1. Apply `0017_supporter_paystack.sql` through the normal migration runner on the persistent database and confirm the existing M-Pesa rows retain their values.
2. Configure matching test or live Paystack keys and the webhook secret in the deployment environment. Keep all secret values server-only and out of git and chat.
3. Enable **Card** and **Google Pay** in Paystack Dashboard → Developers → Google Pay, and set the public webhook URL above.
4. Deploy and use Paystack's signed test delivery. Confirm invalid signatures receive 401, a valid raw-body signature is accepted, and a transient verification failure can be retried without granting access.
5. In test mode, complete both card and eligible Google Pay browser checkouts. Confirm server verification activates exactly one row, the KES amount and 60/40 ledger split are exact, retries are idempotent, and Daraja STK Push still works.
6. Repeat the webhook and browser checks with live-mode credentials only after the test-mode checks pass.
