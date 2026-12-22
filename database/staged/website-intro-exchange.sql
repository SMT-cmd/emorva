-- Apply after website-paid-workflow and Telegram profile album migrations.
-- Only new requests explicitly marked by the staged module use this sequence.
CREATE TABLE IF NOT EXISTS staged_intro_exchanges (
 connection_id TEXT PRIMARY KEY REFERENCES staged_website_connections(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS staged_intro_final_consents (
 connection_id TEXT NOT NULL REFERENCES staged_intro_exchanges(connection_id) ON DELETE CASCADE,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(connection_id,member_id)
);
CREATE TRIGGER IF NOT EXISTS staged_intro_final_consent_gate
BEFORE UPDATE OF state ON introduction_requests
WHEN NEW.state='pending_payment' AND OLD.state<>NEW.state
 AND EXISTS(SELECT 1 FROM staged_intro_exchanges x WHERE x.connection_id=NEW.id)
 AND (NOT EXISTS(SELECT 1 FROM staged_intro_final_consents WHERE connection_id=NEW.id AND member_id=NEW.requester_id)
  OR NOT EXISTS(SELECT 1 FROM staged_intro_final_consents WHERE connection_id=NEW.id AND member_id=NEW.recipient_id))
BEGIN
 SELECT RAISE(ABORT,'Both participants must confirm the introduction.');
END;
