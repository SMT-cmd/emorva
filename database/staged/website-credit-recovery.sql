-- Staged only. Apply after operations-roles, agent-credit-ledger, web-credit-spending, and website-paid-workflow.
-- A reversal restores website-wallet units only; it never issues money, cash refunds, or agent stock.
CREATE TABLE IF NOT EXISTS staged_web_credit_reversals (
 id TEXT PRIMARY KEY,
 spend_id TEXT NOT NULL UNIQUE REFERENCES staged_web_connection_spends(id),
 reviewed_by TEXT NOT NULL REFERENCES members(id),
 case_ref TEXT NOT NULL UNIQUE CHECK(length(case_ref) BETWEEN 3 AND 80 AND case_ref NOT GLOB '*[^A-Za-z0-9_-]*'),
 reason TEXT NOT NULL CHECK(reason IN ('service_unavailable','support_dispute','verified_error')),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Both read and write use this scope. A role revoked before a statement
-- runs cannot authorize it; a current or past supplying agent is conflicted.
CREATE VIEW IF NOT EXISTS staged_finance_operators AS
 SELECT r.member_id FROM staged_operations_roles r
 JOIN members m ON m.id=r.member_id
 WHERE r.role='finance' AND r.revoked_at IS NULL AND m.status='active';

CREATE VIEW IF NOT EXISTS staged_finance_visible_connections AS
 SELECT w.id AS connection_id,f.member_id AS operator_id
 FROM staged_website_connections w JOIN introduction_requests i ON i.id=w.id
 CROSS JOIN staged_finance_operators f
 WHERE f.member_id NOT IN (i.requester_id,i.recipient_id)
 AND NOT EXISTS (
  SELECT 1 FROM referral_credit_members l
  WHERE l.member_id IN (i.requester_id,i.recipient_id) AND l.agent_id=f.member_id
 )
 AND NOT EXISTS (
  SELECT 1 FROM referral_credit_allocations a
  WHERE a.recipient_id IN (i.requester_id,i.recipient_id) AND a.agent_id=f.member_id
 );

DROP TRIGGER IF EXISTS staged_web_credit_reverse_guard;
CREATE TRIGGER staged_web_credit_reverse_guard BEFORE INSERT ON staged_web_credit_reversals
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM staged_web_connection_spends s
  JOIN staged_finance_visible_connections v ON v.connection_id=s.connection_id AND v.operator_id=NEW.reviewed_by
  JOIN introduction_requests i ON i.id=v.connection_id
  WHERE s.id=NEW.spend_id AND i.state='completed' AND s.payer_id=i.requester_id
 ) THEN RAISE(ABORT,'eligible Finance case required') END;
END;

CREATE TRIGGER IF NOT EXISTS staged_web_credit_reverse_access AFTER INSERT ON staged_web_credit_reversals
BEGIN
 UPDATE introduction_requests SET state='cancelled'
 WHERE id=(SELECT connection_id FROM staged_web_connection_spends WHERE id=NEW.spend_id);
 UPDATE introduction_contact_consents SET withdrawn_at=COALESCE(withdrawn_at,datetime('now'))
 WHERE introduction_id=(SELECT connection_id FROM staged_web_connection_spends WHERE id=NEW.spend_id);
END;

CREATE TRIGGER IF NOT EXISTS staged_web_credit_reverse_no_update BEFORE UPDATE ON staged_web_credit_reversals
BEGIN SELECT RAISE(ABORT,'credit reversals are append-only'); END;
CREATE TRIGGER IF NOT EXISTS staged_web_credit_reverse_no_delete BEFORE DELETE ON staged_web_credit_reversals
BEGIN SELECT RAISE(ABORT,'credit reversals are append-only'); END;

-- One canonical balance formula for both the read model and the transactional debit guard.
CREATE VIEW IF NOT EXISTS staged_website_credit_entries AS
 SELECT recipient_id AS member_id,units FROM referral_credit_allocations
 UNION ALL
 SELECT payer_id AS member_id,-units FROM staged_web_connection_spends
 UNION ALL
 SELECT s.payer_id AS member_id,s.units FROM staged_web_credit_reversals r
 JOIN staged_web_connection_spends s ON s.id=r.spend_id;

DROP TRIGGER IF EXISTS staged_web_connection_spend_guard;
CREATE TRIGGER staged_web_connection_spend_guard BEFORE INSERT ON staged_web_connection_spends
BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM staged_web_connection_quotes q JOIN introduction_requests r ON r.id=q.connection_id
  JOIN members a ON a.id=r.requester_id JOIN members b ON b.id=r.recipient_id
  WHERE q.id=NEW.quote_id AND q.connection_id=NEW.connection_id AND q.payer_id=NEW.payer_id
  AND q.required_units=NEW.units AND r.requester_id=NEW.payer_id
  AND julianday(q.expires_at)>julianday('now') AND julianday(r.expires_at)>julianday('now')
  AND r.state IN ('both_accepted','pending_payment') AND r.requester_approved_at IS NOT NULL AND r.recipient_approved_at IS NOT NULL
  AND a.status='active' AND b.status='active' AND a.adult_assurance_status='passed' AND b.adult_assurance_status='passed'
 ) THEN RAISE(ABORT,'invalid web quote or consent') END;
 SELECT CASE WHEN
 (SELECT COALESCE(SUM(units),0) FROM staged_website_credit_entries WHERE member_id=NEW.payer_id)<NEW.units
 THEN RAISE(ABORT,'insufficient website credits') END;
END;
