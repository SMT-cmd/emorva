-- Optional, additive main member database migration. No backfill.
-- The reviewed agent link and this consent-backed first-signup proof are
-- separate from Crown's dedicated database. Neither creates a reward.
CREATE TABLE IF NOT EXISTS agent_signup_provenance (
 member_id TEXT PRIMARY KEY REFERENCES members(id),
 agent_id TEXT NOT NULL REFERENCES referral_credit_agents(agent_id),
 captured_at TEXT NOT NULL DEFAULT (datetime('now')),
 consent_version INTEGER NOT NULL CHECK(consent_version=1),
 source TEXT NOT NULL CHECK(source='verified_email_signup'),
 CHECK(member_id<>agent_id)
);
CREATE TRIGGER IF NOT EXISTS agent_signup_provenance_immutable
BEFORE UPDATE ON agent_signup_provenance
BEGIN
 SELECT RAISE(ABORT,'Signup provenance is immutable');
END;
