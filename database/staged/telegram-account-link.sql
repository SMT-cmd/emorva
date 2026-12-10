-- For a future standalone website session. Never create a link from a Telegram chat alone.
CREATE TABLE IF NOT EXISTS staged_telegram_account_links(
 id TEXT PRIMARY KEY,
 web_member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 token_hash TEXT NOT NULL UNIQUE CHECK(length(token_hash)=64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
 expires_at INTEGER NOT NULL CHECK(typeof(expires_at)='integer' AND expires_at>0),
 claimed_telegram_id TEXT CHECK(length(claimed_telegram_id) BETWEEN 1 AND 20 AND claimed_telegram_id NOT GLOB '*[^0-9]*'),
 claimed_at INTEGER,
 approved_at INTEGER
);
CREATE TRIGGER IF NOT EXISTS staged_telegram_account_link_guard BEFORE UPDATE OF approved_at ON staged_telegram_account_links
WHEN NEW.approved_at IS NOT NULL
BEGIN
 SELECT CASE WHEN OLD.approved_at IS NOT NULL OR OLD.claimed_telegram_id IS NULL OR OLD.claimed_at IS NULL
 OR OLD.expires_at<=unixepoch('now') OR NEW.claimed_telegram_id IS NOT OLD.claimed_telegram_id
 OR NEW.web_member_id IS NOT OLD.web_member_id
 THEN RAISE(ABORT,'link expired or unavailable') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM members WHERE id=OLD.web_member_id AND status IN ('active','pending') AND (telegram_user_id IS NULL OR telegram_user_id=OLD.claimed_telegram_id))
 OR EXISTS(SELECT 1 FROM members WHERE telegram_user_id=OLD.claimed_telegram_id AND id<>OLD.web_member_id)
 THEN RAISE(ABORT,'account cannot be linked automatically') END;
END;
CREATE TRIGGER IF NOT EXISTS staged_telegram_account_link_member AFTER UPDATE OF approved_at ON staged_telegram_account_links
WHEN NEW.approved_at IS NOT NULL AND OLD.approved_at IS NULL
BEGIN
 UPDATE members SET telegram_user_id=NEW.claimed_telegram_id WHERE id=NEW.web_member_id;
END;
