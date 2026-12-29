-- Apply to the dedicated live Crown D1 only, before enabling announcements.
CREATE TABLE IF NOT EXISTS crown_channel_announcement_consents (
 round_id TEXT NOT NULL, slug TEXT NOT NULL, consent_ms INTEGER NOT NULL, consent_version TEXT NOT NULL CHECK(consent_version='telegram-portrait-v1'),
 PRIMARY KEY(round_id,slug)
);
CREATE TABLE IF NOT EXISTS crown_channel_announcements (
 round_id TEXT NOT NULL, slug TEXT NOT NULL, attempted_ms INTEGER NOT NULL,
 confirmed_ms INTEGER, message_id INTEGER,
 PRIMARY KEY(round_id,slug)
);
