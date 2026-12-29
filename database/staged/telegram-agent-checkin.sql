-- Separate, explicit one-time agent follow-up consent. No seed or historical
-- Start import: only an approved linked agent's own private command can queue.
CREATE TABLE IF NOT EXISTS staged_telegram_agent_checkins(
 agent_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 owner_telegram_id TEXT NOT NULL,
 consent_ms INTEGER NOT NULL CHECK(consent_ms>0),
 due_ms INTEGER NOT NULL CHECK(due_ms=consent_ms+86400000),
 claimed_ms INTEGER, delivered_ms INTEGER, cancelled_ms INTEGER,
 CHECK(claimed_ms IS NULL OR claimed_ms>=due_ms),
 CHECK(delivered_ms IS NULL OR delivered_ms>=claimed_ms)
);
CREATE INDEX IF NOT EXISTS staged_telegram_agent_checkin_due ON staged_telegram_agent_checkins(due_ms) WHERE claimed_ms IS NULL AND cancelled_ms IS NULL;
