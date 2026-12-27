-- Public channel welcome batching, independently of private member accounts.
-- Store keyed pseudonyms only; raw Telegram identities and message bodies are never persisted.
CREATE TABLE IF NOT EXISTS staged_telegram_channel_welcome (
 key TEXT PRIMARY KEY CHECK(key='main'),
 chat_id TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 activated_ms INTEGER NOT NULL DEFAULT 0,
 last_attempt_ms INTEGER NOT NULL DEFAULT 0,
 last_seq INTEGER NOT NULL DEFAULT 0,
 initial_attempt_ms INTEGER NOT NULL DEFAULT 0,
 initial_message_id INTEGER,
 pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1))
);
CREATE TABLE IF NOT EXISTS staged_telegram_channel_welcome_joins (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64),
 observed_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS staged_telegram_support_notice (
 key TEXT PRIMARY KEY CHECK(key='main'),
 attempted_ms INTEGER NOT NULL,
 message_id INTEGER
);

CREATE TABLE IF NOT EXISTS staged_telegram_flyer_posts (
 key TEXT PRIMARY KEY CHECK(key IN ('general','crown')),
 attempted_ms INTEGER NOT NULL,
 message_id INTEGER
);
