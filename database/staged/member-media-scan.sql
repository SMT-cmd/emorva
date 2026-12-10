-- Apply after the baseline profile media, moderation, consent and member-block schemas.
-- A receipt is for the private object version that actually passed the scanner.
CREATE TABLE IF NOT EXISTS staged_member_media_scans (
 media_id TEXT PRIMARY KEY REFERENCES profile_media(id) ON DELETE CASCADE,
 storage_etag TEXT NOT NULL CHECK(length(storage_etag) BETWEEN 1 AND 200),
 scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
);
