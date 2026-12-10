-- Staging only. Requires member tables and staged_founder_roles.
CREATE TABLE IF NOT EXISTS staged_founder_login_challenges(
 nonce_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staged_founder_signins(
 session_hash TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES staged_founder_roles(member_id) ON DELETE CASCADE,
 identity_subject TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS staged_founder_signins_expires ON staged_founder_signins(expires_at);
