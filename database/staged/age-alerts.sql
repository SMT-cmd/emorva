CREATE TABLE IF NOT EXISTS age_alert_destinations(
 founder_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
 chat TEXT, token TEXT UNIQUE, expires INTEGER, connected INTEGER, confirmed INTEGER
);
CREATE TABLE IF NOT EXISTS age_alerts(
 review_id TEXT NOT NULL REFERENCES manual_age_reviews(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('pending','passed','retry')),
 recipient TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 created INTEGER NOT NULL DEFAULT(unixepoch()), attempts INTEGER NOT NULL DEFAULT 0,
 due INTEGER NOT NULL DEFAULT 0, sent INTEGER, error TEXT,
 PRIMARY KEY(review_id,kind,recipient)
);
CREATE INDEX IF NOT EXISTS age_alerts_due ON age_alerts(sent,due);
CREATE TRIGGER IF NOT EXISTS age_alert_new AFTER INSERT ON manual_age_reviews WHEN NEW.state='pending'
BEGIN
 INSERT INTO age_alerts(review_id,kind,recipient) SELECT NEW.id,'pending',member_id FROM staged_founder_roles WHERE member_id<>NEW.member_id;
END;
CREATE TRIGGER IF NOT EXISTS age_alert_result AFTER UPDATE OF state ON manual_age_reviews
WHEN OLD.state='pending' AND NEW.state IN ('passed','retry') AND NEW.consent_version='manual-v1-telegram'
BEGIN
 INSERT INTO age_alerts(review_id,kind,recipient) VALUES(NEW.id,NEW.state,NEW.member_id);
END;