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
