-- Standalone opt-in status, separate from paid boosts and all wallet balances.
CREATE TABLE IF NOT EXISTS member_free_availability(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 ends_at INTEGER NOT NULL CHECK(typeof(ends_at)='integer' AND ends_at>0)
);
CREATE TRIGGER IF NOT EXISTS free_availability_profile_optout
AFTER UPDATE OF visibility,permits_invites ON member_profiles
WHEN NEW.visibility<>'discovery' OR NEW.permits_invites<>1
BEGIN DELETE FROM member_free_availability WHERE member_id=NEW.member_id; END;
CREATE TRIGGER IF NOT EXISTS free_availability_ineligible
AFTER UPDATE OF status,adult_assurance_status ON members
WHEN NEW.status<>'active' OR NEW.adult_assurance_status<>'passed'
BEGIN DELETE FROM member_free_availability WHERE member_id=NEW.id; END;

CREATE TRIGGER IF NOT EXISTS discovery_auto_create AFTER INSERT ON member_profiles
WHEN NEW.visibility='discovery' AND NEW.permits_invites=1
BEGIN INSERT OR IGNORE INTO member_free_availability(member_id,ends_at) SELECT id,253402300799 FROM members WHERE id=NEW.member_id AND status='active' AND adult_assurance_status='passed'; END;
CREATE TRIGGER IF NOT EXISTS discovery_auto_enable AFTER UPDATE OF visibility,permits_invites ON member_profiles
WHEN NEW.visibility='discovery' AND NEW.permits_invites=1 AND (OLD.visibility<>'discovery' OR OLD.permits_invites<>1)
BEGIN INSERT OR IGNORE INTO member_free_availability(member_id,ends_at) SELECT id,253402300799 FROM members WHERE id=NEW.member_id AND status='active' AND adult_assurance_status='passed'; END;
CREATE TRIGGER IF NOT EXISTS discovery_auto_confirm AFTER UPDATE OF status,adult_assurance_status ON members
WHEN NEW.status='active' AND NEW.adult_assurance_status='passed' AND OLD.adult_assurance_status IN ('pending','unverified') AND OLD.status IN ('active','pending')
BEGIN INSERT OR IGNORE INTO member_free_availability(member_id,ends_at) SELECT member_id,253402300799 FROM member_profiles WHERE member_id=NEW.id AND visibility='discovery' AND permits_invites=1; END;
