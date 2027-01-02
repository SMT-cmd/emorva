-- Dedicated Crown D1 only. Additive; no retroactive notices.
CREATE TABLE IF NOT EXISTS crown_replacement_notices (
 event TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('declined','flag')),
 round_id TEXT NOT NULL, slug TEXT NOT NULL, member_id TEXT NOT NULL,
 created_ms INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'queued'
 CHECK(state IN ('queued','email_queued','sending','accepted','check','unavailable','cancelled')),
 channel TEXT CHECK(channel IN ('telegram','email')), attempted_ms INTEGER,
 accepted_ms INTEGER, receipt TEXT
);
CREATE INDEX IF NOT EXISTS crown_replacement_notice_queue ON crown_replacement_notices(state,created_ms);
CREATE INDEX IF NOT EXISTS crown_replacement_notice_member ON crown_replacement_notices(member_id,created_ms);
CREATE TRIGGER IF NOT EXISTS crown_declined_notice_after_grant AFTER INSERT ON crown_declined_portrait_permits
BEGIN
 INSERT OR IGNORE INTO crown_replacement_notices(event,source,round_id,slug,member_id,created_ms)
 SELECT 'declined:'||NEW.replacement_photo_key,'declined',NEW.round_id,NEW.slug,member_id,NEW.requested_ms
 FROM crown_entries WHERE round_id=NEW.round_id AND slug=NEW.slug;
END;
