CREATE TABLE IF NOT EXISTS review_tasks (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('age','crown')), ref TEXT NOT NULL, round TEXT NOT NULL,
 applicant TEXT NOT NULL, agent TEXT NOT NULL, created INTEGER DEFAULT(unixepoch()), outcome TEXT, actor TEXT,
 seen INTEGER, flagged INTEGER, flag_by TEXT, UNIQUE(kind,ref,round), CHECK(agent<>applicant)
);
CREATE TRIGGER IF NOT EXISTS review_age_done AFTER UPDATE OF state ON manual_age_reviews WHEN NEW.state<>'pending' BEGIN
 UPDATE review_tasks SET outcome=NEW.state,actor=NEW.reviewer WHERE kind='age' AND ref=NEW.id AND outcome IS NULL;
END;
