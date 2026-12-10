-- Staging only. Import the agent credit schema first.
-- These quotes must be issued by the future standalone web checkout after independent web sign-in.
-- Nothing in Telegram creates quotes, settles requests, or releases contacts.
CREATE TABLE IF NOT EXISTS staged_web_connection_quotes (
 id TEXT PRIMARY KEY,
 connection_id TEXT NOT NULL REFERENCES introduction_requests(id),
 payer_id TEXT NOT NULL REFERENCES members(id),
 required_units INTEGER NOT NULL CHECK(typeof(required_units)='integer' AND required_units BETWEEN 1 AND 9007199254740991),
 expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staged_web_connection_spends (
 id TEXT PRIMARY KEY,
 quote_id TEXT NOT NULL UNIQUE REFERENCES staged_web_connection_quotes(id),
 connection_id TEXT NOT NULL UNIQUE REFERENCES introduction_requests(id),
 payer_id TEXT NOT NULL REFERENCES members(id),
 units INTEGER NOT NULL CHECK(typeof(units)='integer' AND units BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS staged_web_connection_spends_payer ON staged_web_connection_spends(payer_id);
CREATE INDEX IF NOT EXISTS staged_web_credit_allocation_recipient ON referral_credit_allocations(recipient_id);
CREATE TRIGGER IF NOT EXISTS staged_web_connection_spend_guard BEFORE INSERT ON staged_web_connection_spends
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
 (SELECT COALESCE(SUM(units),0) FROM referral_credit_allocations WHERE recipient_id=NEW.payer_id)
 -(SELECT COALESCE(SUM(units),0) FROM staged_web_connection_spends WHERE payer_id=NEW.payer_id)<NEW.units
 THEN RAISE(ABORT,'insufficient website credits') END;
END;
CREATE TRIGGER IF NOT EXISTS staged_web_connection_spend_immutable_update BEFORE UPDATE ON staged_web_connection_spends BEGIN SELECT RAISE(ABORT,'spends are append-only'); END;
CREATE TRIGGER IF NOT EXISTS staged_web_connection_spend_immutable_delete BEFORE DELETE ON staged_web_connection_spends BEGIN SELECT RAISE(ABORT,'spends are append-only'); END;
