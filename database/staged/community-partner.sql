-- Founder-managed, explicit chat binding; default off. A changed agent chat/revision fails closed.
CREATE TABLE IF NOT EXISTS community_partner (
 agent_id TEXT PRIMARY KEY REFERENCES members(id), chat_id TEXT NOT NULL UNIQUE,
 revision INTEGER NOT NULL, slug TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 activated_at INTEGER NOT NULL, checked_at INTEGER, check_state TEXT
);
-- Only fresh, explicit cross-community consent; existing cards remain main-only.
CREATE TABLE IF NOT EXISTS community_partner_consent (
 card TEXT PRIMARY KEY REFERENCES community_cards(id) ON DELETE CASCADE,
 agent_id TEXT NOT NULL REFERENCES community_partner(agent_id), chat_id TEXT NOT NULL, consent_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS community_partner_log (
 agent_id TEXT NOT NULL REFERENCES community_partner(agent_id), slot TEXT NOT NULL, chat_id TEXT NOT NULL, at INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('sending','sent','check')), mid INTEGER, card TEXT,
 removed INTEGER NOT NULL DEFAULT 0 CHECK(removed IN (0,1)), PRIMARY KEY(agent_id,slot)
);
CREATE INDEX IF NOT EXISTS community_partner_log_card ON community_partner_log(card,removed);
