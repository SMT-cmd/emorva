-- Disposable test DB only. Not a production migration or Pages binding.
CREATE TABLE wallet_cash_test_quote(
 reference TEXT PRIMARY KEY, member_id TEXT NOT NULL, provider_customer TEXT NOT NULL,
 merchant_scope TEXT NOT NULL, amount_kobo INTEGER NOT NULL CHECK(amount_kobo > 0),
 opened_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL CHECK(expires_ms > opened_ms)
) STRICT;
CREATE TABLE wallet_cash_test_receipt(
 reference TEXT PRIMARY KEY REFERENCES wallet_cash_test_quote(reference),
 merchant_scope TEXT NOT NULL, provider_transaction_id TEXT NOT NULL,
 paid_ms INTEGER NOT NULL, UNIQUE(merchant_scope,provider_transaction_id)
) STRICT;
CREATE TABLE wallet_cash_test_hold(
 reference TEXT PRIMARY KEY REFERENCES wallet_cash_test_quote(reference),
 event_identity TEXT NOT NULL UNIQUE
) STRICT;
CREATE TRIGGER wallet_cash_no_requote BEFORE UPDATE ON wallet_cash_test_quote
BEGIN SELECT RAISE(ABORT,'wallet quote is immutable'); END;
CREATE TRIGGER wallet_cash_no_receipt_change BEFORE UPDATE ON wallet_cash_test_receipt
BEGIN SELECT RAISE(ABORT,'wallet receipt is immutable'); END;
CREATE VIEW wallet_cash_test_pending AS
 SELECT q.member_id, sum(q.amount_kobo) AS cash_pending_kobo
 FROM wallet_cash_test_quote q JOIN wallet_cash_test_receipt r USING(reference)
 LEFT JOIN wallet_cash_test_hold h USING(reference)
 WHERE h.reference IS NULL
 GROUP BY q.member_id;
CREATE TABLE wallet_cash_test_customer(
 member_id TEXT NOT NULL, merchant_scope TEXT NOT NULL,
 provider_customer TEXT NOT NULL, PRIMARY KEY(member_id, merchant_scope),
 UNIQUE(merchant_scope,provider_customer)
) STRICT;
CREATE TABLE wallet_cash_test_hosted_attempt(
 reference TEXT PRIMARY KEY REFERENCES wallet_cash_test_quote(reference)
) STRICT;
