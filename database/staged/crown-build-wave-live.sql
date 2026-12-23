-- Dedicated fresh D1 database only. Never apply on production without an approved release.
-- Intentionally empty: no rounds, entries, photos, or historic practice data imported.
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
CREATE TABLE crown_live_meta (
 id INTEGER PRIMARY KEY CHECK(id=1), identity TEXT NOT NULL CHECK(identity='emorva-crown-build-wave-live-v1')
);
INSERT INTO crown_live_meta VALUES (1,'emorva-crown-build-wave-live-v1');
CREATE TABLE crown_live_rules (
 round_id TEXT PRIMARY KEY REFERENCES crown_rounds(id),
 content TEXT NOT NULL CHECK(length(content) BETWEEN 50 AND 12000),
 digest TEXT NOT NULL CHECK(length(digest)=64),
 opens_ms INTEGER NOT NULL,
 closes_ms INTEGER NOT NULL CHECK(closes_ms>opens_ms),
 published_ms INTEGER NOT NULL CHECK(published_ms<=opens_ms)
);
CREATE TABLE crown_live_orders (
 reference TEXT PRIMARY KEY, buyer TEXT NOT NULL, order_id TEXT UNIQUE,
 round_id TEXT NOT NULL, slug TEXT NOT NULL,
 votes INTEGER NOT NULL CHECK(typeof(votes)='integer' AND votes BETWEEN 2 AND 1000),
 amount_minor INTEGER NOT NULL CHECK(amount_minor=votes*5000),
 created_ms INTEGER NOT NULL, paid_ms INTEGER, reversed_ms INTEGER,
 opens_ms INTEGER NOT NULL, closes_ms INTEGER NOT NULL CHECK(closes_ms>opens_ms),
 provider_ref TEXT, provider_paid_ms INTEGER, provider_verified_ms INTEGER, review_reason TEXT,
 email_hash TEXT NOT NULL CHECK(length(email_hash)=64),
 rules_digest TEXT NOT NULL CHECK(length(rules_digest)=64),
 provider TEXT NOT NULL CHECK(provider IN ('kora','paystack')), account TEXT NOT NULL, merchant TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 state TEXT NOT NULL DEFAULT 'created' CHECK(state IN ('created','pending','success','failed','cancelled','refunded','review')),
 CHECK(state!='success' OR paid_ms IS NOT NULL),
 FOREIGN KEY(round_id,slug) REFERENCES crown_entries(round_id,slug)
);
CREATE INDEX crown_live_tally ON crown_live_orders(round_id,slug,state,paid_ms,reversed_ms);
CREATE VIEW crown_live_results AS
 SELECT e.round_id,e.slug,e.display_name,e.photo_key,COALESCE(SUM(o.votes),0) AS votes
 FROM crown_entries e LEFT JOIN crown_live_orders o ON o.round_id=e.round_id AND o.slug=e.slug
 AND o.state='success' AND o.paid_ms IS NOT NULL AND o.reversed_ms IS NULL
 WHERE e.approved_ms IS NOT NULL AND e.withdrawn_ms IS NULL
 GROUP BY e.round_id,e.slug,e.display_name,e.photo_key;
