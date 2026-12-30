-- 0017_supporter_paystack: add card/Google Pay attempts to the existing ledger.
-- Existing rows are M-Pesa rows. Paystack rows use payment_method='paystack'
-- and an empty phone_number because no M-Pesa phone number is collected.
ALTER TABLE supporter_subscriptions ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'mpesa';
ALTER TABLE supporter_subscriptions ADD COLUMN customer_email TEXT;
ALTER TABLE supporter_subscriptions ADD COLUMN provider_transaction_id TEXT;
ALTER TABLE supporter_subscriptions ADD COLUMN provider_receipt_number TEXT;
CREATE UNIQUE INDEX idx_supporter_subscriptions_provider_receipt
  ON supporter_subscriptions(provider_receipt_number)
  WHERE provider_receipt_number IS NOT NULL;
CREATE INDEX idx_supporter_subscriptions_payment_method
  ON supporter_subscriptions(payment_method, status);
