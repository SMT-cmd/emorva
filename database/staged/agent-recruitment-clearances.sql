-- Founder-attested recruitment-only clearance. Never updates members, age
-- assurance, identity, verified-agent views, wallet, payment or roster access.
CREATE TABLE IF NOT EXISTS agent_recruitment_clearances (
 member_id TEXT PRIMARY KEY REFERENCES staged_agent_applications(member_id),
 granted_by TEXT NOT NULL REFERENCES staged_founder_roles(member_id),
 granted_at TEXT NOT NULL DEFAULT (datetime('now')),
 scope TEXT NOT NULL DEFAULT 'named-recruitment-only' CHECK(scope='named-recruitment-only'),
 attestation TEXT NOT NULL CHECK(attestation='founder-physical-verification'),
 revoked_at TEXT
);
CREATE TRIGGER IF NOT EXISTS agent_recruitment_clearance_eligible
BEFORE INSERT ON agent_recruitment_clearances
WHEN NOT EXISTS(
 SELECT 1 FROM staged_agent_applications p JOIN referral_credit_agents a ON a.agent_id=p.member_id
 JOIN members m ON m.id=p.member_id JOIN staged_founder_roles f ON f.member_id=NEW.granted_by
 WHERE p.member_id=NEW.member_id AND p.state='approved' AND a.state='active'
 AND m.status IN ('pending','active') AND m.identity_status<>'rejected'
 AND NEW.member_id<>NEW.granted_by
)
BEGIN SELECT RAISE(ABORT,'only an active approved recruiter can receive a founder clearance'); END;
CREATE TRIGGER IF NOT EXISTS agent_recruitment_clearance_immutable
BEFORE UPDATE ON agent_recruitment_clearances
WHEN OLD.member_id<>NEW.member_id OR OLD.granted_by<>NEW.granted_by OR OLD.granted_at<>NEW.granted_at
 OR OLD.scope<>NEW.scope OR OLD.attestation<>NEW.attestation OR OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
BEGIN SELECT RAISE(ABORT,'clearance is immutable except for one-time revocation'); END;
