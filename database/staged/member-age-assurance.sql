-- Review only. The member begins a browser verification through a private provider adapter.
CREATE TABLE IF NOT EXISTS member_age_assurance_attempts(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 attempt_id TEXT NOT NULL UNIQUE,
 expires_at INTEGER NOT NULL,
 decision TEXT NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','passed','failed')),
 decided_at INTEGER
);
