-- Separate practice counts. No monetary transactions or private profile fields.
CREATE TABLE IF NOT EXISTS crown_practice (
 slug TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
 photo_key TEXT NOT NULL UNIQUE, jpeg BLOB NOT NULL CHECK(length(jpeg) BETWEEN 128 AND 196608),
 consent_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS crown_practice_votes (
 token TEXT PRIMARY KEY, slug TEXT NOT NULL REFERENCES crown_practice(slug) ON DELETE CASCADE,
 votes INTEGER NOT NULL CHECK(typeof(votes)='integer' AND votes BETWEEN 1 AND 1000), created_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS crown_practice_idx ON crown_practice_votes(slug);

-- Older preview URLs share this test database. Apply the same limit there.
CREATE TRIGGER IF NOT EXISTS crown_practice_batch_limit
BEFORE INSERT ON crown_practice_votes WHEN NEW.votes > 1000
BEGIN
 SELECT RAISE(ABORT,'Maximum 1000 votes per submission');
END;
