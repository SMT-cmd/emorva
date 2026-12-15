-- Isolated draft only. Do not apply to production.
CREATE TABLE emorva_direct_test_quotes (
 reference TEXT PRIMARY KEY CHECK(reference LIKE 'EMORVA-TEST-%'),
 connection_id TEXT NOT NULL UNIQUE,
 merchant TEXT NOT NULL,
 quote_json TEXT NOT NULL CHECK(json_valid(quote_json)),
 UNIQUE(reference, connection_id, merchant)
) STRICT;
CREATE TABLE emorva_direct_test_review (
 reference TEXT PRIMARY KEY REFERENCES emorva_direct_test_quotes(reference),
 kind TEXT NOT NULL CHECK(kind IN ('refund','dispute','guard_changed')),
 recorded_at INTEGER NOT NULL
) STRICT;
CREATE TABLE emorva_direct_test_receipts (
 reference TEXT PRIMARY KEY,
 connection_id TEXT NOT NULL UNIQUE,
 merchant TEXT NOT NULL,
 provider_id INTEGER NOT NULL CHECK(provider_id>0),
 amount INTEGER NOT NULL CHECK(amount>0),
 currency TEXT NOT NULL CHECK(currency='NGN'),
 recorded_at INTEGER NOT NULL,
 UNIQUE(merchant,provider_id),
 FOREIGN KEY(reference,connection_id,merchant) REFERENCES emorva_direct_test_quotes(reference,connection_id,merchant)
) STRICT;
CREATE TRIGGER emorva_direct_test_frozen_quote BEFORE UPDATE ON emorva_direct_test_quotes
BEGIN SELECT RAISE(ABORT,'quote is immutable'); END;
CREATE TRIGGER emorva_direct_test_receipt_guard BEFORE INSERT ON emorva_direct_test_receipts
WHEN EXISTS(SELECT 1 FROM emorva_direct_test_review WHERE reference=NEW.reference)
 OR NOT EXISTS(SELECT 1 FROM emorva_direct_test_quotes WHERE reference=NEW.reference
 AND json_extract(quote_json,'$.amount')=NEW.amount)
BEGIN SELECT RAISE(ABORT,'payment requires review'); END;
CREATE TRIGGER emorva_direct_test_frozen_receipt BEFORE UPDATE ON emorva_direct_test_receipts
BEGIN SELECT RAISE(ABORT,'receipt is immutable'); END;
-- Application reads prior receipt and review together; a newly recorded dispute
-- invalidates current entitlement without rewriting the immutable charge receipt.
CREATE VIEW emorva_direct_test_receipt_state AS
 SELECT r.*,CASE WHEN h.reference IS NULL THEN 'confirmed' ELSE 'review' END AS state
 FROM emorva_direct_test_receipts r LEFT JOIN emorva_direct_test_review h USING(reference);
