-- Isolated provider adapter mapping. No member IDs, identity fields, hosted tokens or media.
CREATE TABLE IF NOT EXISTS didit_age_sessions (
 attempt_id TEXT PRIMARY KEY,
 session_id TEXT UNIQUE,
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 workflow_id TEXT NOT NULL,
 workflow_version INTEGER NOT NULL CHECK(workflow_version>0),
 mode TEXT NOT NULL CHECK(mode IN ('sandbox','live')),
 CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS didit_age_budget_window ON didit_age_sessions(mode,created_at);
CREATE INDEX IF NOT EXISTS didit_age_retention ON didit_age_sessions(created_at);
