-- Private, consented profile-photo review; never an age or identity assurance decision.
-- D1 enforces foreign keys by default; the caller must use foreign-key enforcement.
CREATE TABLE IF NOT EXISTS agent_profile_review_permissions(
 agent_id TEXT PRIMARY KEY REFERENCES referral_credit_agents(agent_id),
 granted_by TEXT NOT NULL REFERENCES staged_founder_roles(member_id),
 granted_at INTEGER NOT NULL DEFAULT (unixepoch()),
 revoked_at INTEGER,
 CHECK(agent_id<>granted_by)
);
CREATE VIEW IF NOT EXISTS agent_profile_reviewers AS
 SELECT a.agent_id,a.display_name FROM website_verified_credit_agents a
 JOIN agent_profile_review_permissions p ON p.agent_id=a.agent_id AND p.revoked_at IS NULL
 JOIN members m ON m.id=a.agent_id AND m.status='active' AND m.adult_assurance_status='passed'
 WHERE NOT EXISTS(SELECT 1 FROM staged_founder_roles f WHERE f.member_id=a.agent_id);
CREATE TABLE IF NOT EXISTS agent_profile_reviews(
 id TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','retake','rejected','escalated','withdrawn','expired')),
 created_at INTEGER NOT NULL DEFAULT (unixepoch()),
 expires_at INTEGER NOT NULL,
 decided_at INTEGER,
 decided_by TEXT REFERENCES members(id),
 CHECK(member_id<>agent_id),
 CHECK(expires_at>created_at),
 CHECK((state='pending' AND decided_at IS NULL AND decided_by IS NULL) OR
       (state<>'pending' AND decided_at IS NOT NULL AND decided_by IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS agent_profile_review_one_pending ON agent_profile_reviews(member_id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS agent_profile_review_queue ON agent_profile_reviews(agent_id,state,expires_at);
CREATE INDEX IF NOT EXISTS agent_profile_review_history ON agent_profile_reviews(member_id,created_at);
CREATE TABLE IF NOT EXISTS agent_profile_review_photos(
 review_id TEXT NOT NULL REFERENCES agent_profile_reviews(id),
 slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),
 storage_key TEXT NOT NULL UNIQUE,
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 etag TEXT NOT NULL,
 mime TEXT NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp')),
 byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 4194304),
 PRIMARY KEY(review_id,slot),
 UNIQUE(review_id,sha256),
 CHECK(storage_key='profile-review/'||review_id||'/'||slot)
);
CREATE TABLE IF NOT EXISTS agent_profile_review_audit(
 id INTEGER PRIMARY KEY,
 review_id TEXT REFERENCES agent_profile_reviews(id),
 actor_id TEXT NOT NULL REFERENCES members(id),
 subject_id TEXT NOT NULL REFERENCES members(id),
 event TEXT NOT NULL CHECK(event IN ('submitted','approved','retake','rejected','escalated','withdrawn','expired','photo_view','grant','revoke')),
 created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS agent_profile_review_reads(
 review_id TEXT NOT NULL REFERENCES agent_profile_reviews(id),
 slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 3),
 actor_id TEXT NOT NULL REFERENCES members(id),
 read_at INTEGER NOT NULL DEFAULT (unixepoch()),
 PRIMARY KEY(review_id,slot,actor_id),
 FOREIGN KEY(review_id,slot) REFERENCES agent_profile_review_photos(review_id,slot)
);
CREATE TRIGGER IF NOT EXISTS profile_review_read_guard BEFORE INSERT ON agent_profile_review_reads
WHEN NOT EXISTS(SELECT 1 FROM agent_profile_reviews r JOIN agent_profile_reviewers a ON a.agent_id=r.agent_id WHERE r.id=NEW.review_id AND r.agent_id=NEW.actor_id AND r.state='pending' AND r.expires_at>unixepoch() AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=r.member_id AND b.member_b=r.agent_id))
BEGIN SELECT RAISE(ABORT,'review photo unavailable'); END;
CREATE TRIGGER IF NOT EXISTS profile_review_insert_guard BEFORE INSERT ON agent_profile_reviews
BEGIN
 SELECT CASE WHEN NEW.state<>'pending' OR NOT EXISTS(SELECT 1 FROM agent_profile_reviewers WHERE agent_id=NEW.agent_id)
  OR NOT EXISTS(SELECT 1 FROM members WHERE id=NEW.member_id AND status IN ('active','pending'))
  OR NOT EXISTS(SELECT 1 FROM member_age_declarations WHERE member_id=NEW.member_id)
  OR EXISTS(SELECT 1 FROM referral_credit_members WHERE member_id=NEW.member_id AND agent_id<>NEW.agent_id)
  OR NOT EXISTS(SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=NEW.member_id AND member_b=NEW.agent_id))
 THEN RAISE(ABORT,'review assignment unavailable') END;
END;
CREATE TRIGGER IF NOT EXISTS profile_review_insert_audit AFTER INSERT ON agent_profile_reviews
BEGIN
 INSERT INTO agent_profile_review_audit(review_id,actor_id,subject_id,event) VALUES(NEW.id,NEW.member_id,NEW.member_id,'submitted');
END;
CREATE TRIGGER IF NOT EXISTS profile_review_transition_guard BEFORE UPDATE ON agent_profile_reviews
BEGIN
 SELECT CASE WHEN NEW.id<>OLD.id OR NEW.member_id<>OLD.member_id OR NEW.agent_id<>OLD.agent_id OR NEW.created_at<>OLD.created_at OR NEW.expires_at<>OLD.expires_at
  OR NOT ((OLD.state='pending' AND NEW.state<>'pending') OR (OLD.state IN ('approved','escalated') AND NEW.state='withdrawn'))
  OR (NEW.state IN ('approved','retake','rejected','escalated') AND
     (NEW.decided_by<>OLD.agent_id OR OLD.expires_at<=unixepoch()
      OR NOT EXISTS(SELECT 1 FROM agent_profile_reviewers WHERE agent_id=OLD.agent_id)
      OR NOT EXISTS(SELECT 1 FROM members WHERE id=OLD.member_id AND status IN ('pending','active'))
      OR EXISTS(SELECT 1 FROM referral_credit_members WHERE member_id=OLD.member_id AND agent_id<>OLD.agent_id)
      OR EXISTS(SELECT 1 FROM member_block_pairs WHERE member_a=OLD.member_id AND member_b=OLD.agent_id)
      OR (SELECT count(*) FROM agent_profile_review_photos WHERE review_id=OLD.id)<>3))
  OR (NEW.state IN ('withdrawn','expired') AND NEW.decided_by<>OLD.member_id)
  OR (NEW.state='expired' AND OLD.expires_at>unixepoch())
 THEN RAISE(ABORT,'invalid review decision') END;
END;
CREATE TRIGGER IF NOT EXISTS profile_review_decision_audit AFTER UPDATE OF state ON agent_profile_reviews
BEGIN
 INSERT INTO agent_profile_review_audit(review_id,actor_id,subject_id,event) VALUES(NEW.id,NEW.decided_by,NEW.member_id,NEW.state);
END;
CREATE TRIGGER IF NOT EXISTS profile_review_audit_no_update BEFORE UPDATE ON agent_profile_review_audit BEGIN SELECT RAISE(ABORT,'append only'); END;
CREATE TRIGGER IF NOT EXISTS profile_review_audit_no_delete BEFORE DELETE ON agent_profile_review_audit BEGIN SELECT RAISE(ABORT,'append only'); END;
