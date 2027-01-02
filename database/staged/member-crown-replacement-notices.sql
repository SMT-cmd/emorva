-- Member D1 only; new actual Founder flags, never historic backfill.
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
CREATE TRIGGER IF NOT EXISTS crown_flag_notice_after_grant AFTER UPDATE OF flagged ON review_tasks
WHEN OLD.flagged IS NULL AND NEW.flagged IS NOT NULL AND NEW.flag_by IS NOT NULL AND NEW.kind='crown' AND NEW.outcome IS NULL
BEGIN
 INSERT OR IGNORE INTO crown_replacement_notices(event,source,round_id,slug,member_id,created_ms)
 VALUES('flag:'||NEW.id,'flag',NEW.round,NEW.ref,NEW.applicant,NEW.flagged*1000);
END;
