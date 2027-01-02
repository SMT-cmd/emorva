-- Additive, idempotent migration for the dedicated LIVE Crown D1 only.
-- No existing contestant, review, vote, or withdrawal is altered.
-- A Founder may explicitly authorize one replacement for a moderator-declined
-- photo. A voluntary withdrawal never becomes a replacement permit.
CREATE TABLE IF NOT EXISTS crown_declined_portrait_permits (
 round_id TEXT NOT NULL,
 slug TEXT NOT NULL,
 original_photo_key TEXT NOT NULL,
 replacement_photo_key TEXT NOT NULL UNIQUE,
 requested_by TEXT NOT NULL,
 requested_ms INTEGER NOT NULL,
 consumed_ms INTEGER,
 PRIMARY KEY(round_id,slug),
 FOREIGN KEY(round_id,slug) REFERENCES crown_entries(round_id,slug),
 CHECK(consumed_ms IS NULL OR consumed_ms>=requested_ms)
);
