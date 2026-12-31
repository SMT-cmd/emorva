CREATE TABLE IF NOT EXISTS review_tasks (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('age','crown')), ref TEXT NOT NULL, round TEXT NOT NULL,
 applicant TEXT NOT NULL, agent TEXT NOT NULL, created INTEGER DEFAULT(unixepoch()), outcome TEXT, actor TEXT,
 seen INTEGER, flagged INTEGER, flag_by TEXT, UNIQUE(kind,ref,round), CHECK(agent<>applicant)
);
CREATE TRIGGER IF NOT EXISTS review_age_done AFTER UPDATE OF state ON manual_age_reviews WHEN NEW.state<>'pending' BEGIN
 UPDATE review_tasks SET outcome=NEW.state,actor=NEW.reviewer WHERE kind='age' AND ref=NEW.id AND outcome IS NULL;
END;

-- Only fresh, explicitly opted-in matchmaking requests are held.
CREATE INDEX IF NOT EXISTS clearance_lookup ON review_tasks(applicant,round,outcome);
CREATE TRIGGER IF NOT EXISTS clearance_hold BEFORE UPDATE OF visibility,permits_invites ON member_profiles
WHEN NEW.visibility='discovery' AND EXISTS(
 SELECT 1 FROM review_tasks t JOIN manual_age_reviews r ON r.id=substr(t.ref,7) AND r.member_id=t.applicant
 WHERE t.applicant=NEW.member_id AND t.kind='age' AND t.round='match' AND r.state='passed' AND coalesce(t.outcome,'')<>'approve')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS clearance_resume AFTER UPDATE OF outcome ON review_tasks
WHEN NEW.kind='age' AND NEW.round='match' AND NEW.outcome='approve' AND OLD.outcome IS NULL
BEGIN
 -- Re-evaluate the existing opt-in queue without creating a preference.
 UPDATE members SET status=status WHERE id=NEW.applicant;
END;

CREATE TRIGGER IF NOT EXISTS clearance_ready AFTER UPDATE OF state ON manual_age_reviews
WHEN NEW.state='passed' AND OLD.state='pending'
BEGIN
 UPDATE review_tasks SET created=unixepoch() WHERE kind='age' AND round='match' AND ref='match:'||NEW.id AND outcome IS NULL;
END;

-- Agent observations are separate from final decisions. Both tables remain private.
CREATE TABLE IF NOT EXISTS review_recommendations (
 task_id TEXT PRIMARY KEY REFERENCES review_tasks(id),
 reviewer TEXT NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approve','decline')),
 created INTEGER NOT NULL DEFAULT(unixepoch()),
 seen INTEGER
);
