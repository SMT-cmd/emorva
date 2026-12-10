-- Staging only. Apply after schema.sql, agent-credit-ledger.sql, and telegram-web-session.sql.
-- Challenges are operator-provisioned; this table is not writable by an anonymous client.
CREATE TABLE IF NOT EXISTS staged_telegram_founder_pairings (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
 telegram_user_id TEXT NOT NULL CHECK(length(telegram_user_id) BETWEEN 1 AND 16 AND telegram_user_id NOT GLOB '*[^0-9]*' AND substr(telegram_user_id,1,1)<>'0'),
 operator_reference TEXT NOT NULL CHECK(length(operator_reference) BETWEEN 4 AND 64),
 issued_at INTEGER NOT NULL DEFAULT (unixepoch()),
 expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer' AND expires_at>issued_at AND expires_at<=issued_at+900),
 redeemed_member_id TEXT REFERENCES members(id),
 redeemed_at INTEGER,
 revoked_at INTEGER,
 CHECK((redeemed_member_id IS NULL)=(redeemed_at IS NULL)),
 CHECK(redeemed_at IS NULL OR (redeemed_at>=issued_at AND redeemed_at<expires_at)),
 CHECK(revoked_at IS NULL OR (revoked_at>=issued_at AND (redeemed_at IS NULL OR revoked_at>=redeemed_at)))
);
CREATE UNIQUE INDEX IF NOT EXISTS staged_telegram_founder_one_live_pairing
 ON staged_telegram_founder_pairings(telegram_user_id) WHERE redeemed_at IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS staged_telegram_founder_pairing_member
 ON staged_telegram_founder_pairings(redeemed_member_id,telegram_user_id);

CREATE TRIGGER IF NOT EXISTS staged_telegram_founder_unclaimed_on_issue
BEFORE INSERT ON staged_telegram_founder_pairings
WHEN NEW.redeemed_at IS NOT NULL OR NEW.revoked_at IS NOT NULL
BEGIN
 SELECT RAISE(ABORT,'founder challenge must be issued unclaimed');
END;

CREATE TRIGGER IF NOT EXISTS staged_telegram_founder_safe_transition
BEFORE UPDATE ON staged_telegram_founder_pairings
BEGIN
 SELECT CASE WHEN
  NEW.token_hash IS NOT OLD.token_hash OR
  NEW.telegram_user_id IS NOT OLD.telegram_user_id OR
  NEW.operator_reference IS NOT OLD.operator_reference OR
  NEW.issued_at IS NOT OLD.issued_at OR NEW.expires_at IS NOT OLD.expires_at OR
  OLD.revoked_at IS NOT NULL
 THEN RAISE(ABORT,'founder audit fields are immutable') END;
 SELECT CASE WHEN NEW.revoked_at IS NOT NULL AND (
  NEW.redeemed_at IS NOT OLD.redeemed_at OR NEW.redeemed_member_id IS NOT OLD.redeemed_member_id
 ) THEN RAISE(ABORT,'revocation must preserve redemption history') END;
 SELECT CASE WHEN NEW.revoked_at IS NULL AND (
  OLD.redeemed_at IS NOT NULL OR NEW.redeemed_at IS NULL OR
  NEW.redeemed_at<>unixepoch() OR
  NEW.redeemed_member_id IS NULL OR
  EXISTS(SELECT 1 FROM members m WHERE m.telegram_user_id=NEW.telegram_user_id
   AND (m.id<>NEW.redeemed_member_id OR m.status NOT IN ('active','pending'))) OR
  EXISTS(SELECT 1 FROM members m WHERE m.id=NEW.redeemed_member_id
   AND m.telegram_user_id IS NOT NEW.telegram_user_id)
 ) THEN RAISE(ABORT,'founder challenge cannot be redeemed') END;
 -- Create the still-pending member only if the audited redemption UPDATE
 -- actually matches. SQLite rolls this insert back if the statement fails.
 INSERT INTO members(id,telegram_user_id)
 SELECT NEW.redeemed_member_id,NEW.telegram_user_id
 WHERE NEW.revoked_at IS NULL AND NEW.redeemed_at IS NOT NULL
 ON CONFLICT(telegram_user_id) DO NOTHING;
END;

CREATE TRIGGER IF NOT EXISTS staged_telegram_founder_grant_on_redeem
AFTER UPDATE OF redeemed_at ON staged_telegram_founder_pairings
WHEN OLD.redeemed_at IS NULL AND NEW.redeemed_at IS NOT NULL AND NEW.revoked_at IS NULL
BEGIN
 INSERT INTO staged_founder_roles(member_id) VALUES(NEW.redeemed_member_id)
 ON CONFLICT(member_id) DO NOTHING;
 -- Rotate existing sessions at privilege elevation. The founder starts a fresh
 -- Telegram-to-website sign-in after pairing.
 DELETE FROM telegram_web_sessions WHERE member_id=NEW.redeemed_member_id;
 DELETE FROM telegram_web_handoffs WHERE member_id=NEW.redeemed_member_id;
END;

CREATE TRIGGER IF NOT EXISTS staged_telegram_founder_sessions_on_revoke
AFTER UPDATE OF revoked_at ON staged_telegram_founder_pairings
WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL AND NEW.redeemed_member_id IS NOT NULL
BEGIN
 DELETE FROM telegram_web_sessions WHERE member_id=NEW.redeemed_member_id;
 DELETE FROM telegram_web_handoffs WHERE member_id=NEW.redeemed_member_id;
END;
