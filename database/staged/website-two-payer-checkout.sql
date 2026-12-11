-- Apply after staged website credit recovery and member blocking. New matches opt in at creation.
CREATE TABLE IF NOT EXISTS staged_website_joint_checkout (
 connection_id TEXT PRIMARY KEY REFERENCES staged_website_connections(id),
 finder_units INTEGER CHECK(finder_units IS NULL OR
  (typeof(finder_units)='integer' AND finder_units BETWEEN 1 AND 9007199254740991 AND finder_units%5=0))
);
CREATE TRIGGER IF NOT EXISTS staged_website_joint_new_connection_only
BEFORE INSERT ON staged_website_joint_checkout
WHEN NOT EXISTS (SELECT 1 FROM introduction_requests i WHERE i.id=NEW.connection_id AND i.state='requested')
 OR EXISTS (SELECT 1 FROM staged_web_connection_quotes q WHERE q.connection_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'new connection required for joint checkout'); END;
CREATE TRIGGER IF NOT EXISTS staged_website_joint_pricing_immutable
BEFORE UPDATE ON staged_website_joint_checkout
WHEN OLD.finder_units IS NOT NULL OR NEW.finder_units IS NULL OR NEW.connection_id<>OLD.connection_id
BEGIN SELECT RAISE(ABORT,'joint price is immutable'); END;
CREATE TRIGGER IF NOT EXISTS staged_website_joint_mode_immutable
BEFORE DELETE ON staged_website_joint_checkout
BEGIN SELECT RAISE(ABORT,'joint checkout is immutable'); END;

CREATE TABLE IF NOT EXISTS staged_website_joint_consents (
 connection_id TEXT NOT NULL REFERENCES staged_website_joint_checkout(connection_id),
 payer_id TEXT NOT NULL REFERENCES members(id),
 quote_id TEXT NOT NULL UNIQUE REFERENCES staged_web_connection_quotes(id),
 confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(connection_id,payer_id)
);

-- The enquiry reuses the original member and match controls in the payment statement,
-- not just the earlier HTTP membership check. No receipt can be made from expired consent.
CREATE VIEW IF NOT EXISTS staged_website_joint_ready AS
 SELECT j.connection_id,i.requester_id,i.recipient_id,j.finder_units,
  j.finder_units-j.finder_units/5 AS recipient_units,
  qf.id AS finder_quote_id,qp.id AS recipient_quote_id
 FROM staged_website_joint_checkout j
 JOIN introduction_requests i ON i.id=j.connection_id
 JOIN staged_website_joint_consents cf ON cf.connection_id=i.id AND cf.payer_id=i.requester_id
 JOIN staged_website_joint_consents cp ON cp.connection_id=i.id AND cp.payer_id=i.recipient_id
 JOIN staged_web_connection_quotes qf ON qf.id=cf.quote_id AND qf.connection_id=i.id AND qf.payer_id=i.requester_id AND qf.required_units=j.finder_units
 JOIN staged_web_connection_quotes qp ON qp.id=cp.quote_id AND qp.connection_id=i.id AND qp.payer_id=i.recipient_id AND qp.required_units=j.finder_units-j.finder_units/5
 JOIN members a ON a.id=i.requester_id
 JOIN members b ON b.id=i.recipient_id
 WHERE i.requester_id<>i.recipient_id AND i.state IN ('pending_payment','completed')
  AND i.requester_approved_at IS NOT NULL AND i.recipient_approved_at IS NOT NULL
  AND julianday(i.expires_at)>julianday('now')
  AND julianday(qf.expires_at)>julianday('now') AND julianday(qp.expires_at)>julianday('now')
  AND a.status='active' AND b.status='active' AND a.adult_assurance_status='passed' AND b.adult_assurance_status='passed'
  AND NOT EXISTS (SELECT 1 FROM member_block_pairs p WHERE p.member_a=a.id AND p.member_b=b.id)
  AND NOT EXISTS (SELECT 1 FROM member_block_closed_interactions x WHERE x.introduction_id=i.id);

