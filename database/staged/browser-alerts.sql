CREATE TABLE IF NOT EXISTS browser_alerts(
 endpoint TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 created INTEGER NOT NULL DEFAULT(unixepoch()), last_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS browser_alert_owner ON browser_alerts(member_id,created);
-- Only server code can read this singleton. Never return the signing key to clients.
CREATE TABLE IF NOT EXISTS browser_alert_signer(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), signing_key TEXT NOT NULL
);
