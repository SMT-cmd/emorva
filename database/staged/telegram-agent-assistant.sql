-- One agent-authorized chat; no raw join identities, member messages, or membership lists are collected.
CREATE TABLE IF NOT EXISTS staged_telegram_agent_assistant (
 agent_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 chat_id TEXT UNIQUE,
 owner_telegram_id TEXT NOT NULL,
 pending_request INTEGER,
 request_expires_ms INTEGER,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 cadence INTEGER NOT NULL DEFAULT 15 CHECK(cadence IN (15,30)),
 cooldown_ms INTEGER NOT NULL DEFAULT 21600000 CHECK(cooldown_ms IN (21600000,86400000)),
 template TEXT NOT NULL DEFAULT 'both' CHECK(template IN ('both','match','crown')),
 intro TEXT NOT NULL DEFAULT '' CHECK(length(intro)<=160),
 activated_ms INTEGER NOT NULL DEFAULT 0,
 last_attempt_ms INTEGER NOT NULL DEFAULT 0,
 last_seq INTEGER NOT NULL DEFAULT 0,
 revision INTEGER NOT NULL DEFAULT 0,
 CHECK(chat_id IS NOT NULL OR enabled=0)
);
CREATE TABLE IF NOT EXISTS staged_telegram_agent_joins (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 agent_id TEXT NOT NULL REFERENCES staged_telegram_agent_assistant(agent_id) ON DELETE CASCADE,
 chat_id TEXT NOT NULL,
 digest TEXT NOT NULL CHECK(length(digest)=64),
 observed_ms INTEGER NOT NULL,
 UNIQUE(agent_id,chat_id,digest)
);
CREATE INDEX IF NOT EXISTS staged_telegram_agent_joins_agent ON staged_telegram_agent_joins(agent_id,chat_id,seq);
CREATE TABLE IF NOT EXISTS staged_telegram_agent_delivery (
 agent_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 attempted_ms INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('manual','welcome')),
 confirmed_ms INTEGER,
 message_id INTEGER,
 PRIMARY KEY(agent_id,attempted_ms)
);
-- Private commands are replay-safe even after the configured send cooldown.
CREATE TABLE IF NOT EXISTS staged_telegram_agent_commands (
 agent_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 digest TEXT NOT NULL CHECK(length(digest)=64),
 observed_ms INTEGER NOT NULL,
 PRIMARY KEY(agent_id,digest)
);