-- Preserve the existing immutable finder spend and Finance case. A linked recipient
-- receipt shares that settlement and any reversal, but never exposes the finder's data.
CREATE TABLE IF NOT EXISTS staged_website_joint_peer_spends (
 id TEXT PRIMARY KEY,
 finder_spend_id TEXT NOT NULL UNIQUE REFERENCES staged_web_connection_spends(id),
 quote_id TEXT NOT NULL UNIQUE REFERENCES staged_web_connection_quotes(id),
 payer_id TEXT NOT NULL REFERENCES members(id),
 units INTEGER NOT NULL CHECK(typeof(units)='integer' AND units BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS staged_website_joint_peer_spends_payer ON staged_website_joint_peer_spends(payer_id);

CREATE TRIGGER IF NOT EXISTS staged_website_joint_spend_guard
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
   AND (SELECT COALESCE(SUM(units),0) FROM staged_website_credit_entries e WHERE e.member_id=j.recipient_id)<j.recipient_units
 ) THEN RAISE(ABORT,'joint participant shortfall') END;
END;

CREATE TRIGGER IF NOT EXISTS staged_website_joint_add_peer AFTER INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM staged_website_joint_checkout j WHERE j.connection_id=NEW.connection_id)
BEGIN
 INSERT INTO staged_website_joint_peer_spends(id,finder_spend_id,quote_id,payer_id,units,created_at)
 SELECT 'peer-'||NEW.id,NEW.id,j.recipient_quote_id,j.recipient_id,j.recipient_units,NEW.created_at
 FROM staged_website_joint_ready j WHERE j.connection_id=NEW.connection_id;
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM staged_website_joint_peer_spends s WHERE s.finder_spend_id=NEW.id
 ) THEN RAISE(ABORT,'invalid joint checkout consent') END;
END;

CREATE TRIGGER IF NOT EXISTS staged_website_joint_peer_guard
BEFORE INSERT ON staged_website_joint_peer_spends
WHEN NOT EXISTS (
 SELECT 1 FROM staged_website_joint_ready j
 JOIN staged_web_connection_spends s ON s.connection_id=j.connection_id
 WHERE s.id=NEW.finder_spend_id AND NEW.id='peer-'||s.id AND NEW.quote_id=j.recipient_quote_id
  AND NEW.payer_id=j.recipient_id AND NEW.units=j.recipient_units AND NEW.created_at=s.created_at
  AND s.payer_id=j.requester_id AND s.quote_id=j.finder_quote_id AND s.units=j.finder_units
)
BEGIN SELECT RAISE(ABORT,'invalid joint recipient spend'); END;
CREATE TRIGGER IF NOT EXISTS staged_website_joint_peer_immutable_update
BEFORE UPDATE ON staged_website_joint_peer_spends
BEGIN SELECT RAISE(ABORT,'spends are append-only'); END;
CREATE TRIGGER IF NOT EXISTS staged_website_joint_peer_immutable_delete
BEFORE DELETE ON staged_website_joint_peer_spends
BEGIN SELECT RAISE(ABORT,'spends are append-only'); END;

DROP VIEW IF EXISTS staged_website_credit_entries;
CREATE VIEW staged_website_credit_entries AS
 SELECT recipient_id AS member_id,units FROM referral_credit_allocations
 UNION ALL
 SELECT payer_id,-units FROM staged_web_connection_spends
 UNION ALL
 SELECT s.payer_id,s.units FROM staged_web_credit_reversals r
 JOIN staged_web_connection_spends s ON s.id=r.spend_id
 UNION ALL
 SELECT payer_id,-units FROM staged_website_joint_peer_spends
 UNION ALL
 SELECT p.payer_id,p.units FROM staged_web_credit_reversals r
 JOIN staged_website_joint_peer_spends p ON p.finder_spend_id=r.spend_id;

CREATE VIEW IF NOT EXISTS staged_website_member_receipts AS
 SELECT s.id,s.connection_id,s.payer_id,s.units,s.created_at,s.id AS canonical_spend_id
 FROM staged_web_connection_spends s
 UNION ALL
 SELECT p.id,s.connection_id,p.payer_id,p.units,p.created_at,s.id
 FROM staged_website_joint_peer_spends p
 JOIN staged_web_connection_spends s ON s.id=p.finder_spend_id;

-- Finance can reverse either member's reference through a single case, but cannot
-- produce a nominal pair reversal if evidence for either original debit is missing.
CREATE TRIGGER IF NOT EXISTS staged_website_joint_reverse_guard
BEFORE INSERT ON staged_web_credit_reversals
WHEN EXISTS (
 SELECT 1 FROM staged_web_connection_spends s
 JOIN staged_website_joint_checkout j ON j.connection_id=s.connection_id
 WHERE s.id=NEW.spend_id AND NOT EXISTS (
  SELECT 1 FROM staged_website_joint_peer_spends p
  JOIN introduction_requests i ON i.id=j.connection_id
  WHERE p.finder_spend_id=s.id AND p.payer_id=i.recipient_id AND p.units=j.finder_units-j.finder_units/5
 )
)
BEGIN SELECT RAISE(ABORT,'eligible Finance case required'); END;
