CREATE TABLE IF NOT EXISTS email_member_identities (
 provider_subject TEXT PRIMARY KEY,
 member_id TEXT NOT NULL UNIQUE REFERENCES members(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS email_web_sessions (
 token_hash TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS email_web_sessions_member ON email_web_sessions(member_id);
CREATE INDEX IF NOT EXISTS email_web_sessions_expiry ON email_web_sessions(expires_at);
