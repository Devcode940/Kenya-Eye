-- 0016_supporter_subscriptions: M-Pesa Supporter payment ledger and entitlement
-- ownership metadata. Amounts are integer KSh cents (minor units), never floats.
-- No rows are seeded: a row is created only by an authenticated STK Push attempt,
-- and amount_paid_minor plus both fund portions are filled only on confirmation.
CREATE TABLE supporter_subscriptions (
  id TEXT PRIMARY KEY,
  citizen_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('three_month','one_year')),
  plan_amount_minor INTEGER NOT NULL CHECK (plan_amount_minor IN (4900,14900)),
  amount_paid_minor INTEGER,
  service_fund_minor INTEGER,
  owner_profit_minor INTEGER,
  currency TEXT NOT NULL DEFAULT 'KES' CHECK (currency = 'KES'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','failed','expired','cancelled')),
  phone_number TEXT NOT NULL,
  gateway_reference TEXT UNIQUE,
  merchant_request_id TEXT,
  account_reference TEXT NOT NULL UNIQUE,
  mpesa_receipt_number TEXT UNIQUE,
  gateway_transaction_at TEXT,
  initiated_at TEXT NOT NULL,
  confirmed_at TEXT,
  expires_at TEXT,
  failure_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (amount_paid_minor IS NULL OR amount_paid_minor = plan_amount_minor),
  CHECK (
    (status IN ('pending','failed','cancelled') AND
      amount_paid_minor IS NULL AND service_fund_minor IS NULL AND owner_profit_minor IS NULL AND
      confirmed_at IS NULL AND expires_at IS NULL) OR
    (status IN ('active','expired') AND
      amount_paid_minor = plan_amount_minor AND service_fund_minor IS NOT NULL AND
      owner_profit_minor IS NOT NULL AND confirmed_at IS NOT NULL AND expires_at IS NOT NULL)
  ),
  CHECK (
    (service_fund_minor IS NULL AND owner_profit_minor IS NULL) OR
    (service_fund_minor * 5 = plan_amount_minor * 3 AND
     owner_profit_minor * 5 = plan_amount_minor * 2)
  )
);
CREATE INDEX idx_supporter_subscriptions_citizen_status
  ON supporter_subscriptions(citizen_id, status, expires_at);
CREATE INDEX idx_supporter_subscriptions_active_expiry
  ON supporter_subscriptions(status, expires_at);

-- Verified ownership is used only by supporter-only private history endpoints.
-- Existing rows have NULL citizen_id and remain readable through the old rules.
ALTER TABLE rating_submissions ADD COLUMN citizen_id TEXT;
ALTER TABLE service_reviews ADD COLUMN citizen_id TEXT;
CREATE INDEX idx_rating_submissions_citizen ON rating_submissions(citizen_id, created_at);
CREATE INDEX idx_service_reviews_citizen ON service_reviews(citizen_id, created_at);
