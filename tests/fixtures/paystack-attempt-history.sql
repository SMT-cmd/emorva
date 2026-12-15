-- Disposable SQL fixture only. No change to production migration inventory.
CREATE TABLE emorva_paystack_attempt_history (
 merchant_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('test','live')),
 operation_id TEXT NOT NULL, reference TEXT NOT NULL, fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 state TEXT NOT NULL CHECK(state IN ('in_flight','started')),
 authorization_url TEXT,
 PRIMARY KEY(merchant_id,mode,operation_id),
 UNIQUE(merchant_id,mode,reference),
 CHECK((state='in_flight' AND authorization_url IS NULL) OR (state='started' AND authorization_url IS NOT NULL))
) STRICT;
CREATE TRIGGER emorva_paystack_history_keep BEFORE DELETE ON emorva_paystack_attempt_history
BEGIN SELECT RAISE(ABORT,'provider attempt cannot be deleted'); END;
CREATE TRIGGER emorva_paystack_history_guard BEFORE UPDATE ON emorva_paystack_attempt_history
WHEN OLD.state<>'in_flight' OR NEW.state<>'started' OR NEW.merchant_id<>OLD.merchant_id OR
 NEW.mode<>OLD.mode OR NEW.operation_id<>OLD.operation_id OR NEW.reference<>OLD.reference OR NEW.fingerprint<>OLD.fingerprint
BEGIN SELECT RAISE(ABORT,'provider attempt is immutable'); END;
