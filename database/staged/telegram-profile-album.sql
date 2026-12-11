-- Apply after website-paid-workflow.sql and member-blocking.sql.
-- Telegram file handles are private server data. They are never returned to website clients.
CREATE TABLE IF NOT EXISTS telegram_profile_album_settings (
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 privacy_nonce TEXT NOT NULL,
 privacy_message_id INTEGER NOT NULL DEFAULT 0 CHECK(privacy_message_id>=0),
 clear_through_message_id INTEGER NOT NULL DEFAULT 0 CHECK(clear_through_message_id>=0)
);
CREATE TABLE IF NOT EXISTS telegram_profile_album_files (
 id TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 telegram_user_id TEXT NOT NULL,
 telegram_message_id INTEGER NOT NULL CHECK(telegram_message_id>0),
 file_id TEXT NOT NULL,
 file_unique_id TEXT NOT NULL,
 media_type TEXT NOT NULL CHECK(media_type IN ('photo','video')),
 share_nonce TEXT,
 UNIQUE(member_id, file_unique_id)
);
CREATE INDEX IF NOT EXISTS telegram_profile_album_owner ON telegram_profile_album_files(member_id,media_type,telegram_message_id);
CREATE TABLE IF NOT EXISTS telegram_profile_album_deliveries (
 connection_id TEXT NOT NULL REFERENCES introduction_requests(id) ON DELETE CASCADE,
 scope TEXT NOT NULL CHECK(scope IN ('preview','mutual')),
 owner_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 recipient_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 recipient_telegram_id TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','rejected','unknown','revoked')),
 claim_id TEXT,
 PRIMARY KEY(connection_id,scope),
 CHECK(owner_id<>recipient_id)
);
CREATE TABLE IF NOT EXISTS telegram_profile_album_delivery_files (
 connection_id TEXT NOT NULL,
 scope TEXT NOT NULL,
 file_id TEXT NOT NULL REFERENCES telegram_profile_album_files(id) ON DELETE CASCADE,
 share_nonce TEXT NOT NULL,
 PRIMARY KEY(connection_id,scope,file_id),
 FOREIGN KEY(connection_id,scope) REFERENCES telegram_profile_album_deliveries(connection_id,scope) ON DELETE CASCADE
);
CREATE TRIGGER IF NOT EXISTS telegram_profile_album_snapshot AFTER INSERT ON telegram_profile_album_deliveries
BEGIN
 INSERT INTO telegram_profile_album_delivery_files(connection_id,scope,file_id,share_nonce)
 SELECT NEW.connection_id,NEW.scope,f.id,f.share_nonce FROM telegram_profile_album_files f
 JOIN members m ON m.id=f.member_id AND m.telegram_user_id=f.telegram_user_id
 WHERE f.member_id=NEW.owner_id AND f.share_nonce IS NOT NULL
 ORDER BY f.telegram_message_id,f.id LIMIT 10;
END;

-- Never carry one Telegram account's album or command history to a replacement account.
CREATE TRIGGER IF NOT EXISTS telegram_profile_album_unlink AFTER UPDATE OF telegram_user_id,status ON members
WHEN OLD.telegram_user_id IS NOT NEW.telegram_user_id OR (NEW.status='deleted' AND OLD.status<>'deleted')
BEGIN
 DELETE FROM telegram_profile_album_settings WHERE member_id=NEW.id;
 DELETE FROM telegram_profile_album_files WHERE member_id=NEW.id;
 UPDATE telegram_profile_album_deliveries SET state='revoked'
 WHERE state='pending' AND (owner_id=NEW.id OR recipient_id=NEW.id);
END;
