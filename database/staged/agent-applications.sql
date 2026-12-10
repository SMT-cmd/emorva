-- Staging only. Requires the base member tables and agent credit ledger.
CREATE TABLE IF NOT EXISTS staged_agent_applications(
 member_id TEXT PRIMARY KEY REFERENCES members(id),
 display_name TEXT NOT NULL CHECK(length(trim(display_name)) BETWEEN 2 AND 60),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','declined')),
 decided_by TEXT REFERENCES staged_founder_roles(member_id),
 referral_code TEXT UNIQUE CHECK(length(referral_code) BETWEEN 20 AND 64),
 decided_at TEXT,
 CHECK((state='pending' AND decided_by IS NULL AND decided_at IS NULL AND referral_code IS NULL) OR
       (state='approved' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND referral_code IS NOT NULL) OR
       (state='declined' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND referral_code IS NULL))
);
CREATE TRIGGER IF NOT EXISTS stage_agent_applications_initial BEFORE INSERT ON staged_agent_applications
WHEN NEW.state<>'pending'
BEGIN SELECT RAISE(ABORT,'new applications must await founder approval'); END;
CREATE TRIGGER IF NOT EXISTS stage_agent_applications_final BEFORE UPDATE ON staged_agent_applications
WHEN OLD.state<>'pending'
BEGIN SELECT RAISE(ABORT,'decision already recorded'); END;
CREATE TRIGGER IF NOT EXISTS stage_agent_applications_approve AFTER UPDATE OF state ON staged_agent_applications
WHEN NEW.state='approved' AND OLD.state='pending'
BEGIN
 INSERT INTO referral_credit_agents(agent_id,referral_code) VALUES(NEW.member_id,NEW.referral_code);
END;
