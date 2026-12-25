-- Additive member database migration; no backfill and no public identity is assumed.
-- Apply only after existing approved aliases and agent signup provenance.
CREATE TABLE IF NOT EXISTS agent_public_slugs (
 agent_id TEXT PRIMARY KEY REFERENCES referral_credit_agents(agent_id),
 slug TEXT UNIQUE NOT NULL CHECK(length(slug) BETWEEN 3 AND 40 AND slug NOT GLOB '*[^a-z0-9-]*' AND slug NOT LIKE '-%' AND slug NOT LIKE '%-' AND slug NOT LIKE '%--%'),
 consent_version INTEGER NOT NULL CHECK(consent_version=1),
 claimed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS agent_public_slug_immutable
BEFORE UPDATE ON agent_public_slugs
BEGIN
 SELECT RAISE(ABORT,'Public agent link is immutable');
END;
