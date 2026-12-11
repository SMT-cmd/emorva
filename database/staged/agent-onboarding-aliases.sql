-- Apply after the agent credit ledger and website top-ups. Existing codes remain unchanged.
CREATE TABLE IF NOT EXISTS agent_onboarding_aliases (
 agent_id TEXT NOT NULL PRIMARY KEY REFERENCES referral_credit_agents(agent_id) ON DELETE CASCADE,
 alias TEXT NOT NULL UNIQUE CHECK(length(alias) IN (8,10,12,16) AND alias NOT GLOB '*[^0-9a-f]*')
);

-- Try the short form first. Any collision falls back to a fresh, longer alias;
-- the UNIQUE constraint means an existing link can never resolve to another agent.
INSERT OR IGNORE INTO agent_onboarding_aliases(agent_id,alias)
 SELECT agent_id,lower(hex(randomblob(4))) FROM referral_credit_agents;
INSERT OR IGNORE INTO agent_onboarding_aliases(agent_id,alias)
 SELECT agent_id,lower(hex(randomblob(5))) FROM referral_credit_agents
 WHERE agent_id NOT IN (SELECT agent_id FROM agent_onboarding_aliases);
INSERT OR IGNORE INTO agent_onboarding_aliases(agent_id,alias)
 SELECT agent_id,lower(hex(randomblob(6))) FROM referral_credit_agents
 WHERE agent_id NOT IN (SELECT agent_id FROM agent_onboarding_aliases);
INSERT INTO agent_onboarding_aliases(agent_id,alias)
 SELECT agent_id,lower(hex(randomblob(8))) FROM referral_credit_agents
 WHERE agent_id NOT IN (SELECT agent_id FROM agent_onboarding_aliases);

CREATE TRIGGER IF NOT EXISTS agent_onboarding_alias_create AFTER INSERT ON referral_credit_agents
BEGIN
 INSERT INTO agent_onboarding_aliases(agent_id,alias) VALUES (NEW.agent_id,lower(hex(randomblob(4))))
  ON CONFLICT(alias) DO NOTHING;
 INSERT INTO agent_onboarding_aliases(agent_id,alias)
  SELECT NEW.agent_id,lower(hex(randomblob(5))) WHERE NOT EXISTS (
   SELECT 1 FROM agent_onboarding_aliases WHERE agent_id=NEW.agent_id
  )
  ON CONFLICT(alias) DO NOTHING;
 INSERT INTO agent_onboarding_aliases(agent_id,alias)
  SELECT NEW.agent_id,lower(hex(randomblob(6))) WHERE NOT EXISTS (
   SELECT 1 FROM agent_onboarding_aliases WHERE agent_id=NEW.agent_id
  ) ON CONFLICT(alias) DO NOTHING;
 INSERT INTO agent_onboarding_aliases(agent_id,alias)
  SELECT NEW.agent_id,lower(hex(randomblob(8))) WHERE NOT EXISTS (
   SELECT 1 FROM agent_onboarding_aliases WHERE agent_id=NEW.agent_id
  );
END;
