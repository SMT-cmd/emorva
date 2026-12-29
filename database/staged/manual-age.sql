CREATE TABLE IF NOT EXISTS manual_age_reviews(
 id TEXT PRIMARY KEY,
 member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
 age INTEGER NOT NULL CHECK(age BETWEEN 18 AND 99),
 consent_version TEXT NOT NULL, submitted INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','passed','retry','expired','withdrawn')),
 reviewer TEXT, decided INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS manual_age_one_pending ON manual_age_reviews(member_id) WHERE state='pending';
CREATE INDEX IF NOT EXISTS manual_age_recent ON manual_age_reviews(member_id,submitted DESC);
CREATE INDEX IF NOT EXISTS manual_age_queue ON manual_age_reviews(state,submitted);