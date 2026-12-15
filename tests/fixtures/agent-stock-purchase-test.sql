-- ISOLATED SYNTHETIC DATABASE ONLY. Not a deployment migration.
PRAGMA foreign_keys=ON;
CREATE TABLE agent_stock_test_scope (
 id INTEGER PRIMARY KEY CHECK(id=1),
 mode TEXT NOT NULL CHECK(mode='isolated-synthetic-stock-v1')
) STRICT;
INSERT INTO agent_stock_test_scope VALUES (1,'isolated-synthetic-stock-v1');

CREATE TABLE agent_stock_test_quote(
 ref TEXT PRIMARY KEY CHECK(ref GLOB 'stk-test-*'),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 founder_id TEXT NOT NULL REFERENCES staged_founder_roles(member_id),
 actor_id TEXT NOT NULL REFERENCES members(id),
 merchant TEXT NOT NULL,
 customer TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel='bank_transfer'),
 currency TEXT NOT NULL CHECK(currency='NGN'),
 fee_policy TEXT NOT NULL CHECK(fee_policy='paystack_ngn_local_v1'),
 collection_mode TEXT NOT NULL CHECK(collection_mode IN ('app_markup','provider_auto')),
 purpose TEXT NOT NULL CHECK(purpose IN ('purchase','founder_manual')),
 base_kobo INTEGER NOT NULL CHECK(base_kobo BETWEEN 1000000 AND 20000000 AND base_kobo%1000000=0),
 fee_kobo INTEGER NOT NULL CHECK(fee_kobo>0),
 total_kobo INTEGER NOT NULL CHECK(total_kobo=base_kobo+fee_kobo),
 init_kobo INTEGER NOT NULL CHECK(init_kobo=CASE collection_mode WHEN 'provider_auto' THEN base_kobo ELSE total_kobo END),
 units INTEGER NOT NULL CHECK(units=base_kobo/20),
 opened_ms INTEGER NOT NULL CHECK(opened_ms>0),
 expires_ms INTEGER NOT NULL CHECK(expires_ms=opened_ms+900000),
 CHECK(agent_id<>founder_id),
 CHECK((purpose='purchase' AND actor_id=agent_id) OR (purpose='founder_manual' AND actor_id=founder_id))
) STRICT;

CREATE TABLE agent_stock_test_receipt(
 ref TEXT PRIMARY KEY REFERENCES agent_stock_test_quote(ref),
 merchant TEXT NOT NULL,
 tx_id INTEGER NOT NULL CHECK(tx_id>0),
 paid_ms INTEGER NOT NULL,
 verified_ms INTEGER NOT NULL CHECK(verified_ms>=paid_ms),
 actor_id TEXT NOT NULL REFERENCES members(id),
 proof_kind TEXT NOT NULL CHECK(proof_kind IN ('test_signed_and_lookup','test_founder_lookup')),
 UNIQUE(merchant,tx_id)
) STRICT;

CREATE TRIGGER agent_stock_test_quote_lock_u BEFORE UPDATE ON agent_stock_test_quote BEGIN SELECT RAISE(ABORT,'immutable stock quote'); END;
CREATE TRIGGER agent_stock_test_quote_lock_d BEFORE DELETE ON agent_stock_test_quote BEGIN SELECT RAISE(ABORT,'immutable stock quote'); END;
CREATE TRIGGER agent_stock_test_receipt_lock_u BEFORE UPDATE ON agent_stock_test_receipt BEGIN SELECT RAISE(ABORT,'immutable stock receipt'); END;
CREATE TRIGGER agent_stock_test_receipt_lock_d BEFORE DELETE ON agent_stock_test_receipt BEGIN SELECT RAISE(ABORT,'immutable stock receipt'); END;

CREATE TRIGGER agent_stock_test_receipt_confirm BEFORE INSERT ON agent_stock_test_receipt
BEGIN
 SELECT CASE WHEN NOT EXISTS (
   SELECT 1 FROM agent_stock_test_quote q
   JOIN website_verified_credit_agents a ON a.agent_id=q.agent_id
   JOIN staged_founder_roles f ON f.member_id=q.founder_id
   JOIN agent_stock_test_scope s ON s.id=1 AND s.mode='isolated-synthetic-stock-v1'
   WHERE q.ref=NEW.ref AND q.merchant=NEW.merchant AND q.actor_id=NEW.actor_id
   AND NEW.paid_ms BETWEEN q.opened_ms AND q.expires_ms
   AND NEW.proof_kind=CASE q.purpose WHEN 'purchase' THEN 'test_signed_and_lookup' ELSE 'test_founder_lookup' END
 ) THEN RAISE(ABORT,'stock receipt not eligible') END;
END;

CREATE TRIGGER agent_stock_test_receipt_project AFTER INSERT ON agent_stock_test_receipt
BEGIN
 INSERT INTO referral_credit_lots(id,agent_id,founder_id,receipt_reference,received_kobo,issued_units)
 SELECT NEW.ref,q.agent_id,q.founder_id,NEW.ref,q.base_kobo,q.units
 FROM agent_stock_test_quote q WHERE q.ref=NEW.ref;
END;
