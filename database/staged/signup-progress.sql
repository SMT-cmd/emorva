CREATE TABLE IF NOT EXISTS signup_progress(
 member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 purpose TEXT NOT NULL DEFAULT 'match' CHECK(purpose IN ('match','contest','vote')),
 destination TEXT NOT NULL DEFAULT '/app?view=profile',
 updated INTEGER NOT NULL DEFAULT(unixepoch()),
 email_box TEXT, consent_at INTEGER, reminder_at INTEGER,
 started INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS member_notices(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('passed','retry','reminder','published','declined')),
 source TEXT NOT NULL, created INTEGER NOT NULL DEFAULT(unixepoch()),
 sent INTEGER, due INTEGER DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
 UNIQUE(member_id,kind,source)
);
CREATE INDEX IF NOT EXISTS member_notices_due ON member_notices(sent,due,created);
CREATE TRIGGER IF NOT EXISTS progress_decision AFTER UPDATE OF state ON manual_age_reviews
WHEN OLD.state='pending' AND NEW.state IN ('retry','passed') BEGIN
 INSERT OR IGNORE INTO member_notices(member_id,kind,source) VALUES(NEW.member_id,NEW.state,NEW.id);
END;