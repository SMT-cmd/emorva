-- Optional roster sharing, independent of payment/assignment and signup measurement.
-- Apply after member blocking, email session, and agent signup provenance schemas.
CREATE TABLE IF NOT EXISTS staged_agent_roster_consents(
 member_id TEXT PRIMARY KEY REFERENCES agent_signup_provenance(member_id) ON DELETE CASCADE,
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 roster_id TEXT NOT NULL UNIQUE CHECK(length(roster_id)=36),
 label TEXT NOT NULL CHECK(length(trim(label)) BETWEEN 2 AND 50),
 consent_version INTEGER NOT NULL CHECK(consent_version=1),
 consented_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(member_id<>agent_id)
);
CREATE INDEX IF NOT EXISTS staged_agent_roster_agent ON staged_agent_roster_consents(agent_id,roster_id);
CREATE VIEW IF NOT EXISTS staged_agent_roster_eligible AS
 SELECT p.member_id,p.agent_id,a.display_name AS agent_name,
 CASE WHEN mp.gender IN ('male','female','nonbinary') THEN mp.gender ELSE 'not_shared' END AS gender
 FROM agent_signup_provenance p
 JOIN referral_credit_members l ON l.member_id=p.member_id AND l.agent_id=p.agent_id
 JOIN website_verified_credit_agents a ON a.agent_id=p.agent_id
 JOIN members agent ON agent.id=p.agent_id AND agent.status='active' AND agent.adult_assurance_status='passed'
 JOIN members m ON m.id=p.member_id AND m.status='active' AND m.adult_assurance_status='passed' AND m.telegram_user_id IS NOT NULL
 JOIN email_member_identities e ON e.member_id=p.member_id
 LEFT JOIN member_profiles mp ON mp.member_id=p.member_id
 WHERE p.source='verified_email_signup' AND p.consent_version=1
 AND NOT EXISTS(SELECT 1 FROM member_block_pairs b WHERE b.member_a=p.member_id AND b.member_b=p.agent_id);
CREATE TRIGGER IF NOT EXISTS staged_agent_roster_eligible_insert BEFORE INSERT ON staged_agent_roster_consents
 WHEN NOT EXISTS(SELECT 1 FROM staged_agent_roster_eligible e WHERE e.member_id=NEW.member_id AND e.agent_id=NEW.agent_id)
 BEGIN SELECT RAISE(ABORT,'roster consent is unavailable'); END;
CREATE TRIGGER IF NOT EXISTS staged_agent_roster_no_update BEFORE UPDATE ON staged_agent_roster_consents
 BEGIN SELECT RAISE(ABORT,'withdraw before sharing again'); END;
CREATE VIEW IF NOT EXISTS staged_agent_roster_visible AS
 SELECT c.agent_id,c.roster_id,c.label,e.gender
 FROM staged_agent_roster_consents c JOIN staged_agent_roster_eligible e ON e.member_id=c.member_id AND e.agent_id=c.agent_id;
-- Blocking is a withdrawal for roster purposes; an eventual unblock cannot silently restore disclosure.
CREATE TRIGGER IF NOT EXISTS staged_agent_roster_block_withdraw AFTER INSERT ON member_blocks
 BEGIN DELETE FROM staged_agent_roster_consents WHERE (member_id=NEW.blocker_id AND agent_id=NEW.blocked_id) OR (member_id=NEW.blocked_id AND agent_id=NEW.blocker_id); END;
