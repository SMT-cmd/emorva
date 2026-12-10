-- Staging only. Metadata, not photo/video bytes. Every grant is per recipient and per file.
CREATE TABLE IF NOT EXISTS staged_telegram_media_grants(
 connection_id TEXT NOT NULL REFERENCES introduction_requests(id) ON DELETE CASCADE,
 media_id TEXT NOT NULL REFERENCES profile_media(id) ON DELETE CASCADE,
 recipient_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 scope TEXT NOT NULL CHECK(scope IN ('preview','mutual')),
 granted_at TEXT NOT NULL DEFAULT (datetime('now')),
 revoked_at TEXT,
 PRIMARY KEY(connection_id,media_id,recipient_id,scope)
);
