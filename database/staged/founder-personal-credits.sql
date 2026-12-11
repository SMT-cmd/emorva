-- Apply after website-two-payer-checkout.sql and existing staged migrations.
-- Founder service entitlement, not purchased credit or agent stock. Historical
-- receipts and balances remain unchanged; only future actual settlements are tagged.
CREATE TABLE IF NOT EXISTS staged_website_founder_sponsorships (
 receipt_id TEXT PRIMARY KEY,
 canonical_spend_id TEXT NOT NULL REFERENCES staged_web_connection_spends(id),
 payer_id TEXT NOT NULL REFERENCES members(id),
 units INTEGER NOT NULL CHECK(typeof(units)='integer' AND units>0),
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(canonical_spend_id,payer_id)
);
CREATE TRIGGER IF NOT EXISTS founder_sponsorship_guard BEFORE INSERT ON staged_website_founder_sponsorships
WHEN NOT EXISTS(SELECT 1 FROM staged_website_member_receipts s JOIN staged_founder_roles f ON f.member_id=s.payer_id
 JOIN members m ON m.id=s.payer_id AND m.status='active' AND m.adult_assurance_status='passed'
 WHERE s.id=NEW.receipt_id AND s.canonical_spend_id=NEW.canonical_spend_id AND s.payer_id=NEW.payer_id AND s.units=NEW.units)
BEGIN SELECT RAISE(ABORT,'verified founder settlement required'); END;
CREATE TRIGGER IF NOT EXISTS founder_sponsorship_no_update BEFORE UPDATE ON staged_website_founder_sponsorships
BEGIN SELECT RAISE(ABORT,'founder sponsorships are append-only'); END;
CREATE TRIGGER IF NOT EXISTS founder_sponsorship_no_delete BEFORE DELETE ON staged_website_founder_sponsorships
BEGIN SELECT RAISE(ABORT,'founder sponsorships are append-only'); END;
CREATE TRIGGER IF NOT EXISTS founder_sponsor_finder AFTER INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=NEW.payer_id)
BEGIN
 INSERT INTO staged_website_founder_sponsorships(receipt_id,canonical_spend_id,payer_id,units)
 VALUES(NEW.id,NEW.id,NEW.payer_id,NEW.units);
END;
CREATE TRIGGER IF NOT EXISTS founder_sponsor_peer AFTER INSERT ON staged_website_joint_peer_spends
WHEN EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=NEW.payer_id)
BEGIN
 INSERT INTO staged_website_founder_sponsorships(receipt_id,canonical_spend_id,payer_id,units)
 VALUES(NEW.id,NEW.finder_spend_id,NEW.payer_id,NEW.units);
END;
-- Reuse all original quote, consent, member eligibility and peer balance checks.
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
 NOT EXISTS (SELECT 1 FROM staged_founder_roles WHERE member_id=NEW.payer_id) AND
 (SELECT COALESCE(SUM(units),0) FROM staged_website_credit_entries WHERE member_id=NEW.payer_id)<NEW.units
 THEN RAISE(ABORT,'insufficient website credits') END;
END;

DROP TRIGGER IF EXISTS staged_website_joint_spend_guard;
CREATE TRIGGER staged_website_joint_spend_guard
BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=NEW.connection_id)
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM staged_website_joint_ready j
  WHERE j.connection_id=NEW.connection_id AND j.requester_id=NEW.payer_id
   AND j.finder_quote_id=NEW.quote_id AND j.finder_units=NEW.units
 ) THEN RAISE(ABORT,'invalid joint checkout consent') END;
 SELECT CASE WHEN EXISTS (
  SELECT 1 FROM staged_website_joint_ready j WHERE j.connection_id=NEW.connection_id
   AND NOT EXISTS(SELECT 1 FROM staged_founder_roles WHERE member_id=j.recipient_id)
   AND (SELECT COALESCE(SUM(units),0) FROM staged_website_credit_entries e WHERE e.member_id=j.recipient_id)<j.recipient_units
 ) THEN RAISE(ABORT,'joint participant shortfall') END;
END;


DROP VIEW IF EXISTS staged_website_credit_entries;
CREATE VIEW staged_website_credit_entries AS
 SELECT recipient_id AS member_id,units FROM referral_credit_allocations
 UNION ALL
 SELECT payer_id,-units FROM staged_web_connection_spends s WHERE NOT EXISTS(SELECT 1 FROM staged_website_founder_sponsorships f WHERE f.receipt_id=s.id)
 UNION ALL
 SELECT s.payer_id,s.units FROM staged_web_credit_reversals r
 JOIN staged_web_connection_spends s ON s.id=r.spend_id
 WHERE NOT EXISTS(SELECT 1 FROM staged_website_founder_sponsorships f WHERE f.receipt_id=s.id)
 UNION ALL
 SELECT payer_id,-units FROM staged_website_joint_peer_spends p WHERE NOT EXISTS(SELECT 1 FROM staged_website_founder_sponsorships f WHERE f.receipt_id=p.id)
 UNION ALL
 SELECT p.payer_id,p.units FROM staged_web_credit_reversals r
 JOIN staged_website_joint_peer_spends p ON p.finder_spend_id=r.spend_id
 WHERE NOT EXISTS(SELECT 1 FROM staged_website_founder_sponsorships f WHERE f.receipt_id=p.id);


-- A completion marker, created only after the guards, receipts and balance view.
CREATE VIEW IF NOT EXISTS staged_website_founder_credit_ready AS SELECT 1 AS ready;
