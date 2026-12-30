# M-Pesa Supporter subscriptions

This is the server-side payment and entitlement implementation. It does not add or seed payment/subscription rows. A row is created only when a verified citizen actually requests an STK Push; pending, failed, active, and expired states are runtime states.

## Plans and ledger

| API plan id | Price | Confirmed duration | Service Fund (60%) | Owner Profit (40%) |
| --- | ---: | ---: | ---: | ---: |
| `three_month` | KSh 49 | 3 calendar months | KSh 29.40 | KSh 19.60 |
| `one_year` | KSh 149 | 12 calendar months | KSh 89.40 | KSh 59.60 |

`supporter_subscriptions` stores integer KSh cents in `plan_amount_minor`, `amount_paid_minor`, `service_fund_minor`, and `owner_profit_minor`. The last three are null until confirmed payment. Confirmation writes the amount and both portions together, with `confirmed_at`, `expires_at`, the M-Pesa receipt, gateway references, and `active` status. The two pools are never combined. The migration is `0016_supporter_subscriptions.sql` in both SQLite and Postgres migration directories.

## Configuration

Copy the placeholders in `.env.example` into the server environment. All M-Pesa credentials are server-only; never use `VITE_*` variables or native client configuration for them.

- `MPESA_ENV=sandbox` or `production`
- `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`
- `MPESA_SHORTCODE`, `MPESA_PASSKEY`
- `MPESA_CALLBACK_URL`: public HTTPS URL for `POST /api/supporter/mpesa/callback`
- `MPESA_TRANSACTION_TYPE=CustomerPayBillOnline` (or `CustomerBuyGoodsOnline` for a till)
- Optional `MPESA_PARTY_B` (defaults to the shortcode) and `MPESA_BASE_URL` (a controlled test-gateway override)

The callback endpoint also accepts `/api/supporter/callback`. Valid Daraja envelopes receive HTTP 200; the JSON `ResultCode` is 0 only for an accepted/idempotent callback and 1 for a rejected binding or verification result. The standard Daraja JSON body parser is sufficient; `rawBody` is retained by the shared Nest factory for inspection. Daraja STK callbacks are not signed, so raw-body parsing alone is not treated as proof of payment.

## Flow

1. A verified citizen calls `POST /api/supporter/stk-push` (alias `/api/supporter/subscribe`) with `{ "plan": "three_month", "phoneNumber": "0712345678" }`. The server normalizes the phone number, inserts a pending attempt, and calls Daraja STK Push. HTTP 202 means the prompt was accepted, **not** that money moved.
2. Daraja posts to the callback URL. The server matches the checkout and merchant references to the original attempt, validates the successful amount, receipt, phone, and metadata, and calls the authenticated STK Query API. A missing, mismatched, pending, or failed verification leaves the attempt unpaid. A verified non-zero result can mark it `failed` without creating fund portions.
3. Only a matching successful STK Query result activates the row. `confirmed_at` is the server's confirmation time; expiry is 3 or 12 calendar months from that timestamp. The Daraja transaction timestamp is retained separately as `gateway_transaction_at`. A unique receipt constraint and a conditional pending-row update make retries idempotent.
4. `GET /api/supporter/status` returns the verified citizen's own entitlement and payment history. The web UI is available at `#/supporter`; it starts STK Push and polls private status, but never marks a payment active in the browser. There is no client-accessible “mark paid” endpoint. Owner fund portions are included only in the owner response, not subscriber history.

The STK Query response does not itself return the receipt or amount, so both the authenticated query and the original checkout/amount/receipt/phone binding are required. Verification never relies on a browser-supplied confirmation.

## Entitlements and free access

- Official government datasets and other public read routes remain public; no supporter guard was added to them.
- Free AI remains 20 requests/minute; an active Supporter gets 100 requests/minute. Verified citizens keep the same counter if their tier changes, so expiry cannot reset usage through a new key.
- Free media remains 3 files, 8 MiB/file, 16 MiB total. Active Supporters get 6 files, 20 MiB/file, 60 MiB total, with the same magic-byte and declared-MIME checks.
- Active Supporters can use `GET /api/ratings/mine` and `GET /api/reviews/mine` for their own full moderation history, and private media URLs for their own reviews. These routes do not auto-publish content. Free citizens can still create ratings/reviews under the existing rules, and admin moderation remains mandatory.
- Expiry is swept every minute while the Nest app is running and checked lazily on entitlement, status, and owner reads. Expired rows become `expired`; entitlement immediately falls back to free even if a worker is paused.

## Owner view

`GET /api/supporter/admin` (alias `/api/supporter/admin/overview`) requires the existing admin/owner JWT. It returns separate Service Fund and Owner Profit balances in minor units and KSh, plus currently active subscription rows. Confirmed funds from expired subscriptions remain in the historical balances; only unexpired rows appear in the active list. Phone numbers are not included in the owner response.
