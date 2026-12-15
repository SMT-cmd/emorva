-- Synthetic fixture only. Never in the production migration inventory.
CREATE TABLE wallet_spend_test_settlement(
 reference TEXT PRIMARY KEY REFERENCES wallet_cash_test_receipt(reference),
 settlement_identity TEXT NOT NULL UNIQUE, provider_identity TEXT NOT NULL, merchant_scope TEXT NOT NULL
) STRICT;
CREATE TRIGGER wallet_spend_test_verify_settlement BEFORE INSERT ON wallet_spend_test_settlement
WHEN NOT EXISTS (SELECT 1 FROM wallet_cash_test_receipt WHERE reference=NEW.reference
  AND provider_transaction_id=NEW.provider_identity AND merchant_scope=NEW.merchant_scope)
 OR EXISTS (SELECT 1 FROM wallet_cash_test_hold WHERE reference=NEW.reference)
BEGIN SELECT RAISE(ABORT,'settlement needs review'); END;

CREATE VIEW wallet_spend_test_context AS
 SELECT i.id,i.requester_id payer,i.recipient_id peer,a.agent_id payer_agent,b.agent_id peer_agent,
 a.merchant merchant,a.revision payer_revision,b.revision peer_revision
 FROM introduction_requests i
 JOIN members m ON m.id=i.requester_id JOIN members n ON n.id=i.recipient_id
 JOIN referral_credit_members rm ON rm.member_id=m.id JOIN referral_credit_members rn ON rn.member_id=n.id
 JOIN referral_credit_agents g ON g.agent_id=rm.agent_id AND g.state='active'
 JOIN referral_credit_agents h ON h.agent_id=rn.agent_id AND h.state='active'
 JOIN emorva_direct_test_agent_destinations a ON a.agent_id=g.agent_id AND a.reviewed=1
 JOIN emorva_direct_test_agent_destinations b ON b.agent_id=h.agent_id AND b.reviewed=1
 WHERE i.state='pending_payment' AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL
 AND m.status='active' AND m.adult_assurance_status='passed' AND n.status='active' AND n.adult_assurance_status='passed'
 AND i.intent_id IN ('friends','activity','casual','serious','marriage')
 AND julianday(i.expires_at)>julianday('now') AND a.merchant=b.merchant
 -- New wallet attempts are same-agent only; historical receipts remain readable.
 AND a.agent_id=b.agent_id
 AND NOT EXISTS(SELECT 1 FROM member_block_pairs p WHERE (p.member_a=m.id AND p.member_b=n.id) OR (p.member_b=m.id AND p.member_a=n.id))
 AND NOT EXISTS(SELECT 1 FROM member_block_closed_interactions z WHERE z.introduction_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=i.id);

CREATE TABLE wallet_spend_test_quote(
 quote_id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, member_id TEXT NOT NULL, peer_id TEXT NOT NULL,
 merchant_scope TEXT NOT NULL, payer_agent TEXT NOT NULL, peer_agent TEXT NOT NULL,
 payer_revision TEXT NOT NULL, peer_revision TEXT NOT NULL, gross_kobo INTEGER NOT NULL,
 expires_ms INTEGER NOT NULL, CHECK(gross_kobo=CASE WHEN payer_agent=peer_agent THEN 500000 ELSE 600000 END)
) STRICT;
CREATE TABLE wallet_spend_test_receipt(
 connection_id TEXT PRIMARY KEY, quote_id TEXT NOT NULL UNIQUE REFERENCES wallet_spend_test_quote(quote_id),
 spent_ms INTEGER NOT NULL
) STRICT;
CREATE VIEW wallet_spend_test_book AS
 SELECT r.connection_id,q.quote_id,q.member_id,q.merchant_scope,q.gross_kobo debit_kobo,
 100000 platform_kobo,q.payer_agent,q.peer_agent,q.payer_revision,q.peer_revision
 FROM wallet_spend_test_receipt r JOIN wallet_spend_test_quote q USING(quote_id);
CREATE VIEW wallet_spend_test_payable AS
 SELECT connection_id,member_id,merchant_scope,payer_agent AS agent_id,payer_revision AS destination_revision,
 CASE WHEN payer_agent=peer_agent THEN 400000 ELSE 250000 END payable_kobo FROM wallet_spend_test_book
 UNION ALL SELECT connection_id,member_id,merchant_scope,peer_agent,peer_revision,250000
 FROM wallet_spend_test_book WHERE payer_agent<>peer_agent;
CREATE VIEW wallet_spend_test_payable_status AS
 SELECT p.*,CASE WHEN EXISTS(SELECT 1 FROM wallet_spend_test_settlement s
  JOIN wallet_cash_test_quote f USING(reference) JOIN wallet_cash_test_hold h USING(reference)
  WHERE f.member_id=p.member_id AND s.merchant_scope=p.merchant_scope)
  THEN 'funding_review' ELSE 'recorded_not_paid' END AS state FROM wallet_spend_test_payable p;

