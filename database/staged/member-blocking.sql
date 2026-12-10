-- Apply last: base, contact-consent, private media and website credit/outbox schemas first.
-- Only the member's authenticated choice can create a block through the application.
CREATE TABLE IF NOT EXISTS member_blocks(
 blocker_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 blocked_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(blocker_id,blocked_id),
 CHECK(blocker_id<>blocked_id)
);
CREATE INDEX IF NOT EXISTS member_blocks_reverse ON member_blocks(blocked_id,blocker_id);
CREATE VIEW IF NOT EXISTS member_block_pairs AS
 SELECT blocker_id AS member_a,blocked_id AS member_b FROM member_blocks
 UNION ALL SELECT blocked_id,blocker_id FROM member_blocks;

CREATE TABLE IF NOT EXISTS member_block_closed_interactions(
 introduction_id TEXT PRIMARY KEY REFERENCES introduction_requests(id) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS member_block_close_pair AFTER INSERT ON member_blocks
BEGIN
 INSERT OR IGNORE INTO member_block_closed_interactions(introduction_id)
 SELECT id FROM introduction_requests WHERE
 (requester_id=NEW.blocker_id AND recipient_id=NEW.blocked_id) OR
 (requester_id=NEW.blocked_id AND recipient_id=NEW.blocker_id);
 UPDATE introduction_requests SET state='cancelled' WHERE state IN ('requested','recipient_accepted','both_accepted','pending_payment')
 AND id IN(SELECT id FROM introduction_requests WHERE (requester_id=NEW.blocker_id AND recipient_id=NEW.blocked_id) OR (requester_id=NEW.blocked_id AND recipient_id=NEW.blocker_id));
 UPDATE contact_permissions SET withdrawn_at=datetime('now')
 WHERE withdrawn_at IS NULL AND introduction_id IN(SELECT id FROM introduction_requests WHERE (requester_id=NEW.blocker_id AND recipient_id=NEW.blocked_id) OR (requester_id=NEW.blocked_id AND recipient_id=NEW.blocker_id));
 UPDATE introduction_contact_consents SET withdrawn_at=datetime('now')
 WHERE withdrawn_at IS NULL AND introduction_id IN(SELECT id FROM introduction_requests WHERE (requester_id=NEW.blocker_id AND recipient_id=NEW.blocked_id) OR (requester_id=NEW.blocked_id AND recipient_id=NEW.blocker_id));
 UPDATE staged_telegram_media_grants SET revoked_at=datetime('now')
 WHERE revoked_at IS NULL AND connection_id IN(SELECT id FROM introduction_requests WHERE (requester_id=NEW.blocker_id AND recipient_id=NEW.blocked_id) OR (requester_id=NEW.blocked_id AND recipient_id=NEW.blocker_id));
 DELETE FROM staged_website_outbox WHERE connection_id IN(SELECT id FROM introduction_requests WHERE (requester_id=NEW.blocker_id AND recipient_id=NEW.blocked_id) OR (requester_id=NEW.blocked_id AND recipient_id=NEW.blocker_id));
END;

CREATE TRIGGER IF NOT EXISTS member_block_prevent_new_request BEFORE INSERT ON introduction_requests
WHEN EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=NEW.requester_id AND member_b=NEW.recipient_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_state_reopen BEFORE UPDATE OF state ON introduction_requests
WHEN NEW.state IN ('requested','recipient_accepted','both_accepted','pending_payment','paid','completed')
 AND EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;

CREATE TRIGGER IF NOT EXISTS member_block_prevent_quote BEFORE INSERT ON staged_web_connection_quotes
WHEN EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_spend BEFORE INSERT ON staged_web_connection_spends
WHEN EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_outbox BEFORE INSERT ON staged_website_outbox
WHEN EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.connection_id)
BEGIN SELECT RAISE(IGNORE); END;

CREATE TRIGGER IF NOT EXISTS member_block_prevent_consent_insert BEFORE INSERT ON introduction_contact_consents
WHEN EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.introduction_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_consent_restore BEFORE UPDATE ON introduction_contact_consents
WHEN NEW.withdrawn_at IS NULL AND EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.introduction_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_legacy_consent_insert BEFORE INSERT ON contact_permissions
WHEN EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.introduction_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_legacy_consent_restore BEFORE UPDATE ON contact_permissions
WHEN NEW.withdrawn_at IS NULL AND EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.introduction_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_media_grant BEFORE INSERT ON staged_telegram_media_grants
WHEN EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
CREATE TRIGGER IF NOT EXISTS member_block_prevent_media_restore BEFORE UPDATE ON staged_telegram_media_grants
WHEN NEW.revoked_at IS NULL AND EXISTS(SELECT 1 FROM member_block_closed_interactions WHERE introduction_id=NEW.connection_id)
BEGIN SELECT RAISE(ABORT,'connection unavailable'); END;
