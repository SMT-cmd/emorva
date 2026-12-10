CREATE TABLE IF NOT EXISTS telegram_web_handoffs (
 token_hash TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS telegram_web_sessions (
 token_hash TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS telegram_web_handoffs_expiry ON telegram_web_handoffs(expires_at);
CREATE INDEX IF NOT EXISTS telegram_web_sessions_expiry ON telegram_web_sessions(expires_at);
