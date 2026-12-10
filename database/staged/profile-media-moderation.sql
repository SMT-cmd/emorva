-- Additive. Existing members/profile_media, member features, and founder roles first.
CREATE TABLE IF NOT EXISTS staged_media_review_proofs(
 media_id TEXT NOT NULL REFERENCES profile_media(id) ON DELETE CASCADE,
 reviewer_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 reviewed_etag TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 PRIMARY KEY (media_id, reviewer_id)
);
CREATE INDEX IF NOT EXISTS idx_media_review_proof_expiry ON staged_media_review_proofs(expires_at);
CREATE TABLE IF NOT EXISTS staged_media_moderation_audit(
 media_id TEXT PRIMARY KEY,
 reviewer_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('approved', 'rejected')),
 reason TEXT NOT NULL CHECK(
  (status='approved' AND reason='policy_passed') OR
  (status='rejected' AND reason IN ('policy_violation','identity_not_eligible','unavailable'))
 ),
 reviewed_etag TEXT,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 CHECK(status='rejected' OR reviewed_etag IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_media_moderation_queue ON profile_media(moderation_status,created_at,id);

CREATE TRIGGER IF NOT EXISTS staged_media_audit_apply
AFTER INSERT ON staged_media_moderation_audit
BEGIN
 UPDATE profile_media SET moderation_status=NEW.status,audience='hidden'
 WHERE id=NEW.media_id AND moderation_status='pending';
END;
CREATE TRIGGER IF NOT EXISTS staged_media_audit_no_edit
BEFORE UPDATE ON staged_media_moderation_audit
BEGIN
 SELECT RAISE(ABORT,'moderation audit is append-only');
END;
CREATE TRIGGER IF NOT EXISTS staged_media_audit_no_delete
BEFORE DELETE ON staged_media_moderation_audit
BEGIN
 SELECT RAISE(ABORT,'moderation audit is append-only');
END;
