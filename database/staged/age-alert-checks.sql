CREATE TABLE IF NOT EXISTS age_alert_checks (
 id TEXT PRIMARY KEY,
 founder_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 paired_at INTEGER NOT NULL,
 requested INTEGER NOT NULL DEFAULT(unixepoch()),
 claimed INTEGER,
 delivered INTEGER,
 error TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS age_check_waiting ON age_alert_checks(founder_id) WHERE claimed IS NULL;