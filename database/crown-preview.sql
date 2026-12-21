-- Apply only to an isolated preview. All competitions start closed.
CREATE TABLE IF NOT EXISTS crown_rounds (
 id TEXT PRIMARY KEY NOT NULL,
 opens_ms INTEGER NOT NULL,
 closes_ms INTEGER NOT NULL CHECK(closes_ms > opens_ms),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);
CREATE TABLE IF NOT EXISTS crown_entries (
 round_id TEXT NOT NULL REFERENCES crown_rounds(id),
 slug TEXT NOT NULL,
 member_id TEXT NOT NULL,
 display_name TEXT NOT NULL,
 photo_key TEXT NOT NULL,
 consent_ms INTEGER NOT NULL,
 approved_ms INTEGER,
 withdrawn_ms INTEGER,
 PRIMARY KEY(round_id, slug),
 UNIQUE(round_id,member_id)
);
CREATE TABLE IF NOT EXISTS crown_orders (
 reference TEXT PRIMARY KEY NOT NULL,
 round_id TEXT NOT NULL,
 slug TEXT NOT NULL,
 votes INTEGER NOT NULL CHECK(typeof(votes)='integer' AND votes BETWEEN 1 AND 100000),
 amount_ngn INTEGER NOT NULL CHECK(amount_ngn=votes*50),
 created_ms INTEGER NOT NULL,
 paid_ms INTEGER,
 reversed_ms INTEGER,
 FOREIGN KEY(round_id,slug) REFERENCES crown_entries(round_id,slug)
);
CREATE INDEX IF NOT EXISTS crown_tally ON crown_orders(round_id,slug,paid_ms,reversed_ms);
CREATE VIEW IF NOT EXISTS crown_results AS
SELECT e.round_id,e.slug,e.display_name,e.photo_key,COALESCE(SUM(o.votes),0) AS votes
FROM crown_entries e LEFT JOIN crown_orders o
 ON e.round_id=o.round_id AND e.slug=o.slug AND o.paid_ms IS NOT NULL AND o.reversed_ms IS NULL
WHERE e.approved_ms IS NOT NULL AND e.withdrawn_ms IS NULL
GROUP BY e.round_id,e.slug,e.display_name,e.photo_key;

-- Private uploads are separate from matchmaking media. Remove on withdrawal.
CREATE TABLE IF NOT EXISTS crown_photos (
 photo_key TEXT PRIMARY KEY NOT NULL,
 jpeg BLOB NOT NULL CHECK(length(jpeg) BETWEEN 4 AND 196608)
);
CREATE UNIQUE INDEX IF NOT EXISTS crown_photo_owner ON crown_entries(photo_key);
CREATE TABLE IF NOT EXISTS crown_reviews (
 photo_key TEXT PRIMARY KEY NOT NULL,
 decision TEXT NOT NULL CHECK(decision IN ('approve','decline')),
 reviewer TEXT NOT NULL, decided_ms INTEGER NOT NULL
);
