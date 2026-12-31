-- Dedicated live Crown D1. Existing main-channel opt-ins never imply FYL permission.
CREATE TABLE IF NOT EXISTS crown_fyl_announcement_consents (
 round_id TEXT NOT NULL, slug TEXT NOT NULL, consent_ms INTEGER NOT NULL,
 consent_version TEXT NOT NULL CHECK(consent_version='fyl-portrait-v1'), chat_id TEXT NOT NULL,
 PRIMARY KEY(round_id,slug)
);
