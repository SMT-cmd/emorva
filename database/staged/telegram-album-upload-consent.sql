-- Apply after telegram-profile-album.sql; no automatic consent for existing albums.
CREATE TABLE IF NOT EXISTS staged_telegram_album_upload_consent (
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 telegram_user_id TEXT NOT NULL,
 prompt_nonce TEXT NOT NULL,
 accepted_after_message_id INTEGER CHECK(accepted_after_message_id>0),
 accepted_at TEXT
);
CREATE TRIGGER IF NOT EXISTS staged_telegram_upload_consent_unlink
AFTER UPDATE OF telegram_user_id,status ON members
WHEN OLD.telegram_user_id IS NOT NEW.telegram_user_id OR (NEW.status='deleted' AND OLD.status<>'deleted')
BEGIN
 DELETE FROM staged_telegram_album_upload_consent WHERE member_id=NEW.id;
END;