CREATE TRIGGER wallet_spend_test_claim_guard BEFORE INSERT ON wallet_spend_test_receipt
WHEN NOT EXISTS (
 SELECT 1 FROM wallet_spend_test_quote q JOIN wallet_spend_test_context c ON c.id=q.connection_id
 WHERE q.quote_id=NEW.quote_id AND q.connection_id=NEW.connection_id
 AND q.expires_ms>NEW.spent_ms AND q.member_id=c.payer AND q.peer_id=c.peer
 AND q.payer_agent=q.peer_agent AND q.gross_kobo=500000
 AND q.merchant_scope=c.merchant AND q.payer_agent=c.payer_agent AND q.peer_agent=c.peer_agent
 AND q.payer_revision=c.payer_revision AND q.peer_revision=c.peer_revision
 AND NOT EXISTS(SELECT 1 FROM emorva_direct_test_locks l WHERE l.connection_id=c.id)
 AND NOT EXISTS(SELECT 1 FROM staged_web_connection_quotes v WHERE v.connection_id=c.id AND julianday(v.expires_at)>julianday('now'))
 AND NOT EXISTS(SELECT 1 FROM staged_web_connection_spends v WHERE v.connection_id=c.id)
 -- Holds on any settled lot freeze future spends until an explicit finance recovery.
 AND NOT EXISTS(SELECT 1 FROM wallet_spend_test_settlement s
  JOIN wallet_cash_test_quote f USING(reference) JOIN wallet_cash_test_hold h USING(reference)
  WHERE f.member_id=q.member_id AND s.merchant_scope=q.merchant_scope)
 AND (SELECT COALESCE(SUM(f.amount_kobo),0) FROM wallet_spend_test_settlement s
  JOIN wallet_cash_test_quote f USING(reference)
  WHERE f.member_id=q.member_id AND s.merchant_scope=q.merchant_scope)
  - (SELECT COALESCE(SUM(b.debit_kobo),0) FROM wallet_spend_test_book b
    WHERE b.member_id=q.member_id AND b.merchant_scope=q.merchant_scope)>=q.gross_kobo
)
BEGIN SELECT RAISE(ABORT,'wallet spend unavailable or another rail is active'); END;
CREATE TRIGGER wallet_spend_test_complete AFTER INSERT ON wallet_spend_test_receipt
BEGIN
 UPDATE introduction_requests SET state='completed',completed_at=datetime('now')
 WHERE id=NEW.connection_id AND state='pending_payment';
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'wallet spend requires review') END;
END;
CREATE TRIGGER wallet_spend_test_no_direct AFTER INSERT ON emorva_direct_test_locks
WHEN EXISTS(SELECT 1 FROM wallet_spend_test_receipt r WHERE r.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'wallet rail already used'); END;
CREATE TRIGGER wallet_spend_test_no_credit_quote BEFORE INSERT ON staged_web_connection_quotes
WHEN EXISTS(SELECT 1 FROM wallet_spend_test_receipt r WHERE r.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'wallet rail already used'); END;
CREATE TRIGGER wallet_spend_test_no_credit_spend BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM wallet_spend_test_receipt r WHERE r.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'wallet rail already used'); END;
CREATE TRIGGER wallet_spend_test_quote_no_UPDATE BEFORE UPDATE ON wallet_spend_test_quote
BEGIN SELECT RAISE(ABORT,'wallet finance evidence is immutable'); END;
CREATE TRIGGER wallet_spend_test_quote_no_DELETE BEFORE DELETE ON wallet_spend_test_quote
BEGIN SELECT RAISE(ABORT,'wallet finance evidence is immutable'); END;
CREATE TRIGGER wallet_spend_test_receipt_no_UPDATE BEFORE UPDATE ON wallet_spend_test_receipt
BEGIN SELECT RAISE(ABORT,'wallet finance evidence is immutable'); END;
CREATE TRIGGER wallet_spend_test_receipt_no_DELETE BEFORE DELETE ON wallet_spend_test_receipt
BEGIN SELECT RAISE(ABORT,'wallet finance evidence is immutable'); END;
CREATE TRIGGER wallet_spend_test_settlement_no_UPDATE BEFORE UPDATE ON wallet_spend_test_settlement
BEGIN SELECT RAISE(ABORT,'wallet finance evidence is immutable'); END;
CREATE TRIGGER wallet_spend_test_settlement_no_DELETE BEFORE DELETE ON wallet_spend_test_settlement
BEGIN SELECT RAISE(ABORT,'wallet finance evidence is immutable'); END;
-- Must be explicitly seeded in the one shared synthetic rail database.
CREATE TABLE wallet_spend_test_origin_marker(
 merchant_scope TEXT PRIMARY KEY, origin TEXT NOT NULL UNIQUE, marker TEXT NOT NULL UNIQUE
) STRICT;
