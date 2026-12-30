CREATE TABLE IF NOT EXISTS browser_alerts(
 endpoint TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 created INTEGER NOT NULL DEFAULT(unixepoch()), last_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS browser_alert_owner ON browser_alerts(member_id,created);
