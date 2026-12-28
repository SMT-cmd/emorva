-- At-most-once channel deliveries; no member data, poll votes or message bodies.
CREATE TABLE IF NOT EXISTS staged_telegram_engagement_posts (
 key TEXT PRIMARY KEY CHECK(key IN ('recovery','guide') OR key GLOB 'daily-????-??-??'),
 attempted_ms INTEGER NOT NULL,
 confirmed_ms INTEGER,
 message_id INTEGER
);
